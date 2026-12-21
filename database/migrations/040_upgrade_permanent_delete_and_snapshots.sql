-- ==============================================================================
-- Migration 040: Upgrade Permanent Delete, Warehouse Snapshots & Cascade Purge
-- Preserves 100% of orders, payments, refunds, posted warehouse documents,
-- stock movements, reviews and promotion usage ledgers via snapshot columns +
-- ON DELETE SET NULL foreign keys, while enabling 1-click cascade permanent
-- delete from the Recycle Bin for categories, brands, products, SKUs, colors,
-- sizes, suppliers, promotions, vouchers, flash sales and banners whenever no
-- active/in-flight operational transaction depends on them.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Update immutability & review triggers to allow ONLY internal ON DELETE SET NULL
--    and NULL-snapshot backfill when transaction-local lucid.purge_in_progress = 'true'
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION fn_trg_protect_finalized_stock_receipt()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF OLD.status IN ('POSTED', 'CANCELLED') THEN
    IF TG_OP = 'UPDATE'
       AND current_setting('lucid.purge_in_progress', true) = 'true'
       AND NEW.receipt_id = OLD.receipt_id
       AND NEW.receipt_code = OLD.receipt_code
       AND NEW.created_by = OLD.created_by
       AND NEW.posted_by IS NOT DISTINCT FROM OLD.posted_by
       AND NEW.status = OLD.status
       AND NEW.note IS NOT DISTINCT FROM OLD.note
       AND NEW.posted_at IS NOT DISTINCT FROM OLD.posted_at
       AND NEW.created_at = OLD.created_at
       AND (NEW.supplier_id IS NULL OR NEW.supplier_id = OLD.supplier_id)
       AND (OLD.supplier_name_snapshot IS NULL OR NEW.supplier_name_snapshot = OLD.supplier_name_snapshot)
    THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'RECEIPT_IMMUTABLE::Không thể chỉnh sửa hoặc xóa phiếu nhập kho đã chốt hoặc đã hủy.';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION fn_trg_protect_finalized_stock_receipt_items()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_old_status VARCHAR(20);
  v_new_status VARCHAR(20);
BEGIN
  IF TG_OP = 'UPDATE'
     AND current_setting('lucid.purge_in_progress', true) = 'true'
     AND NEW.receipt_item_id = OLD.receipt_item_id
     AND NEW.receipt_id = OLD.receipt_id
     AND NEW.quantity = OLD.quantity
     AND NEW.unit_cost = OLD.unit_cost
     AND NEW.average_cost_before IS NOT DISTINCT FROM OLD.average_cost_before
     AND NEW.average_cost_after IS NOT DISTINCT FROM OLD.average_cost_after
     AND (NEW.variant_id IS NULL OR NEW.variant_id = OLD.variant_id)
     AND (OLD.sku_snapshot IS NULL OR NEW.sku_snapshot = OLD.sku_snapshot)
     AND (OLD.product_name_snapshot IS NULL OR NEW.product_name_snapshot = OLD.product_name_snapshot)
     AND (OLD.color_name_snapshot IS NULL OR NEW.color_name_snapshot = OLD.color_name_snapshot)
     AND (OLD.size_code_snapshot IS NULL OR NEW.size_code_snapshot = OLD.size_code_snapshot)
  THEN
    RETURN NEW;
  END IF;

  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT status INTO v_old_status FROM stock_receipts WHERE receipt_id = OLD.receipt_id;
    IF v_old_status IS DISTINCT FROM 'DRAFT' THEN
      RAISE EXCEPTION 'RECEIPT_IMMUTABLE::Không thể thay đổi chi tiết phiếu nhập kho đã chốt hoặc đã hủy.';
    END IF;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    SELECT status INTO v_new_status FROM stock_receipts WHERE receipt_id = NEW.receipt_id;
    IF v_new_status IS DISTINCT FROM 'DRAFT' THEN
      RAISE EXCEPTION 'RECEIPT_IMMUTABLE::Không thể thay đổi chi tiết phiếu nhập kho đã chốt hoặc đã hủy.';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION fn_trg_protect_finalized_stock_issue_items()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_old_status VARCHAR(20);
  v_new_status VARCHAR(20);
BEGIN
  IF TG_OP = 'UPDATE'
     AND current_setting('lucid.purge_in_progress', true) = 'true'
     AND NEW.issue_item_id = OLD.issue_item_id
     AND NEW.issue_id = OLD.issue_id
     AND NEW.order_item_id IS NOT DISTINCT FROM OLD.order_item_id
     AND NEW.quantity = OLD.quantity
     AND NEW.unit_cost = OLD.unit_cost
     AND (NEW.variant_id IS NULL OR NEW.variant_id = OLD.variant_id)
     AND (OLD.sku_snapshot IS NULL OR NEW.sku_snapshot = OLD.sku_snapshot)
     AND (OLD.product_name_snapshot IS NULL OR NEW.product_name_snapshot = OLD.product_name_snapshot)
     AND (OLD.color_name_snapshot IS NULL OR NEW.color_name_snapshot = OLD.color_name_snapshot)
     AND (OLD.size_code_snapshot IS NULL OR NEW.size_code_snapshot = OLD.size_code_snapshot)
  THEN
    RETURN NEW;
  END IF;

  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT status INTO v_old_status FROM stock_issues WHERE issue_id = OLD.issue_id;
    IF v_old_status IS DISTINCT FROM 'DRAFT' THEN
      RAISE EXCEPTION 'ISSUE_IMMUTABLE::Không thể thay đổi chi tiết phiếu xuất kho đã chốt hoặc đã hủy.';
    END IF;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    SELECT status INTO v_new_status FROM stock_issues WHERE issue_id = NEW.issue_id;
    IF v_new_status IS DISTINCT FROM 'DRAFT' THEN
      RAISE EXCEPTION 'ISSUE_IMMUTABLE::Không thể thay đổi chi tiết phiếu xuất kho đã chốt hoặc đã hủy.';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION fn_trg_protect_finalized_stock_check_items()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_old_status VARCHAR(20);
  v_new_status VARCHAR(20);
BEGIN
  IF TG_OP = 'UPDATE'
     AND current_setting('lucid.purge_in_progress', true) = 'true'
     AND NEW.check_item_id = OLD.check_item_id
     AND NEW.check_id = OLD.check_id
     AND NEW.expected_qty = OLD.expected_qty
     AND NEW.counted_qty = OLD.counted_qty
     AND NEW.note IS NOT DISTINCT FROM OLD.note
     AND (NEW.variant_id IS NULL OR NEW.variant_id = OLD.variant_id)
     AND (OLD.sku_snapshot IS NULL OR NEW.sku_snapshot = OLD.sku_snapshot)
     AND (OLD.product_name_snapshot IS NULL OR NEW.product_name_snapshot = OLD.product_name_snapshot)
     AND (OLD.color_name_snapshot IS NULL OR NEW.color_name_snapshot = OLD.color_name_snapshot)
     AND (OLD.size_code_snapshot IS NULL OR NEW.size_code_snapshot = OLD.size_code_snapshot)
  THEN
    RETURN NEW;
  END IF;

  IF TG_OP IN ('UPDATE', 'DELETE') THEN
    SELECT status INTO v_old_status FROM stock_checks WHERE check_id = OLD.check_id;
    IF v_old_status IS DISTINCT FROM 'DRAFT' THEN
      RAISE EXCEPTION 'STOCK_CHECK_IMMUTABLE::Không thể thay đổi chi tiết phiếu kiểm kê đã duyệt hoặc đã hủy.';
    END IF;
  END IF;

  IF TG_OP IN ('INSERT', 'UPDATE') THEN
    SELECT status INTO v_new_status FROM stock_checks WHERE check_id = NEW.check_id;
    IF v_new_status IS DISTINCT FROM 'DRAFT' THEN
      RAISE EXCEPTION 'STOCK_CHECK_IMMUTABLE::Không thể thay đổi chi tiết phiếu kiểm kê đã duyệt hoặc đã hủy.';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION fn_trg_validate_review()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_elig RECORD;
  v_actual_product_id BIGINT;
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW.order_item_id = OLD.order_item_id
     AND NEW.user_id = OLD.user_id
     AND (
       NEW.product_id = OLD.product_id
       OR (NEW.product_id IS NULL AND current_setting('lucid.purge_in_progress', true) = 'true')
     )
  THEN
    RETURN NEW;
  END IF;

  SELECT * INTO v_elig FROM fn_check_review_eligibility(NEW.order_item_id, NEW.user_id);
  IF NOT v_elig.is_eligible THEN
    RAISE EXCEPTION '%::Bạn chỉ có thể đánh giá sản phẩm đã mua trong đơn hàng đã nhận.', v_elig.error_code;
  END IF;

  SELECT pv.product_id INTO v_actual_product_id
  FROM order_items oi
  JOIN product_variants pv ON pv.variant_id = oi.variant_id
  WHERE oi.order_item_id = NEW.order_item_id;

  IF NEW.product_id IS DISTINCT FROM v_actual_product_id THEN
    RAISE EXCEPTION 'REVIEW_NOT_ELIGIBLE::Mã sản phẩm đánh giá không khớp chi tiết đơn hàng.';
  END IF;

  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 2. Add Historical Snapshot Columns + Backfill Existing Rows + BEFORE INSERT Triggers
