-- v1.2.0 | Preserve transactional history while retiring catalog data.
CREATE TABLE data_lifecycle_audit (
  audit_id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id BIGINT NOT NULL REFERENCES users(user_id) ON DELETE RESTRICT,
  entity_kind TEXT NOT NULL,
  entity_id BIGINT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('deleted','archived','restored','staff_review')),
  reason TEXT NOT NULL CHECK (length(trim(reason)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE data_lifecycle_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON data_lifecycle_audit FROM PUBLIC;
CREATE INDEX idx_lifecycle_audit_entity ON data_lifecycle_audit(entity_kind,entity_id,audit_id DESC);
ALTER TABLE colors ADD COLUMN status varchar(20) NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','INACTIVE'));
ALTER TABLE sizes ADD COLUMN status varchar(20) NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE','INACTIVE'));

-- Order items must retain the flash sale identity even after a cancellation.
ALTER TABLE order_items DROP CONSTRAINT order_items_flash_sale_id_fkey,
  ADD CONSTRAINT order_items_flash_sale_id_fkey FOREIGN KEY(flash_sale_id)
  REFERENCES flash_sales(flash_sale_id) ON DELETE RESTRICT;

CREATE FUNCTION fn_lifecycle_products(p_kind text, p_ids bigint[]) RETURNS TABLE(product_id bigint)
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  WITH RECURSIVE cat(id) AS (
    SELECT category_id FROM categories WHERE p_kind = 'categories' AND category_id = ANY(p_ids)
    UNION
    SELECT c.category_id FROM categories c JOIN cat ON c.parent_id = cat.id
  )
  SELECT p.product_id FROM products p WHERE
    (p_kind = 'products' AND p.product_id = ANY(p_ids))
    OR (p_kind = 'brands' AND p.brand_id = ANY(p_ids))
    OR (p_kind = 'categories' AND p.category_id IN (SELECT id FROM cat))
    OR (p_kind IN ('variants','colors','sizes') AND EXISTS (
      SELECT FROM product_variants v WHERE v.product_id = p.product_id AND
        ((p_kind = 'variants' AND v.variant_id = ANY(p_ids))
        OR (p_kind = 'colors' AND v.color_id = ANY(p_ids))
        OR (p_kind = 'sizes' AND v.size_id = ANY(p_ids)))))
$$;

CREATE FUNCTION fn_lifecycle_variants(p_kind text, p_ids bigint[]) RETURNS TABLE(variant_id bigint)
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT v.variant_id FROM product_variants v
  WHERE (p_kind IN ('products','brands','categories') AND v.product_id IN (SELECT product_id FROM fn_lifecycle_products(p_kind,p_ids)))
     OR (p_kind = 'variants' AND v.variant_id = ANY(p_ids))
     OR (p_kind = 'colors' AND v.color_id = ANY(p_ids))
     OR (p_kind = 'sizes' AND v.size_id = ANY(p_ids))
$$;

CREATE FUNCTION fn_lifecycle_preview(p_kind text, p_ids bigint[]) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  WITH v AS (SELECT variant_id FROM fn_lifecycle_variants(p_kind,p_ids)),
  p AS (SELECT product_id FROM fn_lifecycle_products(p_kind,p_ids)),
  affected AS (
    SELECT o.order_id, o.status, o.replacement_for_order_id,
      EXISTS(SELECT FROM stock_issues s WHERE s.order_id=o.order_id AND s.status='POSTED') AS issued,
      EXISTS(SELECT FROM payments pay WHERE pay.order_id=o.order_id AND pay.status <> 'PENDING') AS financial
    FROM orders o WHERE EXISTS(SELECT FROM order_items oi JOIN v USING(variant_id) WHERE oi.order_id=o.order_id)
  )
  SELECT jsonb_build_object(
    'products',(SELECT count(*) FROM p),
    'variants',(SELECT count(*) FROM v),
    'onHand',(SELECT coalesce(sum(quantity_on_hand),0) FROM inventory JOIN v USING(variant_id)),
    'reserved',(SELECT coalesce(sum(quantity_reserved),0) FROM inventory JOIN v USING(variant_id)),
    'autoCancelOrders',(SELECT count(*) FROM affected WHERE status IN ('PENDING','CONFIRMED') AND replacement_for_order_id IS NULL AND NOT issued AND NOT financial),
    'staffOrders',(SELECT count(*) FROM affected WHERE status IN ('PENDING','CONFIRMED','PACKING') AND
      (status='PACKING' OR replacement_for_order_id IS NOT NULL OR issued OR financial)),
    'cartItems',(SELECT count(*) FROM cart_items JOIN v USING(variant_id)),
    'promotions',(SELECT count(*) FROM promotions pr WHERE EXISTS(SELECT FROM promotion_products pp JOIN v USING(variant_id) WHERE pp.promotion_id=pr.promotion_id)
      OR EXISTS(SELECT FROM promotion_gifts pg WHERE pg.promotion_id=pr.promotion_id AND (pg.buy_variant_id IN (SELECT variant_id FROM v) OR pg.gift_variant_id IN (SELECT variant_id FROM v))))
      + (SELECT count(*) FROM flash_sales JOIN p USING(product_id))
  )
$$;

-- Serialize catalog status changes against checkout before either obtains row locks.
CREATE FUNCTION fn_lock_catalog_mutation() RETURNS trigger LANGUAGE plpgsql
SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(120037);
  RETURN NULL;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['products','product_variants','brands','categories','colors','sizes'] LOOP
    EXECUTE format('CREATE TRIGGER trg_catalog_lifecycle_lock BEFORE INSERT OR UPDATE OR DELETE ON %I FOR EACH STATEMENT EXECUTE FUNCTION fn_lock_catalog_mutation()',t);
  END LOOP;
END $$;

-- A status change is also a retirement. Cancel ordinary, unissued and unpaid
-- orders through the existing procedure; flag other unsettled orders for staff.
CREATE FUNCTION fn_retire_variants(p_variants bigint[], p_actor bigint, p_reason text) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE o record; order_ids bigint[];
BEGIN
  SELECT ARRAY(SELECT order_id FROM orders
    WHERE status IN ('PENDING','CONFIRMED','PACKING')
      AND EXISTS(SELECT FROM order_items WHERE order_id=orders.order_id AND variant_id=ANY(p_variants))
    ORDER BY order_id FOR UPDATE) INTO order_ids;

  -- Acquire each cancellation resource class across all affected orders in
  -- canonical order before executing the individual cancellation procedures.
  PERFORM FROM inventory i WHERE i.variant_id IN (
    SELECT oi.variant_id FROM order_items oi WHERE oi.order_id=ANY(order_ids))
    ORDER BY i.variant_id FOR UPDATE;
  PERFORM FROM flash_sales fs WHERE fs.flash_sale_id IN (
    SELECT oi.flash_sale_id FROM order_items oi WHERE oi.order_id=ANY(order_ids))
    ORDER BY fs.flash_sale_id FOR UPDATE;
  PERFORM FROM promotions pr WHERE pr.promotion_id IN (
    SELECT pu.promotion_id FROM promotion_usages pu WHERE pu.order_id=ANY(order_ids) AND pu.status='APPLIED')
    ORDER BY pr.promotion_id FOR UPDATE;
  PERFORM FROM promotion_products pp WHERE (pp.promotion_id,pp.variant_id) IN (
    SELECT oi.source_promotion_id,oi.variant_id FROM order_items oi WHERE oi.order_id=ANY(order_ids))
    ORDER BY pp.promotion_id,pp.variant_id FOR UPDATE;
  PERFORM FROM vouchers v WHERE v.voucher_id IN (
    SELECT pu.voucher_id FROM promotion_usages pu WHERE pu.order_id=ANY(order_ids) AND pu.status='APPLIED')
    ORDER BY v.voucher_id FOR UPDATE;
  FOR o IN SELECT orders.* FROM orders WHERE order_id=ANY(order_ids) ORDER BY order_id
  LOOP
    IF p_actor IS NULL THEN
      RAISE EXCEPTION 'FORBIDDEN::An actor is required to retire a product with open orders.';
    END IF;
    IF o.status IN ('PENDING','CONFIRMED') AND o.replacement_for_order_id IS NULL
      AND NOT EXISTS(SELECT FROM stock_issues WHERE order_id=o.order_id AND status='POSTED')
      AND NOT EXISTS(SELECT FROM payments WHERE order_id=o.order_id AND status<>'PENDING') THEN
      CALL sp_cancel_order(o.order_id,p_actor,p_reason,false);
    ELSE
      INSERT INTO data_lifecycle_audit(actor_id,entity_kind,entity_id,action,reason)
      SELECT p_actor,'orders',o.order_id,'staff_review',p_reason
      WHERE NOT EXISTS(SELECT FROM data_lifecycle_audit
        WHERE entity_kind='orders' AND entity_id=o.order_id AND action='staff_review' AND created_at=now());
    END IF;
  END LOOP;

  -- Keep historical promotion links and quotas intact. Pause affected programs,
  -- since removing their only targets could turn a restricted promo into a global one.
  UPDATE promotions SET status='PAUSED' WHERE status='ACTIVE' AND (
    EXISTS(SELECT FROM promotion_products pp WHERE pp.promotion_id=promotions.promotion_id AND pp.variant_id=ANY(p_variants))
    OR EXISTS(SELECT FROM promotion_gifts pg WHERE pg.promotion_id=promotions.promotion_id AND (pg.buy_variant_id=ANY(p_variants) OR pg.gift_variant_id=ANY(p_variants))));
  UPDATE flash_sales SET status='PAUSED' WHERE status='ACTIVE' AND product_id IN (
    SELECT product_id FROM product_variants WHERE variant_id=ANY(p_variants));
END $$;

CREATE FUNCTION fn_catalog_status_retirement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  kind text := CASE TG_TABLE_NAME WHEN 'product_variants' THEN 'variants' ELSE TG_TABLE_NAME END;
  id bigint := (to_jsonb(NEW)->>CASE TG_TABLE_NAME WHEN 'product_variants' THEN 'variant_id'
    WHEN 'categories' THEN 'category_id' ELSE left(TG_TABLE_NAME,-1)||'_id' END)::bigint;
  actor bigint := nullif(current_setting('lucid.actor_id',true),'')::bigint;
  reason text := coalesce(nullif(current_setting('lucid.status_reason',true),''),'Sản phẩm ngừng kinh doanh');
  variants bigint[];
BEGIN
  IF NEW.status=OLD.status THEN RETURN NEW; END IF;
  IF NEW.status='INACTIVE' THEN
    SELECT ARRAY(SELECT variant_id FROM fn_lifecycle_variants(kind,ARRAY[id])) INTO variants;
    IF pg_trigger_depth()=1 THEN
      PERFORM fn_retire_variants(variants,actor,reason);
    END IF;
    IF kind IN ('products','categories','brands') THEN
      DELETE FROM recommended_products WHERE product_id IN(SELECT product_id FROM fn_lifecycle_products(kind,ARRAY[id]));
    END IF;
    IF kind='categories' THEN
      UPDATE categories SET status='INACTIVE' WHERE parent_id=id AND status='ACTIVE';
      UPDATE products SET status='INACTIVE' WHERE category_id=id AND status='ACTIVE';
    ELSIF kind='brands' THEN
      UPDATE products SET status='INACTIVE' WHERE brand_id=id AND status='ACTIVE';
    ELSIF kind IN ('colors','sizes') THEN
      UPDATE product_variants SET status='INACTIVE' WHERE variant_id=ANY(variants) AND status='ACTIVE';
    END IF;
    IF actor IS NOT NULL THEN
      INSERT INTO data_lifecycle_audit(actor_id,entity_kind,entity_id,action,reason)
      VALUES(actor,kind,id,'archived',reason);
    END IF;
  ELSIF actor IS NOT NULL THEN
    INSERT INTO data_lifecycle_audit(actor_id,entity_kind,entity_id,action,reason)
    VALUES(actor,kind,id,'restored',reason);
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION fn_active_catalog_references() RETURNS trigger LANGUAGE plpgsql
SET search_path=public,pg_temp AS $$
BEGIN
  IF NEW.status <> 'ACTIVE' THEN RETURN NEW; END IF;
  IF TG_TABLE_NAME='product_variants' THEN
    IF (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status OR OLD.product_id IS DISTINCT FROM NEW.product_id
      OR OLD.color_id IS DISTINCT FROM NEW.color_id OR OLD.size_id IS DISTINCT FROM NEW.size_id)
      AND (NOT EXISTS(SELECT FROM colors WHERE color_id=NEW.color_id AND status='ACTIVE')
        OR NOT EXISTS(SELECT FROM sizes WHERE size_id=NEW.size_id AND status='ACTIVE')
        OR NOT EXISTS(SELECT FROM products p JOIN brands b USING(brand_id) JOIN categories c USING(category_id)
          WHERE p.product_id=NEW.product_id AND p.status='ACTIVE' AND b.status='ACTIVE' AND c.status='ACTIVE')) THEN
      RAISE EXCEPTION 'PRODUCT_INACTIVE::Sản phẩm, thương hiệu, danh mục, màu sắc hoặc kích thước đã ngừng hoạt động.';
    END IF;
  ELSIF TG_TABLE_NAME='products' THEN
    IF (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status OR OLD.brand_id IS DISTINCT FROM NEW.brand_id
      OR OLD.category_id IS DISTINCT FROM NEW.category_id)
      AND (NOT EXISTS(SELECT FROM brands WHERE brand_id=NEW.brand_id AND status='ACTIVE')
        OR NOT EXISTS(SELECT FROM categories WHERE category_id=NEW.category_id AND status='ACTIVE')) THEN
      RAISE EXCEPTION 'PRODUCT_INACTIVE::Thương hiệu hoặc danh mục đã ngừng hoạt động.';
    END IF;
  ELSIF TG_TABLE_NAME='categories' THEN
    IF NEW.parent_id IS NOT NULL AND (TG_OP='INSERT' OR OLD.status IS DISTINCT FROM NEW.status OR OLD.parent_id IS DISTINCT FROM NEW.parent_id)
      AND NOT EXISTS(SELECT FROM categories WHERE category_id=NEW.parent_id AND status='ACTIVE') THEN
      RAISE EXCEPTION 'PRODUCT_INACTIVE::Danh mục cha đã ngừng hoạt động.';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['products','product_variants','categories'] LOOP
    EXECUTE format('CREATE TRIGGER trg_active_catalog_references BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION fn_active_catalog_references()',t);
  END LOOP;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['products','product_variants','brands','categories','colors','sizes'] LOOP
    EXECUTE format('CREATE TRIGGER trg_catalog_status_retirement AFTER UPDATE OF status ON %I FOR EACH ROW EXECUTE FUNCTION fn_catalog_status_retirement()',t);
  END LOOP;
END $$;

-- Reference-only configurations are removed only if no cart, inventory, order,
-- stock document, or related history needs the SKU. The FK constraints provide
-- a final check against references not visible in this eligibility query.
CREATE FUNCTION fn_lifecycle_sku_safe(p_id bigint) RETURNS boolean LANGUAGE sql STABLE
SET search_path=public,pg_temp AS $$
  SELECT NOT (
    EXISTS(SELECT FROM inventory WHERE variant_id=p_id AND (quantity_on_hand>0 OR quantity_reserved>0))
    OR EXISTS(SELECT FROM order_items WHERE variant_id=p_id)
    OR EXISTS(SELECT FROM cart_items WHERE variant_id=p_id)
    OR EXISTS(SELECT FROM stock_movements WHERE variant_id=p_id)
    OR EXISTS(SELECT FROM stock_receipt_items WHERE variant_id=p_id)
    OR EXISTS(SELECT FROM stock_issue_items WHERE variant_id=p_id)
    OR EXISTS(SELECT FROM stock_check_items WHERE variant_id=p_id)
    OR EXISTS(SELECT FROM return_items WHERE exchange_variant_id=p_id)
    OR EXISTS(SELECT FROM promotion_products WHERE variant_id=p_id)
    OR EXISTS(SELECT FROM promotion_gifts WHERE buy_variant_id=p_id OR gift_variant_id=p_id)
  )
$$;

CREATE FUNCTION fn_delete_lifecycle(p_kind text,p_id bigint,p_actor bigint,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE action text := 'archived'; r record; child record; promo_status text;
  target_table text; target_column text; matched bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(120037);
  IF p_kind='users' THEN PERFORM pg_advisory_xact_lock(hashtext('lucid_admin_roles')); END IF;
  IF length(trim(coalesce(p_reason,'')))=0 OR NOT EXISTS (
    SELECT FROM users u JOIN user_roles ur USING(user_id) JOIN roles ro USING(role_id)
    WHERE u.user_id=p_actor AND u.status='ACTIVE'
      AND (ro.role_code='ADMIN' OR (ro.role_code='PROMOTION_STAFF' AND p_kind IN ('promotions','vouchers','flash-sales','recommendations')))
  ) THEN RAISE EXCEPTION 'FORBIDDEN::Không có quyền xóa dữ liệu.'; END IF;
  PERFORM set_config('lucid.actor_id',p_actor::text,true);
  PERFORM set_config('lucid.status_reason',p_reason,true);
  SELECT t.tab,t.col INTO target_table,target_column FROM (VALUES
    ('variants','product_variants','variant_id'),('products','products','product_id'),
    ('categories','categories','category_id'),('brands','brands','brand_id'),
    ('colors','colors','color_id'),('sizes','sizes','size_id'),
    ('promotions','promotions','promotion_id'),('vouchers','vouchers','voucher_id'),
    ('flash-sales','flash_sales','flash_sale_id'),('recommendations','recommended_products','product_id'),
    ('users','users','user_id'),('reviews','reviews','review_id')) AS t(kind,tab,col)
    WHERE t.kind=p_kind;
  IF target_table IS NULL THEN RAISE EXCEPTION 'FORBIDDEN::Loại dữ liệu không hợp lệ'; END IF;
  EXECUTE format('SELECT %I FROM %I WHERE %I=$1 FOR UPDATE',target_column,target_table,target_column)
    INTO matched USING p_id;
  IF matched IS NULL THEN RETURN jsonb_build_object('id',p_id::text,'action','blocked','reason','Không tìm thấy bản ghi'); END IF;

  IF p_kind='variants' THEN
    PERFORM FROM product_variants WHERE variant_id=p_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('id',p_id::text,'action','blocked','reason','Không tìm thấy SKU'); END IF;
    IF fn_lifecycle_sku_safe(p_id) THEN
      PERFORM FROM inventory WHERE variant_id=p_id FOR UPDATE;
    END IF;
    IF fn_lifecycle_sku_safe(p_id) THEN
      INSERT INTO storage_cleanup_jobs(image_url) SELECT DISTINCT image_url FROM product_images WHERE variant_id=p_id
      ON CONFLICT(image_url) DO UPDATE SET completed_at=NULL,next_attempt_at=now(),attempts=0;
      DELETE FROM product_images WHERE variant_id=p_id;
      DELETE FROM inventory WHERE variant_id=p_id;
      DELETE FROM product_variants WHERE variant_id=p_id;
      action:='deleted';
    ELSE
      UPDATE product_variants SET status='INACTIVE' WHERE variant_id=p_id;
    END IF;
  ELSIF p_kind='products' THEN
    PERFORM FROM products WHERE product_id=p_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('id',p_id::text,'action','blocked','reason','Không tìm thấy sản phẩm'); END IF;
    IF EXISTS(SELECT FROM wishlists WHERE product_id=p_id)
      OR EXISTS(SELECT FROM reviews WHERE product_id=p_id)
      OR EXISTS(SELECT FROM product_provenance WHERE product_id=p_id)
      OR EXISTS(SELECT FROM flash_sales WHERE product_id=p_id AND (status<>'DRAFT' OR quantity_used>0))
      OR EXISTS(SELECT FROM product_variants WHERE product_id=p_id AND NOT fn_lifecycle_sku_safe(variant_id))
    THEN
      UPDATE products SET status='INACTIVE' WHERE product_id=p_id;
    ELSE
      FOR r IN SELECT variant_id FROM product_variants WHERE product_id=p_id ORDER BY variant_id LOOP
        PERFORM fn_delete_lifecycle('variants',r.variant_id,p_actor,p_reason);
      END LOOP;
      INSERT INTO storage_cleanup_jobs(image_url) SELECT DISTINCT image_url FROM product_images WHERE product_id=p_id
      ON CONFLICT(image_url) DO UPDATE SET completed_at=NULL,next_attempt_at=now(),attempts=0;
      DELETE FROM products WHERE product_id=p_id;
      action:='deleted';
    END IF;
  ELSIF p_kind='brands' THEN
    PERFORM FROM brands WHERE brand_id=p_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('id',p_id::text,'action','blocked','reason','Không tìm thấy thương hiệu'); END IF;
    FOR r IN SELECT product_id FROM products WHERE brand_id=p_id ORDER BY product_id LOOP
      PERFORM fn_delete_lifecycle('products',r.product_id,p_actor,p_reason);
    END LOOP;
    IF EXISTS(SELECT FROM products WHERE brand_id=p_id) THEN
      UPDATE brands SET status='INACTIVE' WHERE brand_id=p_id;
    ELSE
      INSERT INTO storage_cleanup_jobs(image_url)
        SELECT DISTINCT url FROM brands CROSS JOIN LATERAL unnest(ARRAY[banner_image_url,banner_original_image_url]) AS u(url)
        WHERE brand_id=p_id AND url IS NOT NULL
      ON CONFLICT(image_url) DO UPDATE SET completed_at=NULL,next_attempt_at=now(),attempts=0;
      DELETE FROM brands WHERE brand_id=p_id;
      action:='deleted';
    END IF;
  ELSIF p_kind='categories' THEN
    PERFORM FROM categories WHERE category_id=p_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('id',p_id::text,'action','blocked','reason','Không tìm thấy danh mục'); END IF;
    FOR child IN SELECT category_id FROM categories WHERE parent_id=p_id ORDER BY category_id LOOP
      PERFORM fn_delete_lifecycle('categories',child.category_id,p_actor,p_reason);
    END LOOP;
    FOR r IN SELECT product_id FROM products WHERE category_id=p_id ORDER BY product_id LOOP
      PERFORM fn_delete_lifecycle('products',r.product_id,p_actor,p_reason);
    END LOOP;
    IF EXISTS(SELECT FROM products WHERE category_id=p_id) OR EXISTS(SELECT FROM categories WHERE parent_id=p_id) THEN
      UPDATE categories SET status='INACTIVE' WHERE category_id=p_id;
    ELSE
      DELETE FROM categories WHERE category_id=p_id;
      action:='deleted';
    END IF;
  ELSIF p_kind IN ('colors','sizes') THEN
    IF p_kind='colors' THEN
      IF EXISTS(SELECT FROM product_variants WHERE color_id=p_id) THEN UPDATE colors SET status='INACTIVE' WHERE color_id=p_id;
      ELSE DELETE FROM colors WHERE color_id=p_id; action:='deleted'; END IF;
    ELSE
      IF EXISTS(SELECT FROM product_variants WHERE size_id=p_id) THEN UPDATE sizes SET status='INACTIVE' WHERE size_id=p_id;
      ELSE DELETE FROM sizes WHERE size_id=p_id; action:='deleted'; END IF;
    END IF;
  ELSIF p_kind='promotions' THEN
    SELECT status INTO promo_status FROM promotions WHERE promotion_id=p_id FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('id',p_id::text,'action','blocked','reason','Không tìm thấy khuyến mãi'); END IF;
    IF promo_status='DRAFT' AND NOT EXISTS(SELECT FROM promotion_usages WHERE promotion_id=p_id)
      AND NOT EXISTS(SELECT FROM order_items WHERE source_promotion_id=p_id)
      AND NOT EXISTS(SELECT FROM vouchers WHERE promotion_id=p_id AND usage_count>0)
    THEN
      DELETE FROM promotion_products WHERE promotion_id=p_id;
      DELETE FROM promotion_gifts WHERE promotion_id=p_id;
      DELETE FROM vouchers WHERE promotion_id=p_id;
      DELETE FROM promotions WHERE promotion_id=p_id;
      action:='deleted';
    ELSE UPDATE promotions SET status='PAUSED' WHERE promotion_id=p_id; END IF;
  ELSIF p_kind='vouchers' THEN
    PERFORM FROM vouchers WHERE voucher_id=p_id FOR UPDATE;
    IF NOT EXISTS(SELECT FROM promotion_usages WHERE voucher_id=p_id)
      AND EXISTS(SELECT FROM vouchers JOIN promotions USING(promotion_id) WHERE voucher_id=p_id AND promotions.status='DRAFT' AND vouchers.usage_count=0)
    THEN DELETE FROM vouchers WHERE voucher_id=p_id; action:='deleted';
    ELSE UPDATE vouchers SET status='PAUSED' WHERE voucher_id=p_id; END IF;
  ELSIF p_kind='flash-sales' THEN
    PERFORM FROM flash_sales WHERE flash_sale_id=p_id FOR UPDATE;
    IF EXISTS(SELECT FROM flash_sales WHERE flash_sale_id=p_id AND status='DRAFT' AND quantity_used=0)
      AND NOT EXISTS(SELECT FROM order_items WHERE flash_sale_id=p_id)
    THEN DELETE FROM flash_sales WHERE flash_sale_id=p_id; action:='deleted';
    ELSE UPDATE flash_sales SET status='PAUSED' WHERE flash_sale_id=p_id; END IF;
  ELSIF p_kind='recommendations' THEN
    DELETE FROM recommended_products WHERE product_id=p_id; action:='deleted';
  ELSIF p_kind='reviews' THEN
    UPDATE reviews SET status='HIDDEN',hidden_reason=p_reason,moderated_by=p_actor WHERE review_id=p_id;
  ELSIF p_kind='users' THEN
    IF p_id=p_actor THEN RETURN jsonb_build_object('id',p_id::text,'action','blocked','reason','Không thể tự khóa tài khoản'); END IF;
    IF EXISTS (SELECT FROM users u JOIN user_roles ur USING(user_id) JOIN roles ro USING(role_id)
       WHERE u.user_id=p_id AND u.status='ACTIVE' AND ro.role_code='ADMIN')
       AND (SELECT count(DISTINCT u.user_id) FROM users u JOIN user_roles ur USING(user_id) JOIN roles ro USING(role_id)
         WHERE u.status='ACTIVE' AND ro.role_code='ADMIN') <= 1 THEN
      RETURN jsonb_build_object('id',p_id::text,'action','blocked','reason','Không thể khóa quản trị viên cuối cùng');
    END IF;
    UPDATE users SET status='LOCKED',token_version=token_version+1 WHERE user_id=p_id AND status='ACTIVE';
  ELSE RAISE EXCEPTION 'FORBIDDEN::Loại dữ liệu không hợp lệ'; END IF;
  INSERT INTO data_lifecycle_audit(actor_id,entity_kind,entity_id,action,reason)
  VALUES(p_actor,p_kind,p_id,action,p_reason);
  RETURN jsonb_build_object('id',p_id::text,'action',action,
    'reason',CASE WHEN action='archived' THEN 'Giữ dữ liệu còn tham chiếu hoặc lịch sử nghiệp vụ' ELSE NULL END);
END $$;

-- Private helpers are callable only inside the audited entry point or trigger.
REVOKE ALL ON FUNCTION fn_delete_lifecycle(text,bigint,bigint,text),fn_retire_variants(bigint[],bigint,text),
  fn_catalog_status_retirement(),fn_lifecycle_preview(text,bigint[]),fn_lifecycle_products(text,bigint[]),
  fn_lifecycle_variants(text,bigint[]),fn_lifecycle_sku_safe(bigint) FROM PUBLIC;
DO $$
DECLARE r text;
BEGIN
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('lucid_app','lucid_vercel') LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION fn_delete_lifecycle(text,bigint,bigint,text), fn_lifecycle_preview(text,bigint[]),fn_lifecycle_products(text,bigint[]),fn_lifecycle_variants(text,bigint[]) TO %I',r);
    EXECUTE format('REVOKE ALL ON data_lifecycle_audit FROM %I',r);
    EXECUTE format('GRANT SELECT ON data_lifecycle_audit TO %I',r);
    EXECUTE format('CREATE POLICY %I ON data_lifecycle_audit FOR SELECT TO %I USING(true)',r||'_lifecycle_audit_read',r);
  END LOOP;
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role','lucid_report_reader') LOOP
    EXECUTE format('REVOKE ALL ON data_lifecycle_audit FROM %I',r);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION fn_delete_lifecycle(text,bigint,bigint,text),fn_lifecycle_preview(text,bigint[]),fn_lifecycle_products(text,bigint[]),fn_lifecycle_variants(text,bigint[]),fn_retire_variants(bigint[],bigint,text),fn_lifecycle_sku_safe(bigint) FROM %I',r);
  END LOOP;
END $$;
