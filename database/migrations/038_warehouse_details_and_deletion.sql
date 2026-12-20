-- v1.2.0: preserve receipt cost snapshots and safely delete draft warehouse records.
ALTER TABLE stock_receipt_items
  ADD COLUMN average_cost_before NUMERIC(15,4) CHECK (average_cost_before >= 0),
  ADD COLUMN average_cost_after NUMERIC(15,4) CHECK (average_cost_after >= 0);

-- Historical snapshots are nullable. Existing receipts cannot be reconstructed reliably.
CREATE OR REPLACE PROCEDURE sp_receive_stock(
  p_receipt_id BIGINT,
  p_actor_id BIGINT
)
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_receipt RECORD;
  v_item RECORD;
  v_inv RECORD;
  v_new_cost NUMERIC(15, 4);
  v_new_on_hand INTEGER;
  v_item_count INTEGER := 0;
BEGIN
  PERFORM set_config('lucid.inventory_mutation_allowed', 'true', true);
  BEGIN
    SELECT * INTO v_receipt FROM stock_receipts WHERE receipt_id = p_receipt_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'RECEIPT_NOT_FOUND::Phiếu nhập kho không tồn tại.';
    END IF;
    IF v_receipt.status <> 'DRAFT' THEN
      RAISE EXCEPTION 'RECEIPT_ALREADY_POSTED::Phiếu nhập kho đã được chốt hoặc đã hủy, không thể chốt lại.';
    END IF;

    FOR v_item IN
      SELECT sri.variant_id, sri.quantity, sri.unit_cost
      FROM stock_receipt_items sri
      WHERE sri.receipt_id = p_receipt_id
      ORDER BY sri.variant_id ASC
    LOOP
      v_item_count := v_item_count + 1;
      SELECT * INTO v_inv FROM inventory WHERE variant_id = v_item.variant_id FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'INVENTORY_NOT_FOUND::Không tìm thấy bản ghi tồn kho cho biến thể %.', v_item.variant_id;
      END IF;

      v_new_cost := fn_calculate_average_cost(v_inv.quantity_on_hand, v_inv.average_cost, v_item.quantity, v_item.unit_cost);
      v_new_on_hand := v_inv.quantity_on_hand + v_item.quantity;

      UPDATE inventory
      SET quantity_on_hand = v_new_on_hand,
          average_cost = v_new_cost
      WHERE variant_id = v_item.variant_id;

      UPDATE stock_receipt_items
      SET average_cost_before = v_inv.average_cost, average_cost_after = v_new_cost
      WHERE receipt_id = p_receipt_id AND variant_id = v_item.variant_id;

      INSERT INTO stock_movements (
        variant_id, movement_type, delta_on_hand, delta_reserved,
        balance_on_hand_after, balance_reserved_after, unit_cost,
        source_type, receipt_id, actor_id, note
      ) VALUES (
        v_item.variant_id, 'RECEIPT', v_item.quantity, 0,
        v_new_on_hand, v_inv.quantity_reserved, v_item.unit_cost,
        'STOCK_RECEIPT', p_receipt_id, p_actor_id, 'Chốt phiếu nhập kho ' || v_receipt.receipt_code
      );
    END LOOP;

    IF v_item_count = 0 THEN
      RAISE EXCEPTION 'EMPTY_RECEIPT::Phiếu nhập kho phải có ít nhất một dòng sản phẩm.';
    END IF;

    UPDATE stock_receipts
    SET status = 'POSTED',
        posted_by = p_actor_id,
        posted_at = NOW()
    WHERE receipt_id = p_receipt_id;
  EXCEPTION WHEN OTHERS THEN
    PERFORM set_config('lucid.inventory_mutation_allowed', 'false', true);
    RAISE;
  END;
  PERFORM set_config('lucid.inventory_mutation_allowed', 'false', true);
END;
$$;