-- ------------------------------------------------------------------------------

ALTER TABLE stock_receipts
  ADD COLUMN IF NOT EXISTS supplier_name_snapshot TEXT;

ALTER TABLE stock_receipt_items
  ADD COLUMN IF NOT EXISTS sku_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS product_name_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS color_name_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS size_code_snapshot TEXT;

ALTER TABLE stock_issue_items
  ADD COLUMN IF NOT EXISTS sku_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS product_name_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS color_name_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS size_code_snapshot TEXT;

ALTER TABLE stock_check_items
  ADD COLUMN IF NOT EXISTS sku_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS product_name_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS color_name_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS size_code_snapshot TEXT;

ALTER TABLE stock_movements
  ADD COLUMN IF NOT EXISTS sku_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS product_name_snapshot TEXT;

ALTER TABLE promotion_usages
  ADD COLUMN IF NOT EXISTS promotion_name_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS voucher_code_snapshot TEXT;

ALTER TABLE return_items
  ADD COLUMN IF NOT EXISTS exchange_sku_snapshot TEXT,
  ADD COLUMN IF NOT EXISTS exchange_product_name_snapshot TEXT;

-- Backfill existing historical rows safely inside this migration transaction
DO $$
BEGIN
  PERFORM set_config('lucid.purge_in_progress', 'true', true);

  UPDATE stock_receipts sr
  SET supplier_name_snapshot = s.name
  FROM suppliers s
  WHERE sr.supplier_id = s.supplier_id
    AND sr.supplier_name_snapshot IS NULL;

  UPDATE stock_receipt_items sri
  SET sku_snapshot = pv.sku,
      product_name_snapshot = p.name,
      color_name_snapshot = co.name,
      size_code_snapshot = sz.size_code
  FROM product_variants pv
  JOIN products p ON p.product_id = pv.product_id
  JOIN colors co ON co.color_id = pv.color_id
  JOIN sizes sz ON sz.size_id = pv.size_id
  WHERE sri.variant_id = pv.variant_id
    AND sri.sku_snapshot IS NULL;

  UPDATE stock_issue_items sii
  SET sku_snapshot = pv.sku,
      product_name_snapshot = p.name,
      color_name_snapshot = co.name,
      size_code_snapshot = sz.size_code
  FROM product_variants pv
  JOIN products p ON p.product_id = pv.product_id
  JOIN colors co ON co.color_id = pv.color_id
  JOIN sizes sz ON sz.size_id = pv.size_id
  WHERE sii.variant_id = pv.variant_id
    AND sii.sku_snapshot IS NULL;

  UPDATE stock_check_items sci
  SET sku_snapshot = pv.sku,
      product_name_snapshot = p.name,
      color_name_snapshot = co.name,
      size_code_snapshot = sz.size_code
  FROM product_variants pv
  JOIN products p ON p.product_id = pv.product_id
  JOIN colors co ON co.color_id = pv.color_id
  JOIN sizes sz ON sz.size_id = pv.size_id
  WHERE sci.variant_id = pv.variant_id
    AND sci.sku_snapshot IS NULL;

  UPDATE stock_movements sm
  SET sku_snapshot = pv.sku,
      product_name_snapshot = p.name
  FROM product_variants pv
  JOIN products p ON p.product_id = pv.product_id
  WHERE sm.variant_id = pv.variant_id
    AND sm.sku_snapshot IS NULL;

  UPDATE promotion_usages pu
  SET promotion_name_snapshot = pr.name
  FROM promotions pr
  WHERE pu.promotion_id = pr.promotion_id
    AND pu.promotion_name_snapshot IS NULL;

  UPDATE promotion_usages pu
  SET voucher_code_snapshot = v.code
  FROM vouchers v
  WHERE pu.voucher_id = v.voucher_id
    AND pu.voucher_code_snapshot IS NULL;

  UPDATE return_items ri
  SET exchange_sku_snapshot = pv.sku,
      exchange_product_name_snapshot = p.name
  FROM product_variants pv
  JOIN products p ON p.product_id = pv.product_id
  WHERE ri.exchange_variant_id = pv.variant_id
    AND ri.exchange_sku_snapshot IS NULL;

  PERFORM set_config('lucid.purge_in_progress', 'false', true);
END $$;

-- BEFORE INSERT snapshot triggers for all future records
CREATE OR REPLACE FUNCTION fn_snapshot_stock_receipt_supplier()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.supplier_id IS NOT NULL AND NEW.supplier_name_snapshot IS NULL THEN
    SELECT s.name INTO NEW.supplier_name_snapshot
    FROM suppliers s WHERE s.supplier_id = NEW.supplier_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_snapshot_stock_receipt_supplier ON stock_receipts;
CREATE TRIGGER trg_snapshot_stock_receipt_supplier
  BEFORE INSERT ON stock_receipts
  FOR EACH ROW
  EXECUTE FUNCTION fn_snapshot_stock_receipt_supplier();

CREATE OR REPLACE FUNCTION fn_snapshot_stock_item_catalog()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_row RECORD;
BEGIN
  IF NEW.variant_id IS NOT NULL AND (
    NEW.sku_snapshot IS NULL OR NEW.product_name_snapshot IS NULL
    OR NEW.color_name_snapshot IS NULL OR NEW.size_code_snapshot IS NULL
  ) THEN
    SELECT pv.sku, p.name AS product_name, co.name AS color_name, sz.size_code
    INTO v_row
    FROM product_variants pv
    JOIN products p ON p.product_id = pv.product_id
    JOIN colors co ON co.color_id = pv.color_id
    JOIN sizes sz ON sz.size_id = pv.size_id
    WHERE pv.variant_id = NEW.variant_id;
    IF FOUND THEN
      NEW.sku_snapshot := COALESCE(NEW.sku_snapshot, v_row.sku);
      NEW.product_name_snapshot := COALESCE(NEW.product_name_snapshot, v_row.product_name);
      NEW.color_name_snapshot := COALESCE(NEW.color_name_snapshot, v_row.color_name);
      NEW.size_code_snapshot := COALESCE(NEW.size_code_snapshot, v_row.size_code);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_snapshot_stock_receipt_item ON stock_receipt_items;
CREATE TRIGGER trg_snapshot_stock_receipt_item
  BEFORE INSERT ON stock_receipt_items
  FOR EACH ROW
  EXECUTE FUNCTION fn_snapshot_stock_item_catalog();

DROP TRIGGER IF EXISTS trg_snapshot_stock_issue_item ON stock_issue_items;
CREATE TRIGGER trg_snapshot_stock_issue_item
  BEFORE INSERT ON stock_issue_items
  FOR EACH ROW
  EXECUTE FUNCTION fn_snapshot_stock_item_catalog();

DROP TRIGGER IF EXISTS trg_snapshot_stock_check_item ON stock_check_items;
CREATE TRIGGER trg_snapshot_stock_check_item
  BEFORE INSERT ON stock_check_items
  FOR EACH ROW
  EXECUTE FUNCTION fn_snapshot_stock_item_catalog();

CREATE OR REPLACE FUNCTION fn_snapshot_stock_movement_catalog()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_row RECORD;
BEGIN
  IF NEW.variant_id IS NOT NULL AND (NEW.sku_snapshot IS NULL OR NEW.product_name_snapshot IS NULL) THEN
    SELECT pv.sku, p.name AS product_name
    INTO v_row
    FROM product_variants pv
    JOIN products p ON p.product_id = pv.product_id
    WHERE pv.variant_id = NEW.variant_id;
    IF FOUND THEN
      NEW.sku_snapshot := COALESCE(NEW.sku_snapshot, v_row.sku);
      NEW.product_name_snapshot := COALESCE(NEW.product_name_snapshot, v_row.product_name);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_snapshot_stock_movement_catalog ON stock_movements;
