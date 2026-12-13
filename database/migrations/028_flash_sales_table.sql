-- ==============================================================================
-- Migration 028: Dedicated Flash Sales Table (Per-Product % Discount & Quota)
-- - Decouples Flash Sale from Vouchers/Promotions into its own 3NF table
-- - Each product can have an active Flash Sale with discount_percent & quantity_limit
-- - Stacks with Vouchers at checkout (Flash Sale reduces line price, Voucher applies after)
-- - Updates sp_cancel_order to atomically release flash_sales.quantity_used on cancellation
-- - RLS + least-privilege grants
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.flash_sales (
  flash_sale_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id BIGINT NOT NULL REFERENCES public.products(product_id) ON DELETE CASCADE,
  title VARCHAR(180) NOT NULL DEFAULT 'Flash Sale',
  discount_percent NUMERIC(5, 2) NOT NULL CHECK (discount_percent > 0 AND discount_percent <= 95),
  quantity_limit INTEGER NOT NULL CHECK (quantity_limit > 0),
  quantity_used INTEGER NOT NULL DEFAULT 0 CHECK (quantity_used >= 0 AND quantity_used <= quantity_limit),
  start_at TIMESTAMPTZ NOT NULL,
  end_at TIMESTAMPTZ NOT NULL CHECK (end_at > start_at),
  status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('DRAFT', 'ACTIVE', 'PAUSED', 'ENDED')),
  created_by BIGINT REFERENCES public.users(user_id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_flash_sales_active_product
  ON public.flash_sales (product_id)
  WHERE status = 'ACTIVE';

CREATE INDEX IF NOT EXISTS idx_flash_sales_active_window
  ON public.flash_sales (status, start_at, end_at);

CREATE INDEX IF NOT EXISTS idx_flash_sales_product_id
  ON public.flash_sales (product_id);

DROP TRIGGER IF EXISTS trg_flash_sales_updated_at ON public.flash_sales;
CREATE TRIGGER trg_flash_sales_updated_at
  BEFORE UPDATE ON public.flash_sales
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_set_updated_at();

ALTER TABLE public.order_items
  ADD COLUMN IF NOT EXISTS flash_sale_id BIGINT REFERENCES public.flash_sales(flash_sale_id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_order_items_flash_sale_id
  ON public.order_items (flash_sale_id)
  WHERE flash_sale_id IS NOT NULL;

-- Extend sp_cancel_order (from 013) to atomically release dedicated flash_sales.quantity_used
CREATE OR REPLACE PROCEDURE public.sp_cancel_order(
  p_order_id BIGINT,
  p_actor_id BIGINT,
  p_reason TEXT,
  p_is_customer BOOLEAN DEFAULT FALSE
)
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order RECORD;
  v_issued BOOLEAN;
  v_sku RECORD;
  v_inv RECORD;
  v_new_reserved INTEGER;
  v_usage RECORD;
  v_fs_item RECORD;
  v_dedicated_fs RECORD;
  v_credit_rem NUMERIC := 0;
  v_anc RECORD;
  v_anc_refunded NUMERIC := 0;
  v_anc_avail NUMERIC := 0;
  v_alloc NUMERIC := 0;
BEGIN
  PERFORM set_config('lucid.inventory_mutation_allowed', 'true', true);
  PERFORM set_config('lucid.actor_id', p_actor_id::TEXT, true);
  PERFORM set_config('lucid.status_reason', COALESCE(p_reason, 'Hủy đơn hàng'), true);
  BEGIN
    SELECT * INTO v_order FROM orders WHERE order_id = p_order_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ORDER_NOT_FOUND::Không tìm thấy đơn hàng.';
    END IF;

    IF v_order.status = 'CANCELLED' THEN
      RAISE EXCEPTION 'ORDER_ALREADY_CANCELLED::Đơn hàng đã được hủy trước đó.';
    END IF;

    SELECT EXISTS (
      SELECT 1 FROM stock_issues WHERE order_id = p_order_id AND status = 'POSTED'
    ) INTO v_issued;

    IF p_is_customer THEN
      IF v_order.user_id IS DISTINCT FROM p_actor_id THEN
        RAISE EXCEPTION 'FORBIDDEN::Bạn không có quyền hủy đơn hàng này.';
      END IF;
      IF v_order.replacement_for_order_id IS NOT NULL THEN
        RAISE EXCEPTION 'REPLACEMENT_ORDER_CANCEL_STAFF_ONLY::Đơn hàng thay thế từ đổi hàng cần nhân viên hỗ trợ hủy để hoàn trả tín dụng đổi hàng.';
      END IF;
      IF v_order.status NOT IN ('PENDING', 'CONFIRMED') THEN
        RAISE EXCEPTION 'ORDER_CANNOT_BE_CANCELLED::Khách hàng chỉ được tự hủy đơn trước trạng thái đóng gói (PACKING).';
      END IF;
    ELSE
      IF v_order.status IN ('PENDING', 'CONFIRMED', 'PACKING') THEN
        IF v_issued THEN
          RAISE EXCEPTION 'ORDER_ALREADY_ISSUED::Đơn hàng đã xuất kho, không thể hủy theo luồng trước xuất.';
        END IF;
      ELSIF v_order.status = 'DELIVERY_FAILED' THEN
        IF v_order.return_reconciled_at IS NULL THEN
          RAISE EXCEPTION 'RETURN_NOT_RECONCILED::Chỉ được hủy đơn giao thất bại sau khi kho đã nhận và đối soát hàng hoàn.';
        END IF;
      ELSE
        RAISE EXCEPTION 'ORDER_CANNOT_BE_CANCELLED::Không thể hủy đơn ở trạng thái hiện tại.';
      END IF;
    END IF;

    -- STEP 1 (Canonical Lock Order): Lock & release inventory (variant_id ASC)
    IF NOT v_issued THEN
      FOR v_sku IN
        SELECT variant_id, SUM(quantity)::INTEGER AS total_qty
        FROM order_items
        WHERE order_id = p_order_id
        GROUP BY variant_id
        ORDER BY variant_id ASC
      LOOP
        SELECT * INTO v_inv FROM inventory WHERE variant_id = v_sku.variant_id FOR UPDATE;
        IF NOT FOUND OR v_inv.quantity_reserved < v_sku.total_qty THEN
          RAISE EXCEPTION 'INVENTORY_INTEGRITY_ERROR::Số lượng tồn giữ không khớp với đơn hàng cần hủy.';
        END IF;
        v_new_reserved := v_inv.quantity_reserved - v_sku.total_qty;

        UPDATE inventory SET quantity_reserved = v_new_reserved WHERE variant_id = v_sku.variant_id;

        INSERT INTO stock_movements (
          variant_id, movement_type, delta_on_hand, delta_reserved,
          balance_on_hand_after, balance_reserved_after, unit_cost,
          source_type, order_id, actor_id, note
        ) VALUES (
          v_sku.variant_id, 'ORDER_RELEASE', 0, -v_sku.total_qty,
          v_inv.quantity_on_hand, v_new_reserved, v_inv.average_cost,
          'ORDER', p_order_id, p_actor_id, 'Giải phóng tồn giữ khi hủy đơn ' || v_order.order_code
        );
      END LOOP;
    END IF;

    -- STEP 1B (Canonical Lock Order): Lock & release dedicated flash_sales (flash_sale_id ASC)
    PERFORM 1
    FROM flash_sales fs
    WHERE fs.flash_sale_id IN (
      SELECT DISTINCT oi.flash_sale_id
      FROM order_items oi
      WHERE oi.order_id = p_order_id
        AND oi.is_gift = FALSE
        AND oi.flash_sale_id IS NOT NULL
    )
    ORDER BY fs.flash_sale_id ASC
    FOR UPDATE;

    FOR v_dedicated_fs IN
      SELECT flash_sale_id, SUM(quantity)::INTEGER AS qty
      FROM order_items
      WHERE order_id = p_order_id
        AND is_gift = FALSE
        AND flash_sale_id IS NOT NULL
      GROUP BY flash_sale_id
      ORDER BY flash_sale_id ASC
    LOOP
      UPDATE flash_sales
      SET quantity_used = GREATEST(0, quantity_used - v_dedicated_fs.qty)
      WHERE flash_sale_id = v_dedicated_fs.flash_sale_id;
    END LOOP;

    -- STEP 2 (Canonical Lock Order): Lock promotions (ASC) -> promotion_products (ASC) -> vouchers (ASC)
    PERFORM 1
    FROM promotions p
    WHERE p.promotion_id IN (
      SELECT pu.promotion_id FROM promotion_usages pu
      WHERE pu.order_id = p_order_id AND pu.status = 'APPLIED'
    )
    ORDER BY p.promotion_id ASC
    FOR UPDATE;

    PERFORM 1
    FROM promotion_products pp
    WHERE (pp.promotion_id, pp.variant_id) IN (
      SELECT DISTINCT oi.source_promotion_id, oi.variant_id
      FROM order_items oi
      JOIN promotion_usages pu
        ON pu.order_id = oi.order_id
       AND pu.promotion_id = oi.source_promotion_id
       AND pu.status = 'APPLIED'
      WHERE oi.order_id = p_order_id
        AND oi.is_gift = FALSE
        AND oi.source_promotion_id IS NOT NULL
    )
    ORDER BY pp.promotion_id ASC, pp.variant_id ASC
    FOR UPDATE;

    PERFORM 1
    FROM vouchers v
    WHERE v.voucher_id IN (
      SELECT pu.voucher_id FROM promotion_usages pu
      WHERE pu.order_id = p_order_id AND pu.status = 'APPLIED' AND pu.voucher_id IS NOT NULL
    )
    ORDER BY v.voucher_id ASC
    FOR UPDATE;

    FOR v_usage IN
      SELECT usage_id, promotion_id, voucher_id
      FROM promotion_usages
      WHERE order_id = p_order_id AND status = 'APPLIED'
      ORDER BY promotion_id ASC
      FOR UPDATE
    LOOP
      UPDATE promotion_usages
      SET status = 'RELEASED', released_at = NOW()
      WHERE usage_id = v_usage.usage_id;

      UPDATE promotions
      SET usage_count = GREATEST(0, usage_count - 1)
      WHERE promotion_id = v_usage.promotion_id;

      FOR v_fs_item IN
        SELECT variant_id, SUM(quantity)::INTEGER AS qty
        FROM order_items
        WHERE order_id = p_order_id AND source_promotion_id = v_usage.promotion_id AND is_gift = FALSE
        GROUP BY variant_id
        ORDER BY variant_id ASC
      LOOP
        UPDATE promotion_products
        SET quantity_used = GREATEST(0, quantity_used - v_fs_item.qty)
        WHERE promotion_id = v_usage.promotion_id AND variant_id = v_fs_item.variant_id;
      END LOOP;

      IF v_usage.voucher_id IS NOT NULL THEN
        UPDATE vouchers
        SET usage_count = GREATEST(0, usage_count - 1)
        WHERE voucher_id = v_usage.voucher_id;
      END IF;
    END LOOP;

    -- STEP 3 (C-03): Refund exchange credit on cancelled replacement orders
    IF v_order.replacement_for_order_id IS NOT NULL
       AND COALESCE(v_order.exchange_credit_amount, 0) > 0
       AND NOT EXISTS (SELECT 1 FROM refunds WHERE cancelled_replacement_order_id = p_order_id) THEN
      v_credit_rem := ROUND(v_order.exchange_credit_amount, 2);

      PERFORM 1
      FROM payments p
      WHERE p.order_id IN (
        WITH RECURSIVE anc AS (
          SELECT order_id, replacement_for_order_id, 1 AS depth
          FROM orders
          WHERE order_id = v_order.replacement_for_order_id
          UNION ALL
          SELECT o.order_id, o.replacement_for_order_id, a.depth + 1
          FROM orders o
          JOIN anc a ON o.order_id = a.replacement_for_order_id
          WHERE a.depth < 20
        )
        SELECT order_id FROM anc
      )
      ORDER BY p.payment_id ASC
      FOR UPDATE;

      FOR v_anc IN
        WITH RECURSIVE anc AS (
          SELECT order_id, replacement_for_order_id, 1 AS depth
          FROM orders
          WHERE order_id = v_order.replacement_for_order_id
          UNION ALL
          SELECT o.order_id, o.replacement_for_order_id, a.depth + 1
          FROM orders o
          JOIN anc a ON o.order_id = a.replacement_for_order_id
          WHERE a.depth < 20
        )
        SELECT pay.payment_id, pay.amount, pay.status, anc.depth
        FROM anc
        JOIN payments pay ON pay.order_id = anc.order_id
        WHERE pay.status IN ('COLLECTED', 'PARTIALLY_REFUNDED')
          AND pay.collected_at IS NOT NULL
        ORDER BY anc.depth ASC, pay.payment_id DESC
      LOOP
        EXIT WHEN v_credit_rem <= 0;

        SELECT COALESCE(SUM(rf.amount), 0) INTO v_anc_refunded
        FROM refunds rf
        WHERE rf.payment_id = v_anc.payment_id AND rf.status = 'COMPLETED';

        v_anc_avail := GREATEST(0, v_anc.amount - v_anc_refunded);
        IF v_anc_avail <= 0 THEN
          CONTINUE;
        END IF;

        v_alloc := ROUND(LEAST(v_credit_rem, v_anc_avail), 2);
        IF v_alloc > 0 THEN
          INSERT INTO refunds (
            return_id, cancelled_replacement_order_id, payment_id,
            merchandise_amount, shipping_amount, status, processed_by, note, refunded_at
          ) VALUES (
            v_order.source_return_id, p_order_id, v_anc.payment_id,
            v_alloc, 0.00, 'COMPLETED', p_actor_id,
            'Hoàn trả tín dụng đổi hàng do hủy đơn thay thế ' || v_order.order_code,
            NOW()
          );

          UPDATE payments
          SET status = CASE
            WHEN (v_anc_refunded + v_alloc) >= v_anc.amount THEN 'REFUNDED'
            ELSE 'PARTIALLY_REFUNDED'
          END
          WHERE payment_id = v_anc.payment_id;

          v_credit_rem := ROUND(v_credit_rem - v_alloc, 2);
        END IF;
      END LOOP;

      IF v_credit_rem > 0 THEN
        RAISE EXCEPTION 'REFUND_EXCEEDS_PAID_AMOUNT::Không đủ số dư đã thu trên chuỗi đơn gốc để hoàn tín dụng đổi hàng.';
      END IF;
    END IF;

    UPDATE payments
    SET status = 'CANCELLED'
    WHERE order_id = p_order_id AND status = 'PENDING';

    UPDATE orders
    SET status = 'CANCELLED',
        cancelled_at = NOW(),
        cancel_reason = p_reason
    WHERE order_id = p_order_id;
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('lucid.inventory_mutation_allowed', 'false', true);
    RAISE;
  END;
  PERFORM set_config('lucid.inventory_mutation_allowed', 'false', true);
END;
$$;

ALTER TABLE public.flash_sales ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.flash_sales FROM PUBLIC;

DO $$
DECLARE
  api_role TEXT;
BEGIN
  FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.flash_sales FROM %I', api_role);
    END IF;
  END LOOP;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lucid_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.flash_sales TO lucid_app;
    GRANT USAGE, SELECT ON SEQUENCE public.flash_sales_flash_sale_id_seq TO lucid_app;
    DROP POLICY IF EXISTS lucid_app_flash_sales_all ON public.flash_sales;
    CREATE POLICY lucid_app_flash_sales_all ON public.flash_sales
      FOR ALL TO lucid_app USING (true) WITH CHECK (true);
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lucid_vercel') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.flash_sales TO lucid_vercel;
    GRANT USAGE, SELECT ON SEQUENCE public.flash_sales_flash_sale_id_seq TO lucid_vercel;
    DROP POLICY IF EXISTS lucid_vercel_flash_sales_all ON public.flash_sales;
    CREATE POLICY lucid_vercel_flash_sales_all ON public.flash_sales
      FOR ALL TO lucid_vercel USING (true) WITH CHECK (true);
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'lucid_report_reader') THEN
    GRANT SELECT ON TABLE public.flash_sales TO lucid_report_reader;
    DROP POLICY IF EXISTS lucid_report_reader_flash_sales_select ON public.flash_sales;
    CREATE POLICY lucid_report_reader_flash_sales_select ON public.flash_sales
      FOR SELECT TO lucid_report_reader USING (true);
  END IF;
END;
$$;