-- Preview and execute use identical rules. Execution serializes against posting
-- via the document header lock, and supplier changes via the supplier lock.
CREATE OR REPLACE FUNCTION fn_delete_warehouse_entity(
  p_kind TEXT, p_id BIGINT, p_actor_id BIGINT, p_execute BOOLEAN, p_reason TEXT
) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_doc JSONB;
  v_header TEXT;
  v_key TEXT;
  v_items TEXT;
  v_count INTEGER;
  v_movements INTEGER;
  v_action TEXT;
  v_reason TEXT;
  v_impact JSONB;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.users u
    JOIN public.user_roles ur ON ur.user_id = u.user_id
    JOIN public.roles r ON r.role_id = ur.role_id
    WHERE u.user_id = p_actor_id AND u.status = 'ACTIVE'
      AND r.role_code IN ('ADMIN', 'WAREHOUSE_STAFF')
  ) THEN
    RAISE EXCEPTION 'FORBIDDEN::Bạn không có quyền xóa dữ liệu kho.';
  END IF;

  IF p_kind = 'supplier' THEN
    SELECT to_jsonb(s) INTO v_doc FROM public.suppliers s WHERE supplier_id = p_id FOR UPDATE;
    IF v_doc IS NULL THEN
      RETURN NULL;
    END IF;
    SELECT COUNT(*)::int INTO v_count FROM public.stock_receipts WHERE supplier_id = p_id;
    IF v_count = 0 THEN
      v_action := 'DELETE';
      v_reason := 'Nhà cung cấp chưa có phiếu nhập.';
    ELSE
      v_action := 'ARCHIVE';
      v_reason := 'Nhà cung cấp còn phiếu nhập; giữ lịch sử và ngừng hoạt động.';
    END IF;
    v_impact := jsonb_build_object('receiptCount', v_count);
  ELSE
    CASE p_kind
      WHEN 'stock-receipt' THEN
        v_header := 'stock_receipts'; v_key := 'receipt_id'; v_items := 'stock_receipt_items';
      WHEN 'stock-issue' THEN
        v_header := 'stock_issues'; v_key := 'issue_id'; v_items := 'stock_issue_items';
      WHEN 'stock-check' THEN
        v_header := 'stock_checks'; v_key := 'check_id'; v_items := 'stock_check_items';
      ELSE
        RAISE EXCEPTION 'FORBIDDEN::Loại dữ liệu kho không hợp lệ.';
    END CASE;
    EXECUTE format('SELECT to_jsonb(d) FROM public.%I d WHERE %I = $1 FOR UPDATE', v_header, v_key) INTO v_doc USING p_id;
    IF v_doc IS NULL THEN
      RETURN NULL;
    END IF;
    EXECUTE format('SELECT COUNT(*)::int FROM public.%I WHERE %I = $1', v_items, v_key) INTO v_count USING p_id;
    EXECUTE format('SELECT COUNT(*)::int FROM public.stock_movements WHERE %I = $1', v_key) INTO v_movements USING p_id;
    IF v_doc->>'status' <> 'DRAFT' OR v_movements > 0 OR v_doc->>'posted_at' IS NOT NULL OR v_doc->>'approved_at' IS NOT NULL THEN
      v_action := 'BLOCKED';
      v_reason := 'Phiếu đã hoàn tất, đã hủy hoặc có biến động kho. Hãy tạo phiếu điều chỉnh nếu cần.';
    ELSIF v_doc->>'order_id' IS NOT NULL THEN
      v_action := 'BLOCKED';
      v_reason := 'Phiếu xuất liên kết với đơn hàng; hãy xử lý theo nghiệp vụ đơn hàng.';
    ELSE
      v_action := 'DELETE';
      v_reason := 'Phiếu nháp chưa ghi nhận biến động kho.';
    END IF;
    v_impact := jsonb_build_object('itemCount', v_count, 'movementCount', v_movements);
  END IF;

  IF p_execute AND v_action <> 'BLOCKED' THEN
    IF length(trim(coalesce(p_reason, ''))) < 3 THEN
      RAISE EXCEPTION 'BUSINESS_RULE_VIOLATION::Vui lòng nhập lý do xóa.';
    END IF;
    IF p_kind = 'supplier' THEN
      IF v_action = 'ARCHIVE' THEN
        UPDATE public.suppliers SET status = 'INACTIVE' WHERE supplier_id = p_id;
      ELSE
        DELETE FROM public.suppliers WHERE supplier_id = p_id;
      END IF;
    ELSE
      EXECUTE format('DELETE FROM public.%I WHERE %I = $1', v_items, v_key) USING p_id;
      EXECUTE format('DELETE FROM public.%I WHERE %I = $1', v_header, v_key) USING p_id;
    END IF;
    INSERT INTO public.data_lifecycle_audit(actor_id, entity_kind, entity_id, action, reason)
    VALUES (p_actor_id, p_kind, p_id, CASE v_action WHEN 'DELETE' THEN 'deleted' ELSE 'archived' END, p_reason);
  END IF;
  RETURN v_impact || jsonb_build_object('action', v_action, 'reason', v_reason);
END;
$$;

REVOKE ALL ON FUNCTION fn_delete_warehouse_entity(TEXT, BIGINT, BIGINT, BOOLEAN, TEXT) FROM PUBLIC;
DO $$
DECLARE role_name TEXT;
BEGIN
  FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('lucid_app', 'lucid_vercel') LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.fn_delete_warehouse_entity(TEXT, BIGINT, BIGINT, BOOLEAN, TEXT) TO %I', role_name);
  END LOOP;
  FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated', 'lucid_report_reader') LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.fn_delete_warehouse_entity(TEXT, BIGINT, BIGINT, BOOLEAN, TEXT) FROM %I', role_name);
  END LOOP;
END $$;

-- Support document-specific ledger reads and supplier impact checks.
CREATE INDEX IF NOT EXISTS idx_stock_movements_receipt_id ON stock_movements(receipt_id) WHERE receipt_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_stock_movements_issue_id ON stock_movements(issue_id) WHERE issue_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_stock_movements_check_id ON stock_movements(check_id) WHERE check_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_stock_receipts_supplier_id ON stock_receipts(supplier_id);