CREATE TRIGGER trg_snapshot_stock_movement_catalog
  BEFORE INSERT ON stock_movements
  FOR EACH ROW
  EXECUTE FUNCTION fn_snapshot_stock_movement_catalog();

CREATE OR REPLACE FUNCTION fn_snapshot_promotion_usage()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF NEW.promotion_id IS NOT NULL AND NEW.promotion_name_snapshot IS NULL THEN
    SELECT pr.name INTO NEW.promotion_name_snapshot
    FROM promotions pr WHERE pr.promotion_id = NEW.promotion_id;
  END IF;
  IF NEW.voucher_id IS NOT NULL AND NEW.voucher_code_snapshot IS NULL THEN
    SELECT v.code INTO NEW.voucher_code_snapshot
    FROM vouchers v WHERE v.voucher_id = NEW.voucher_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_snapshot_promotion_usage ON promotion_usages;
CREATE TRIGGER trg_snapshot_promotion_usage
  BEFORE INSERT ON promotion_usages
  FOR EACH ROW
  EXECUTE FUNCTION fn_snapshot_promotion_usage();

CREATE OR REPLACE FUNCTION fn_snapshot_return_exchange()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_row RECORD;
BEGIN
  IF NEW.exchange_variant_id IS NOT NULL AND (NEW.exchange_sku_snapshot IS NULL OR NEW.exchange_product_name_snapshot IS NULL) THEN
    SELECT pv.sku, p.name AS product_name
    INTO v_row
    FROM product_variants pv
    JOIN products p ON p.product_id = pv.product_id
    WHERE pv.variant_id = NEW.exchange_variant_id;
    IF FOUND THEN
      NEW.exchange_sku_snapshot := COALESCE(NEW.exchange_sku_snapshot, v_row.sku);
      NEW.exchange_product_name_snapshot := COALESCE(NEW.exchange_product_name_snapshot, v_row.product_name);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_snapshot_return_exchange ON return_items;
CREATE TRIGGER trg_snapshot_return_exchange
  BEFORE INSERT ON return_items
  FOR EACH ROW
  EXECUTE FUNCTION fn_snapshot_return_exchange();

-- ------------------------------------------------------------------------------
-- 3. Allow LIFECYCLE_PURGE stock write-off movements + convert historical FKs
--    to ON DELETE SET NULL so permanent deletes preserve 100% of historical rows
-- ------------------------------------------------------------------------------

ALTER TABLE stock_movements
  DROP CONSTRAINT IF EXISTS stock_movements_movement_type_check,
  ADD CONSTRAINT stock_movements_movement_type_check CHECK (
    movement_type IN (
      'RECEIPT', 'ORDER_RESERVE', 'ORDER_RELEASE', 'ORDER_ISSUE',
      'MANUAL_ISSUE', 'STOCK_ADJUST', 'RETURN_RESTOCK',
      'DELIVERY_FAILED_RESTOCK', 'LIFECYCLE_PURGE'
    )
  );

ALTER TABLE stock_movements
  DROP CONSTRAINT IF EXISTS stock_movements_source_type_check,
  ADD CONSTRAINT stock_movements_source_type_check CHECK (
    source_type IN ('STOCK_RECEIPT', 'STOCK_ISSUE', 'STOCK_CHECK', 'ORDER', 'RETURN', 'LIFECYCLE')
  );

ALTER TABLE stock_movements
  DROP CONSTRAINT IF EXISTS chk_stock_movements_exact_source_fk,
  ADD CONSTRAINT chk_stock_movements_exact_source_fk CHECK (
    (source_type = 'STOCK_RECEIPT' AND receipt_id IS NOT NULL AND issue_id IS NULL AND check_id IS NULL AND order_id IS NULL AND return_id IS NULL) OR
    (source_type = 'STOCK_ISSUE'   AND receipt_id IS NULL AND issue_id IS NOT NULL AND check_id IS NULL AND order_id IS NULL AND return_id IS NULL) OR
    (source_type = 'STOCK_CHECK'   AND receipt_id IS NULL AND issue_id IS NULL AND check_id IS NOT NULL AND order_id IS NULL AND return_id IS NULL) OR
    (source_type = 'ORDER'         AND receipt_id IS NULL AND issue_id IS NULL AND check_id IS NULL AND order_id IS NOT NULL AND return_id IS NULL) OR
    (source_type = 'RETURN'        AND receipt_id IS NULL AND issue_id IS NULL AND check_id IS NULL AND order_id IS NULL AND return_id IS NOT NULL) OR
    (source_type = 'LIFECYCLE'     AND receipt_id IS NULL AND issue_id IS NULL AND check_id IS NULL AND order_id IS NULL AND return_id IS NULL)
  );

-- Historical & ledger foreign keys: preserve rows via ON DELETE SET NULL
ALTER TABLE order_items ALTER COLUMN variant_id DROP NOT NULL;
ALTER TABLE order_items
  DROP CONSTRAINT IF EXISTS order_items_variant_id_fkey,
  ADD CONSTRAINT order_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES product_variants(variant_id) ON DELETE SET NULL;

ALTER TABLE order_items
  DROP CONSTRAINT IF EXISTS order_items_flash_sale_id_fkey,
  ADD CONSTRAINT order_items_flash_sale_id_fkey FOREIGN KEY (flash_sale_id) REFERENCES flash_sales(flash_sale_id) ON DELETE SET NULL;

ALTER TABLE order_items
  DROP CONSTRAINT IF EXISTS order_items_source_promotion_id_fkey,
  ADD CONSTRAINT order_items_source_promotion_id_fkey FOREIGN KEY (source_promotion_id) REFERENCES promotions(promotion_id) ON DELETE SET NULL;

ALTER TABLE return_items
  DROP CONSTRAINT IF EXISTS return_items_exchange_variant_id_fkey,
  ADD CONSTRAINT return_items_exchange_variant_id_fkey FOREIGN KEY (exchange_variant_id) REFERENCES product_variants(variant_id) ON DELETE SET NULL;

ALTER TABLE reviews ALTER COLUMN product_id DROP NOT NULL;
ALTER TABLE reviews
  DROP CONSTRAINT IF EXISTS reviews_product_id_fkey,
  ADD CONSTRAINT reviews_product_id_fkey FOREIGN KEY (product_id) REFERENCES products(product_id) ON DELETE SET NULL;

ALTER TABLE stock_receipt_items ALTER COLUMN variant_id DROP NOT NULL;
ALTER TABLE stock_receipt_items
  DROP CONSTRAINT IF EXISTS stock_receipt_items_variant_id_fkey,
  ADD CONSTRAINT stock_receipt_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES product_variants(variant_id) ON DELETE SET NULL;

ALTER TABLE stock_issue_items ALTER COLUMN variant_id DROP NOT NULL;
ALTER TABLE stock_issue_items
  DROP CONSTRAINT IF EXISTS stock_issue_items_variant_id_fkey,
  ADD CONSTRAINT stock_issue_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES product_variants(variant_id) ON DELETE SET NULL;

ALTER TABLE stock_check_items ALTER COLUMN variant_id DROP NOT NULL;
ALTER TABLE stock_check_items
  DROP CONSTRAINT IF EXISTS stock_check_items_variant_id_fkey,
  ADD CONSTRAINT stock_check_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES product_variants(variant_id) ON DELETE SET NULL;

ALTER TABLE stock_movements ALTER COLUMN variant_id DROP NOT NULL;
ALTER TABLE stock_movements
  DROP CONSTRAINT IF EXISTS stock_movements_variant_id_fkey,
  ADD CONSTRAINT stock_movements_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES product_variants(variant_id) ON DELETE SET NULL;

ALTER TABLE stock_receipts ALTER COLUMN supplier_id DROP NOT NULL;
ALTER TABLE stock_receipts
  DROP CONSTRAINT IF EXISTS stock_receipts_supplier_id_fkey,
  ADD CONSTRAINT stock_receipts_supplier_id_fkey FOREIGN KEY (supplier_id) REFERENCES suppliers(supplier_id) ON DELETE SET NULL;

ALTER TABLE promotion_usages ALTER COLUMN promotion_id DROP NOT NULL;
ALTER TABLE promotion_usages
  DROP CONSTRAINT IF EXISTS promotion_usages_promotion_id_fkey,
  ADD CONSTRAINT promotion_usages_promotion_id_fkey FOREIGN KEY (promotion_id) REFERENCES promotions(promotion_id) ON DELETE SET NULL;

ALTER TABLE promotion_usages
  DROP CONSTRAINT IF EXISTS promotion_usages_voucher_id_fkey,
  ADD CONSTRAINT promotion_usages_voucher_id_fkey FOREIGN KEY (voucher_id) REFERENCES vouchers(voucher_id) ON DELETE SET NULL;

-- ------------------------------------------------------------------------------
-- 4. Update vw_best_selling_products to preserve permanently deleted SKUs via snapshots
-- ------------------------------------------------------------------------------

CREATE OR REPLACE VIEW vw_best_selling_products
WITH (security_invoker = true) AS
WITH returned_by_oi AS (
  SELECT ri.order_item_id,
         COALESCE(SUM(ri.accepted_qty), 0)::INTEGER AS returned_qty
  FROM return_items ri
  JOIN returns r ON r.return_id = ri.return_id
  WHERE r.status IN ('INSPECTED', 'RESOLVED')
  GROUP BY ri.order_item_id
)
SELECT pv.product_id,
       COALESCE(p.name, oi.product_name_snapshot) AS product_name,
       p.slug AS product_slug,
       oi.variant_id,
       COALESCE(pv.sku, oi.sku_snapshot) AS sku,
       COALESCE(SUM(
         CASE WHEN NOT oi.is_gift THEN GREATEST(0, oi.quantity - COALESCE(rb.returned_qty, 0)) ELSE 0 END
       ), 0)::INTEGER AS net_sold_qty,
       COALESCE(SUM(
         CASE WHEN oi.is_gift THEN oi.quantity ELSE 0 END
       ), 0)::INTEGER AS gift_qty,
       ROUND(COALESCE(SUM(
         CASE WHEN NOT oi.is_gift THEN
           CASE WHEN COALESCE(rb.returned_qty, 0) >= oi.quantity THEN 0
                ELSE oi.line_total * (oi.quantity - COALESCE(rb.returned_qty, 0))::NUMERIC / oi.quantity::NUMERIC END
         ELSE 0 END
       ), 0), 2)::NUMERIC(15,2) AS net_sales_amount
FROM order_items oi
JOIN orders o ON o.order_id = oi.order_id
JOIN payments pay ON pay.order_id = o.order_id
LEFT JOIN product_variants pv ON pv.variant_id = oi.variant_id
LEFT JOIN products p ON p.product_id = pv.product_id
LEFT JOIN returned_by_oi rb ON rb.order_item_id = oi.order_item_id
WHERE o.status IN ('DELIVERED', 'COMPLETED')
  AND pay.status IN ('COLLECTED', 'PARTIALLY_REFUNDED', 'REFUNDED')
  AND pay.collected_at IS NOT NULL
GROUP BY pv.product_id, COALESCE(p.name, oi.product_name_snapshot), p.slug, oi.variant_id, COALESCE(pv.sku, oi.sku_snapshot)
ORDER BY net_sold_qty DESC, net_sales_amount DESC;

-- ------------------------------------------------------------------------------
-- 5. Upgraded Operational Blocker Checks, Impact Preview & Cascade Purge Engine
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION fn_sku_purge_blocker(p_variant_id BIGINT)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM inventory WHERE variant_id = p_variant_id AND quantity_reserved > 0) THEN
    RETURN 'SKU đang có tồn kho giữ chỗ cho đơn hàng chưa xử lý.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM order_items oi
    JOIN orders o ON o.order_id = oi.order_id
    WHERE oi.variant_id = p_variant_id
      AND o.status IN ('PENDING', 'CONFIRMED', 'PACKING', 'SHIPPING', 'DELIVERY_FAILED', 'DELIVERED')
  ) THEN
    RETURN 'SKU đang nằm trong đơn hàng chưa hoàn tất (đang xử lý, vận chuyển hoặc chờ thu COD).';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM return_items ri
    JOIN returns r ON r.return_id = ri.return_id
    JOIN order_items oi ON oi.order_item_id = ri.order_item_id
    WHERE (oi.variant_id = p_variant_id OR ri.exchange_variant_id = p_variant_id)
      AND r.status IN ('REQUESTED', 'APPROVED', 'RECEIVED', 'INSPECTED')
  ) THEN
    RETURN 'SKU đang liên quan đến phiếu đổi/trả hàng chưa hoàn tất.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM stock_receipt_items sri
    JOIN stock_receipts sr ON sr.receipt_id = sri.receipt_id
    WHERE sri.variant_id = p_variant_id AND sr.status = 'DRAFT'
  ) OR EXISTS (
    SELECT 1 FROM stock_issue_items sii
    JOIN stock_issues si ON si.issue_id = sii.issue_id
    WHERE sii.variant_id = p_variant_id AND si.status = 'DRAFT'
  ) OR EXISTS (
    SELECT 1 FROM stock_check_items sci
    JOIN stock_checks sc ON sc.check_id = sci.check_id
    WHERE sci.variant_id = p_variant_id AND sc.status = 'DRAFT'
  ) THEN
    RETURN 'SKU đang nằm trong phiếu kho nháp chưa chốt.';
  END IF;

  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION fn_lifecycle_sku_safe(p_id BIGINT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SET search_path = pg_catalog, public, pg_temp
AS $$
  SELECT fn_sku_purge_blocker(p_id) IS NULL
$$;

CREATE OR REPLACE FUNCTION fn_recycle_purge_impact(k TEXT, x BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_cats INT := 0;
  v_prods INT := 0;
  v_vars INT := 0;
  v_vouchers INT := 0;
  v_stock BIGINT := 0;
  v_orders INT := 0;
  v_receipts INT := 0;
BEGIN
  IF k = 'categories' THEN
    WITH RECURSIVE tree(id) AS (
      SELECT category_id FROM categories WHERE category_id = x
      UNION ALL
      SELECT c.category_id FROM categories c JOIN tree t ON c.parent_id = t.id
    ),
    prods AS (SELECT product_id FROM products WHERE category_id IN (SELECT id FROM tree)),
    vars AS (SELECT variant_id FROM product_variants WHERE product_id IN (SELECT product_id FROM prods))
    SELECT
      GREATEST(0, (SELECT count(*)::int FROM tree) - 1),
      (SELECT count(*)::int FROM prods),
      (SELECT count(*)::int FROM vars),
      COALESCE((SELECT sum(quantity_on_hand)::bigint FROM inventory WHERE variant_id IN (SELECT variant_id FROM vars)), 0),
      (SELECT count(DISTINCT oi.order_id)::int FROM order_items oi WHERE oi.variant_id IN (SELECT variant_id FROM vars)),
      (SELECT count(DISTINCT sri.receipt_id)::int FROM stock_receipt_items sri WHERE sri.variant_id IN (SELECT variant_id FROM vars))
    INTO v_cats, v_prods, v_vars, v_stock, v_orders, v_receipts;

  ELSIF k = 'brands' THEN
    WITH prods AS (SELECT product_id FROM products WHERE brand_id = x),
    vars AS (SELECT variant_id FROM product_variants WHERE product_id IN (SELECT product_id FROM prods))
    SELECT
      (SELECT count(*)::int FROM prods),
      (SELECT count(*)::int FROM vars),
      COALESCE((SELECT sum(quantity_on_hand)::bigint FROM inventory WHERE variant_id IN (SELECT variant_id FROM vars)), 0),
      (SELECT count(DISTINCT oi.order_id)::int FROM order_items oi WHERE oi.variant_id IN (SELECT variant_id FROM vars)),
      (SELECT count(DISTINCT sri.receipt_id)::int FROM stock_receipt_items sri WHERE sri.variant_id IN (SELECT variant_id FROM vars))
    INTO v_prods, v_vars, v_stock, v_orders, v_receipts;

  ELSIF k = 'products' THEN
    WITH vars AS (SELECT variant_id FROM product_variants WHERE product_id = x)
    SELECT
      (SELECT count(*)::int FROM vars),
      COALESCE((SELECT sum(quantity_on_hand)::bigint FROM inventory WHERE variant_id IN (SELECT variant_id FROM vars)), 0),
      (SELECT count(DISTINCT oi.order_id)::int FROM order_items oi WHERE oi.variant_id IN (SELECT variant_id FROM vars)),
      (SELECT count(DISTINCT sri.receipt_id)::int FROM stock_receipt_items sri WHERE sri.variant_id IN (SELECT variant_id FROM vars))
    INTO v_vars, v_stock, v_orders, v_receipts;

  ELSIF k = 'variants' THEN
    SELECT
      COALESCE((SELECT quantity_on_hand::bigint FROM inventory WHERE variant_id = x), 0),
      (SELECT count(DISTINCT order_id)::int FROM order_items WHERE variant_id = x),
      (SELECT count(DISTINCT receipt_id)::int FROM stock_receipt_items WHERE variant_id = x)
    INTO v_stock, v_orders, v_receipts;

  ELSIF k IN ('colors', 'sizes') THEN
    WITH vars AS (
      SELECT variant_id FROM product_variants
      WHERE (k = 'colors' AND color_id = x) OR (k = 'sizes' AND size_id = x)
    )
    SELECT
      (SELECT count(*)::int FROM vars),
      COALESCE((SELECT sum(quantity_on_hand)::bigint FROM inventory WHERE variant_id IN (SELECT variant_id FROM vars)), 0),
      (SELECT count(DISTINCT oi.order_id)::int FROM order_items oi WHERE oi.variant_id IN (SELECT variant_id FROM vars)),
      (SELECT count(DISTINCT sri.receipt_id)::int FROM stock_receipt_items sri WHERE sri.variant_id IN (SELECT variant_id FROM vars))
    INTO v_vars, v_stock, v_orders, v_receipts;

  ELSIF k = 'promotions' THEN
    SELECT
      (SELECT count(*)::int FROM vouchers WHERE promotion_id = x),
      (SELECT count(DISTINCT order_id)::int FROM promotion_usages WHERE promotion_id = x)
    INTO v_vouchers, v_orders;

  ELSIF k = 'vouchers' THEN
    SELECT (SELECT count(DISTINCT order_id)::int FROM promotion_usages WHERE voucher_id = x)
    INTO v_orders;

  ELSIF k = 'flash-sales' THEN
    SELECT (SELECT count(DISTINCT order_id)::int FROM order_items WHERE flash_sale_id = x)
    INTO v_orders;

  ELSIF k = 'suppliers' THEN
    SELECT (SELECT count(*)::int FROM stock_receipts WHERE supplier_id = x)
    INTO v_receipts;
  END IF;

  RETURN jsonb_build_object(
    'childCategories', v_cats,
    'products', v_prods,
    'variants', v_vars,
    'vouchers', v_vouchers,
    'stockOnHandToWriteOff', v_stock,
    'historicalOrdersPreserved', v_orders,
    'historicalReceiptsPreserved', v_receipts
  );
END;
$$;

CREATE OR REPLACE FUNCTION fn_recycle_reason(k TEXT, x BIGINT, op TEXT)
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  old_status TEXT;
  batch BIGINT;
  v_blocker TEXT;
BEGIN
  SELECT previous_status, batch_id INTO old_status, batch FROM recycle_bin WHERE kind = k AND id = x;
  IF NOT FOUND THEN RETURN 'Bản ghi không còn trong thùng rác.'; END IF;

  IF op = 'restore' THEN
    IF k = 'categories' AND EXISTS(SELECT FROM categories c JOIN categories p ON c.parent_id = p.category_id
      WHERE c.category_id = x AND p.status <> 'ACTIVE') THEN RETURN 'Cần khôi phục danh mục cha trước.'; END IF;
    IF k = 'products' AND EXISTS(SELECT FROM products p JOIN brands b USING(brand_id) JOIN categories c USING(category_id)
      WHERE p.product_id = x AND (b.status <> 'ACTIVE' OR c.status <> 'ACTIVE')) THEN RETURN 'Thương hiệu hoặc danh mục đang ngừng hoạt động.'; END IF;
    IF k = 'variants' AND EXISTS(SELECT FROM product_variants v JOIN products p USING(product_id)
      JOIN brands b USING(brand_id) JOIN categories c USING(category_id) JOIN colors co USING(color_id) JOIN sizes s USING(size_id)
      WHERE v.variant_id = x AND 'INACTIVE' IN (p.status, b.status, c.status, co.status, s.status))
      THEN RETURN 'Sản phẩm, thương hiệu, danh mục, màu hoặc kích thước chưa hoạt động.'; END IF;
    IF k = 'banners' AND (SELECT count(*) FROM hero_banners h WHERE NOT EXISTS(
      SELECT FROM recycle_bin WHERE kind = 'banners' AND id = h.banner_id)) >= 10 THEN RETURN 'Đã đủ 10 ảnh bìa.'; END IF;
    IF k = 'vouchers' AND EXISTS(SELECT FROM vouchers v JOIN promotions p USING(promotion_id) WHERE v.voucher_id = x
      AND (old_status = 'EXPIRED' OR p.end_at <= now() OR p.status = 'ENDED' OR EXISTS(SELECT FROM recycle_bin WHERE kind = 'promotions' AND id = p.promotion_id)))
      THEN RETURN 'Voucher đã hết hạn hoặc chương trình đang lưu trữ.'; END IF;
    IF k = 'promotions' AND EXISTS(SELECT FROM promotions WHERE promotion_id = x AND (end_at <= now() OR old_status = 'ENDED'))
      THEN RETURN 'Khuyến mãi đã kết thúc.'; END IF;
    IF k = 'promotions' AND old_status = 'ACTIVE' AND EXISTS(
      SELECT FROM product_variants v JOIN products p USING(product_id) WHERE (v.status <> 'ACTIVE' OR p.status <> 'ACTIVE')
      AND (EXISTS(SELECT FROM promotion_products pp WHERE pp.promotion_id = x AND pp.variant_id = v.variant_id)
        OR EXISTS(SELECT FROM promotion_gifts g WHERE g.promotion_id = x AND v.variant_id IN (g.buy_variant_id, g.gift_variant_id))))
      THEN RETURN 'SKU khuyến mãi chưa hoạt động.'; END IF;
    IF k = 'flash-sales' AND EXISTS(SELECT FROM flash_sales f JOIN products p USING(product_id)
      WHERE f.flash_sale_id = x AND (f.end_at <= now() OR old_status = 'ENDED' OR p.status <> 'ACTIVE'))
      THEN RETURN 'Flash Sale đã hết hạn hoặc sản phẩm ngừng bán.'; END IF;

  ELSIF op = 'purge' THEN
    IF k = 'variants' THEN
      RETURN fn_sku_purge_blocker(x);

    ELSIF k IN ('products', 'brands', 'categories', 'colors', 'sizes') THEN
      SELECT b.reason INTO v_blocker
      FROM (
        SELECT fn_sku_purge_blocker(v.variant_id) AS reason
        FROM fn_lifecycle_variants(k, ARRAY[x]) v
      ) b
      WHERE b.reason IS NOT NULL
      LIMIT 1;
      IF v_blocker IS NOT NULL THEN
        RETURN v_blocker;
      END IF;

      IF k IN ('products', 'brands', 'categories') AND EXISTS (
        SELECT 1
        FROM flash_sales fs
        JOIN order_items oi ON oi.flash_sale_id = fs.flash_sale_id
        JOIN orders o ON o.order_id = oi.order_id
        WHERE fs.product_id IN (SELECT product_id FROM fn_lifecycle_products(k, ARRAY[x]))
          AND o.status IN ('PENDING', 'CONFIRMED', 'PACKING', 'SHIPPING', 'DELIVERY_FAILED', 'DELIVERED')
      ) THEN
        RETURN 'Có chương trình Flash Sale đang gắn với đơn hàng chưa hoàn tất.';
      END IF;

    ELSIF k = 'suppliers' THEN
      IF EXISTS (SELECT 1 FROM stock_receipts WHERE supplier_id = x AND status = 'DRAFT') THEN
        RETURN 'Nhà cung cấp đang có phiếu nhập kho nháp chưa chốt.';
      END IF;

    ELSIF k = 'promotions' THEN
      IF EXISTS (
        SELECT 1 FROM promotion_usages pu
        JOIN orders o ON o.order_id = pu.order_id
        WHERE pu.promotion_id = x
          AND o.status IN ('PENDING', 'CONFIRMED', 'PACKING', 'SHIPPING', 'DELIVERY_FAILED', 'DELIVERED')
      ) OR EXISTS (
        SELECT 1 FROM order_items oi
        JOIN orders o ON o.order_id = oi.order_id
        WHERE oi.source_promotion_id = x
          AND o.status IN ('PENDING', 'CONFIRMED', 'PACKING', 'SHIPPING', 'DELIVERY_FAILED', 'DELIVERED')
      ) THEN
        RETURN 'Chương trình khuyến mãi đang gắn với đơn hàng chưa hoàn tất.';
      END IF;

    ELSIF k = 'vouchers' THEN
      IF EXISTS (
        SELECT 1 FROM promotion_usages pu
        JOIN orders o ON o.order_id = pu.order_id
        WHERE pu.voucher_id = x
          AND o.status IN ('PENDING', 'CONFIRMED', 'PACKING', 'SHIPPING', 'DELIVERY_FAILED', 'DELIVERED')
      ) THEN
        RETURN 'Voucher đang được sử dụng bởi đơn hàng chưa hoàn tất.';
      END IF;

    ELSIF k = 'flash-sales' THEN
      IF EXISTS (
        SELECT 1 FROM order_items oi
        JOIN orders o ON o.order_id = oi.order_id
        WHERE oi.flash_sale_id = x
          AND o.status IN ('PENDING', 'CONFIRMED', 'PACKING', 'SHIPPING', 'DELIVERY_FAILED', 'DELIVERED')
      ) THEN
        RETURN 'Flash Sale đang được sử dụng bởi đơn hàng chưa hoàn tất.';
      END IF;
    END IF;
  END IF;

  RETURN NULL;
END;
$$;

-- Internal atomic cascade helpers (strictly invoked inside fn_recycle under advisory lock)
CREATE OR REPLACE FUNCTION fn_purge_variant_internal(p_variant_id BIGINT, p_actor BIGINT, p_reason TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_blocker TEXT;
  v_inv RECORD;
  v_meta RECORD;
  v_urls TEXT[];
BEGIN
  SELECT pv.variant_id, pv.sku, p.name AS product_name, b.name AS brand_name
  INTO v_meta
  FROM product_variants pv
  JOIN products p ON p.product_id = pv.product_id
  JOIN brands b ON b.brand_id = p.brand_id
  WHERE pv.variant_id = p_variant_id
  FOR UPDATE OF pv;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('kind', 'variants', 'id', p_variant_id::text, 'action', 'blocked', 'reason', 'Không tìm thấy SKU.');
  END IF;

  SELECT * INTO v_inv FROM inventory WHERE variant_id = p_variant_id FOR UPDATE;
  v_blocker := fn_sku_purge_blocker(p_variant_id);
  IF v_blocker IS NOT NULL THEN
    RAISE EXCEPTION 'BUSINESS_RULE_VIOLATION::%', v_blocker;
  END IF;

  -- Preserve historical brand snapshot on any pre-039 order_items before nulling variant_id
  UPDATE order_items
  SET brand_name_snapshot = COALESCE(brand_name_snapshot, v_meta.brand_name)
  WHERE variant_id = p_variant_id AND brand_name_snapshot IS NULL;

  -- Queue variant-specific images for R2 cleanup (still protected by order_items.image_url_snapshot)
  v_urls := ARRAY(SELECT image_url FROM product_images WHERE variant_id = p_variant_id);
  INSERT INTO storage_cleanup_jobs(image_url)
  SELECT DISTINCT url FROM unnest(v_urls) url WHERE url IS NOT NULL
  ON CONFLICT(image_url) DO UPDATE
    SET completed_at = NULL, next_attempt_at = now(), attempts = 0, last_attempt_at = NULL;

  DELETE FROM product_images WHERE variant_id = p_variant_id;
  DELETE FROM cart_items WHERE variant_id = p_variant_id;
  DELETE FROM promotion_products WHERE variant_id = p_variant_id;
  DELETE FROM promotion_gifts WHERE buy_variant_id = p_variant_id OR gift_variant_id = p_variant_id;

  -- Audited inventory write-off if unused on-hand stock remains (quantity_reserved is guaranteed 0)
  IF v_inv.variant_id IS NOT NULL THEN
    IF v_inv.quantity_on_hand > 0 THEN
      INSERT INTO stock_movements (
        variant_id, sku_snapshot, product_name_snapshot,
        movement_type, delta_on_hand, delta_reserved,
        balance_on_hand_after, balance_reserved_after, unit_cost,
        source_type, actor_id, note
      ) VALUES (
        p_variant_id, v_meta.sku, v_meta.product_name,
        'LIFECYCLE_PURGE', -v_inv.quantity_on_hand, 0,
        0, 0, v_inv.average_cost,
        'LIFECYCLE', p_actor,
        'Xuất hủy tồn kho khi xóa vĩnh viễn từ Thùng rác: ' || p_reason
      );
      UPDATE inventory SET quantity_on_hand = 0 WHERE variant_id = p_variant_id;
    END IF;
    DELETE FROM inventory WHERE variant_id = p_variant_id;
  END IF;

  DELETE FROM recycle_bin WHERE kind = 'variants' AND id = p_variant_id;
  DELETE FROM product_variants WHERE variant_id = p_variant_id;

  INSERT INTO data_lifecycle_audit(actor_id, entity_kind, entity_id, action, reason)
  VALUES (p_actor, 'variants', p_variant_id, 'deleted', p_reason);

  RETURN jsonb_build_object('kind', 'variants', 'id', p_variant_id::text, 'action', 'deleted');
END;
$$;

CREATE OR REPLACE FUNCTION fn_purge_product_internal(p_product_id BIGINT, p_actor BIGINT, p_reason TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_rec RECORD;
  v_urls TEXT[];
  v_children JSONB := '[]'::jsonb;
  v_child JSONB;
BEGIN
  PERFORM 1 FROM products WHERE product_id = p_product_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('kind', 'products', 'id', p_product_id::text, 'action', 'blocked', 'reason', 'Không tìm thấy sản phẩm.');
  END IF;

  FOR v_rec IN SELECT variant_id FROM product_variants WHERE product_id = p_product_id ORDER BY variant_id LOOP
    v_child := fn_purge_variant_internal(v_rec.variant_id, p_actor, p_reason);
    v_children := v_children || jsonb_build_array(v_child);
  END LOOP;

  v_urls := ARRAY(SELECT image_url FROM product_images WHERE product_id = p_product_id);
  INSERT INTO storage_cleanup_jobs(image_url)
  SELECT DISTINCT url FROM unnest(v_urls) url WHERE url IS NOT NULL
  ON CONFLICT(image_url) DO UPDATE
    SET completed_at = NULL, next_attempt_at = now(), attempts = 0, last_attempt_at = NULL;

  -- Clean up any flash sales attached to this product (order_items.flash_sale_id -> NULL safely)
  FOR v_rec IN SELECT flash_sale_id FROM flash_sales WHERE product_id = p_product_id ORDER BY flash_sale_id LOOP
    DELETE FROM recycle_bin WHERE kind = 'flash-sales' AND id = v_rec.flash_sale_id;
    DELETE FROM flash_sales WHERE flash_sale_id = v_rec.flash_sale_id;
    INSERT INTO data_lifecycle_audit(actor_id, entity_kind, entity_id, action, reason)
    VALUES (p_actor, 'flash-sales', v_rec.flash_sale_id, 'deleted', p_reason);
    v_children := v_children || jsonb_build_array(
      jsonb_build_object('kind', 'flash-sales', 'id', v_rec.flash_sale_id::text, 'action', 'deleted')
    );
  END LOOP;

  DELETE FROM wishlists WHERE product_id = p_product_id;
  DELETE FROM recommended_products WHERE product_id = p_product_id;
  DELETE FROM product_provenance WHERE product_id = p_product_id;
  DELETE FROM product_images WHERE product_id = p_product_id;

  DELETE FROM recycle_bin WHERE kind = 'products' AND id = p_product_id;
  DELETE FROM products WHERE product_id = p_product_id;

  INSERT INTO data_lifecycle_audit(actor_id, entity_kind, entity_id, action, reason)
  VALUES (p_actor, 'products', p_product_id, 'deleted', p_reason);

  RETURN jsonb_build_object('kind', 'products', 'id', p_product_id::text, 'action', 'deleted', 'children', v_children);
END;
$$;

CREATE OR REPLACE FUNCTION fn_recycle(k TEXT, x BIGINT, actor BIGINT, why TEXT, op TEXT, children BOOLEAN DEFAULT false)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  t RECORD;
  s RECORD;
  metadata JSONB;
  prior TEXT;
  entry BIGINT;
  batch BIGINT;
  b recycle_bin%ROWTYPE;
  msg TEXT;
  outcomes JSONB := '[]';
  child JSONB;
  urls TEXT[];
BEGIN
  PERFORM pg_advisory_xact_lock(120037);
  IF k = 'banners' THEN PERFORM pg_advisory_xact_lock(2026121429); END IF;
  SELECT * INTO t FROM fn_archive_target(k);
  IF NOT FOUND OR op IS NULL OR op NOT IN ('archive', 'restore', 'purge') OR length(trim(coalesce(why, ''))) NOT BETWEEN 1 AND 300
    OR NOT EXISTS (
      SELECT FROM users u JOIN user_roles ur USING(user_id) JOIN roles r USING(role_id)
      WHERE u.user_id = actor AND u.status = 'ACTIVE' AND (
        role_code = 'ADMIN'
        OR (role_code = 'WAREHOUSE_STAFF' AND k = 'suppliers')
        OR (role_code = 'PROMOTION_STAFF' AND k IN ('promotions', 'vouchers', 'flash-sales'))
      )
    )
  THEN
    RAISE EXCEPTION 'FORBIDDEN::Không có quyền xử lý bản ghi.';
  END IF;

  PERFORM set_config('lucid.actor_id', actor::text, true);
  PERFORM set_config('lucid.status_reason', why, true);
  EXECUTE format('SELECT to_jsonb(d) FROM %I d WHERE %I=$1 FOR UPDATE', t.tab, t.pk) INTO metadata USING x;
  SELECT * INTO b FROM recycle_bin WHERE kind = k AND id = x FOR UPDATE;

  IF metadata IS NULL THEN
    msg := 'Không tìm thấy bản ghi.';
  ELSIF op = 'archive' THEN
    IF b.id IS NOT NULL THEN msg := 'Đã có trong thùng rác.'; END IF;
  ELSE
    msg := fn_recycle_reason(k, x, op);
  END IF;

  IF msg IS NOT NULL THEN
    RETURN jsonb_build_object('id', x::text, 'kind', k, 'action', 'blocked', 'reason', msg);
  END IF;

  IF op = 'archive' THEN
    FOR s IN
      SELECT a.*, m.* FROM fn_archive_scope(k, x) a CROSS JOIN LATERAL fn_archive_target(a.kind) m
      WHERE NOT EXISTS(SELECT FROM recycle_bin z WHERE z.kind = a.kind AND z.id = a.id)
      ORDER BY depth, a.id
    LOOP
      EXECUTE format('SELECT to_jsonb(d) FROM %I d WHERE %I=$1 FOR UPDATE', s.tab, s.pk) INTO metadata USING s.id;
      prior := coalesce(metadata->>'status', metadata->>'is_active');
      INSERT INTO data_lifecycle_audit(actor_id, entity_kind, entity_id, action, reason)
        VALUES(actor, s.kind, s.id, 'archived', why) RETURNING audit_id INTO entry;
      batch := coalesce(batch, entry);
      INSERT INTO recycle_bin(kind, id, label, previous_status, audit_id, batch_id)
        VALUES(s.kind, s.id, coalesce(nullif(metadata->>s.title, ''), '#' || s.id), prior, entry, batch);
    END LOOP;

    IF k IN ('products', 'brands', 'categories', 'colors', 'sizes', 'variants') THEN
      PERFORM fn_retire_variants(ARRAY(SELECT variant_id FROM fn_lifecycle_variants(k, ARRAY[x])), actor, why);
      DELETE FROM recommended_products WHERE product_id IN (
        SELECT id FROM recycle_bin WHERE batch_id = batch AND kind = 'products'
      );
    END IF;

    FOR s IN
      SELECT z.*, m.* FROM recycle_bin z CROSS JOIN LATERAL fn_archive_target(z.kind) m
      WHERE z.batch_id = batch ORDER BY audit_id
    LOOP
      IF s.kind = 'banners' THEN
        UPDATE hero_banners SET is_active = false WHERE banner_id = s.id;
      ELSIF s.previous_status NOT IN (s.paused, 'ENDED', 'EXPIRED') THEN
        EXECUTE format('UPDATE %I SET status=$1 WHERE %I=$2', s.tab, s.pk) USING s.paused, s.id;
      END IF;
    END LOOP;

  ELSIF op = 'restore' THEN
    DELETE FROM recycle_bin WHERE kind = k AND id = x;
    PERFORM set_config('lucid.actor_id', '', true);
    IF k = 'banners' THEN
      UPDATE hero_banners SET is_active = b.previous_status::boolean WHERE banner_id = x;
    ELSE
      EXECUTE format('UPDATE %I SET status=$1 WHERE %I=$2 AND status<>$1', t.tab, t.pk) USING b.previous_status, x;
    END IF;
    PERFORM set_config('lucid.actor_id', actor::text, true);

    IF children THEN
      FOR s IN
        SELECT z.* FROM fn_archive_scope(k, x) a JOIN recycle_bin z USING(kind, id)
        WHERE z.batch_id = b.batch_id ORDER BY a.depth, a.id
      LOOP
        BEGIN
          child := fn_recycle(s.kind, s.id, actor, why, 'restore', false);
        EXCEPTION WHEN integrity_constraint_violation OR raise_exception THEN
          child := jsonb_build_object('kind', s.kind, 'id', s.id::text, 'action', 'blocked', 'reason', 'Không đủ điều kiện khôi phục.');
        END;
        outcomes := outcomes || jsonb_build_array(child);
      END LOOP;
    END IF;

    INSERT INTO data_lifecycle_audit(actor_id, entity_kind, entity_id, action, reason)
    VALUES (actor, k, x, 'restored', why);

  ELSE
    -- PERMANENT DELETE (purge) with snapshot preservation & automatic cascade
    IF k IN ('variants', 'products', 'brands', 'categories', 'colors', 'sizes') THEN
      PERFORM FROM inventory
      WHERE variant_id IN (SELECT variant_id FROM fn_lifecycle_variants(k, ARRAY[x]))
      ORDER BY variant_id FOR UPDATE;
      msg := fn_recycle_reason(k, x, 'purge');
      IF msg IS NOT NULL THEN
        RETURN jsonb_build_object('id', x::text, 'kind', k, 'action', 'blocked', 'reason', msg);
      END IF;
    END IF;

    PERFORM set_config('lucid.purge_in_progress', 'true', true);
    PERFORM set_config('lucid.inventory_mutation_allowed', 'true', true);
    BEGIN
      IF k = 'variants' THEN
        PERFORM fn_purge_variant_internal(x, actor, why);

      ELSIF k = 'products' THEN
        child := fn_purge_product_internal(x, actor, why);
        outcomes := COALESCE(child->'children', '[]'::jsonb);

      ELSIF k = 'brands' THEN
        FOR s IN SELECT product_id FROM products WHERE brand_id = x ORDER BY product_id LOOP
          child := fn_purge_product_internal(s.product_id, actor, why);
          outcomes := outcomes || jsonb_build_array(child - 'children') || COALESCE(child->'children', '[]'::jsonb);
        END LOOP;
        urls := ARRAY[metadata->>'banner_image_url', metadata->>'banner_original_image_url'];
        INSERT INTO storage_cleanup_jobs(image_url)
        SELECT DISTINCT url FROM unnest(urls) url WHERE url IS NOT NULL
        ON CONFLICT(image_url) DO UPDATE
          SET completed_at = NULL, next_attempt_at = now(), attempts = 0, last_attempt_at = NULL;
        DELETE FROM recycle_bin WHERE kind = 'brands' AND id = x;
        DELETE FROM brands WHERE brand_id = x;
        INSERT INTO data_lifecycle_audit(actor_id, entity_kind, entity_id, action, reason)
        VALUES (actor, 'brands', x, 'deleted', why);

      ELSIF k = 'categories' THEN
        -- Purge all products across the entire category subtree first
        FOR s IN
          SELECT product_id FROM fn_lifecycle_products('categories', ARRAY[x]) ORDER BY product_id
        LOOP
          child := fn_purge_product_internal(s.product_id, actor, why);
          outcomes := outcomes || jsonb_build_array(child - 'children') || COALESCE(child->'children', '[]'::jsonb);
        END LOOP;
        -- Purge descendant categories deepest-first
        FOR s IN
          WITH RECURSIVE tree(cid, depth, path) AS (
            SELECT category_id, 0, ARRAY[category_id] FROM categories WHERE category_id = x
            UNION ALL
            SELECT c.category_id, tr.depth + 1, tr.path || c.category_id
            FROM categories c JOIN tree tr ON c.parent_id = tr.cid
            WHERE NOT c.category_id = ANY(tr.path)
          )
          SELECT cid FROM tree WHERE depth > 0 ORDER BY depth DESC, cid DESC
        LOOP
          DELETE FROM recycle_bin WHERE kind = 'categories' AND id = s.cid;
          DELETE FROM categories WHERE category_id = s.cid;
          INSERT INTO data_lifecycle_audit(actor_id, entity_kind, entity_id, action, reason)
          VALUES (actor, 'categories', s.cid, 'deleted', why);
          outcomes := outcomes || jsonb_build_array(
            jsonb_build_object('kind', 'categories', 'id', s.cid::text, 'action', 'deleted')
          );
        END LOOP;
        DELETE FROM recycle_bin WHERE kind = 'categories' AND id = x;
        DELETE FROM categories WHERE category_id = x;
        INSERT INTO data_lifecycle_audit(actor_id, entity_kind, entity_id, action, reason)
        VALUES (actor, 'categories', x, 'deleted', why);

      ELSIF k IN ('colors', 'sizes') THEN
        FOR s IN
          SELECT variant_id FROM product_variants
          WHERE (k = 'colors' AND color_id = x) OR (k = 'sizes' AND size_id = x)
          ORDER BY variant_id
        LOOP
          child := fn_purge_variant_internal(s.variant_id, actor, why);
          outcomes := outcomes || jsonb_build_array(child);
        END LOOP;
        DELETE FROM recycle_bin WHERE kind = k AND id = x;
        EXECUTE format('DELETE FROM %I WHERE %I=$1', t.tab, t.pk) USING x;
        INSERT INTO data_lifecycle_audit(actor_id, entity_kind, entity_id, action, reason)
        VALUES (actor, k, x, 'deleted', why);

      ELSIF k = 'promotions' THEN
        FOR s IN SELECT voucher_id FROM vouchers WHERE promotion_id = x ORDER BY voucher_id LOOP
          DELETE FROM recycle_bin WHERE kind = 'vouchers' AND id = s.voucher_id;
          DELETE FROM vouchers WHERE voucher_id = s.voucher_id;
          INSERT INTO data_lifecycle_audit(actor_id, entity_kind, entity_id, action, reason)
          VALUES (actor, 'vouchers', s.voucher_id, 'deleted', why);
          outcomes := outcomes || jsonb_build_array(
            jsonb_build_object('kind', 'vouchers', 'id', s.voucher_id::text, 'action', 'deleted')
          );
        END LOOP;
        DELETE FROM promotion_products WHERE promotion_id = x;
        DELETE FROM promotion_gifts WHERE promotion_id = x;
        DELETE FROM recycle_bin WHERE kind = 'promotions' AND id = x;
        DELETE FROM promotions WHERE promotion_id = x;
        INSERT INTO data_lifecycle_audit(actor_id, entity_kind, entity_id, action, reason)
        VALUES (actor, 'promotions', x, 'deleted', why);

      ELSIF k = 'banners' THEN
        urls := ARRAY[metadata->>'image_url', metadata->>'original_image_url'];
        INSERT INTO storage_cleanup_jobs(image_url)
        SELECT DISTINCT url FROM unnest(urls) url WHERE url IS NOT NULL
        ON CONFLICT(image_url) DO UPDATE
          SET completed_at = NULL, next_attempt_at = now(), attempts = 0, last_attempt_at = NULL;
        DELETE FROM recycle_bin WHERE kind = 'banners' AND id = x;
        DELETE FROM hero_banners WHERE banner_id = x;
        INSERT INTO data_lifecycle_audit(actor_id, entity_kind, entity_id, action, reason)
        VALUES (actor, 'banners', x, 'deleted', why);

      ELSE
        -- suppliers, vouchers, flash-sales
        DELETE FROM recycle_bin WHERE kind = k AND id = x;
        EXECUTE format('DELETE FROM %I WHERE %I=$1', t.tab, t.pk) USING x;
        INSERT INTO data_lifecycle_audit(actor_id, entity_kind, entity_id, action, reason)
        VALUES (actor, k, x, 'deleted', why);
      END IF;

      PERFORM set_config('lucid.inventory_mutation_allowed', 'false', true);
      PERFORM set_config('lucid.purge_in_progress', 'false', true);
    EXCEPTION WHEN OTHERS THEN
      PERFORM set_config('lucid.inventory_mutation_allowed', 'false', true);
      PERFORM set_config('lucid.purge_in_progress', 'false', true);
      RAISE;
    END;
  END IF;

  RETURN jsonb_build_object(
    'kind', k,
    'id', x::text,
    'action', CASE op WHEN 'restore' THEN 'restored' WHEN 'archive' THEN 'archived' ELSE 'deleted' END,
    'children', outcomes
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 6. Ownership & Least-Privilege Grants (consistent with Migrations 035 & 039)
-- ------------------------------------------------------------------------------

DO $$
DECLARE owner_role NAME;
BEGIN
  SELECT pg_get_userbyid(relowner) INTO owner_role FROM pg_class WHERE oid = 'public.data_lifecycle_audit'::regclass;
  IF owner_role = 'lucid_owner' AND current_user <> owner_role THEN
    ALTER FUNCTION fn_sku_purge_blocker(bigint) OWNER TO lucid_owner;
    ALTER FUNCTION fn_recycle_purge_impact(text, bigint) OWNER TO lucid_owner;
    ALTER FUNCTION fn_purge_variant_internal(bigint, bigint, text) OWNER TO lucid_owner;
    ALTER FUNCTION fn_purge_product_internal(bigint, bigint, text) OWNER TO lucid_owner;
    ALTER FUNCTION fn_recycle_reason(text, bigint, text) OWNER TO lucid_owner;
    ALTER FUNCTION fn_recycle(text, bigint, bigint, text, text, boolean) OWNER TO lucid_owner;
    ALTER FUNCTION fn_lifecycle_sku_safe(bigint) OWNER TO lucid_owner;
    ALTER FUNCTION fn_snapshot_stock_receipt_supplier() OWNER TO lucid_owner;
    ALTER FUNCTION fn_snapshot_stock_item_catalog() OWNER TO lucid_owner;
    ALTER FUNCTION fn_snapshot_stock_movement_catalog() OWNER TO lucid_owner;
    ALTER FUNCTION fn_snapshot_promotion_usage() OWNER TO lucid_owner;
    ALTER FUNCTION fn_snapshot_return_exchange() OWNER TO lucid_owner;
    ALTER VIEW vw_best_selling_products OWNER TO lucid_owner;
  END IF;
END $$;

DO $$
DECLARE r TEXT;
BEGIN
  REVOKE ALL ON FUNCTION
    fn_sku_purge_blocker(bigint),
    fn_recycle_purge_impact(text, bigint),
    fn_purge_variant_internal(bigint, bigint, text),
    fn_purge_product_internal(bigint, bigint, text),
    fn_recycle_reason(text, bigint, text),
    fn_recycle(text, bigint, bigint, text, text, boolean),
    fn_lifecycle_sku_safe(bigint),
    fn_snapshot_stock_receipt_supplier(),
    fn_snapshot_stock_item_catalog(),
    fn_snapshot_stock_movement_catalog(),
    fn_snapshot_promotion_usage(),
    fn_snapshot_return_exchange()
  FROM PUBLIC;

  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('lucid_app', 'lucid_vercel', 'anon', 'authenticated', 'service_role', 'lucid_report_reader') LOOP
    EXECUTE format(
      'REVOKE EXECUTE ON FUNCTION
        fn_sku_purge_blocker(bigint),
        fn_recycle_purge_impact(text, bigint),
        fn_purge_variant_internal(bigint, bigint, text),
        fn_purge_product_internal(bigint, bigint, text),
        fn_recycle_reason(text, bigint, text),
        fn_recycle(text, bigint, bigint, text, text, boolean),
        fn_lifecycle_sku_safe(bigint),
        fn_snapshot_stock_receipt_supplier(),
        fn_snapshot_stock_item_catalog(),
        fn_snapshot_stock_movement_catalog(),
        fn_snapshot_promotion_usage(),
        fn_snapshot_return_exchange()
       FROM %I', r
    );
    IF r IN ('lucid_app', 'lucid_vercel') THEN
      EXECUTE format(
        'GRANT EXECUTE ON FUNCTION fn_recycle(text, bigint, bigint, text, text, boolean), fn_recycle_reason(text, bigint, text), fn_recycle_purge_impact(text, bigint) TO %I',
        r
      );
      EXECUTE format('GRANT SELECT ON vw_best_selling_products TO %I', r);
    ELSIF r = 'lucid_report_reader' THEN
      EXECUTE format('GRANT SELECT ON vw_best_selling_products TO %I', r);
    END IF;
  END LOOP;
END $$;
