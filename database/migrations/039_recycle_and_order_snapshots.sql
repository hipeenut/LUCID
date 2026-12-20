-- Intentional archives are distinct from ordinary status changes in 037.
-- A batch is identified by its first audit entry. Old status changes have no
-- reliable provenance, so do not manufacture recycle records or order snapshots.
CREATE TABLE recycle_bin (
  kind text NOT NULL,
  id bigint NOT NULL,
  label text NOT NULL,
  previous_status text NOT NULL,
  audit_id bigint UNIQUE NOT NULL REFERENCES data_lifecycle_audit(audit_id),
  batch_id bigint NOT NULL REFERENCES data_lifecycle_audit(audit_id),
  PRIMARY KEY(kind,id)
);
ALTER TABLE recycle_bin ENABLE ROW LEVEL SECURITY;
CREATE INDEX idx_recycle_batch ON recycle_bin(batch_id,audit_id);

ALTER TABLE order_items ADD COLUMN brand_name_snapshot text, ADD COLUMN image_url_snapshot text;
CREATE INDEX idx_order_image ON order_items(image_url_snapshot) WHERE image_url_snapshot IS NOT NULL;
CREATE FUNCTION fn_snapshot_order_catalog() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  SELECT b.name INTO NEW.brand_name_snapshot FROM product_variants v
    JOIN products p USING(product_id) JOIN brands b USING(brand_id) WHERE v.variant_id=NEW.variant_id;
  SELECT i.image_url INTO NEW.image_url_snapshot FROM product_images i
    JOIN product_variants v USING(product_id)
    WHERE v.variant_id=NEW.variant_id AND (i.variant_id=v.variant_id OR i.variant_id IS NULL)
    ORDER BY i.variant_id NULLS LAST,i.is_primary DESC,i.sort_order,i.image_id LIMIT 1 FOR SHARE OF i;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_snapshot_order_catalog BEFORE INSERT ON order_items
FOR EACH ROW EXECUTE FUNCTION fn_snapshot_order_catalog();

CREATE OR REPLACE FUNCTION fn_enforce_hero_banners_max_10() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(2026121429);
  IF (SELECT count(*) FROM hero_banners h WHERE NOT EXISTS(
    SELECT FROM recycle_bin WHERE kind='banners' AND id=h.banner_id))>=10 THEN
    RAISE EXCEPTION 'HERO_BANNERS_LIMIT_REACHED::Đã đủ 10 ảnh bìa.';
  END IF;
  RETURN NEW;
END $$;

-- Block reactivation or changes to archived entities via legacy edit APIs.
CREATE FUNCTION fn_guard_archive() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF TG_OP='UPDATE' THEN
    IF TG_ARGV[0]='banners' THEN
      IF OLD.is_active AND NOT NEW.is_active
        AND (to_jsonb(NEW)-ARRAY['is_active','updated_at']) IS NOT DISTINCT FROM (to_jsonb(OLD)-ARRAY['is_active','updated_at'])
        THEN RETURN NEW; END IF;
    ELSIF OLD.status<>NEW.status AND OLD.status NOT IN ('ENDED','EXPIRED') AND NEW.status IN ('INACTIVE','PAUSED')
      AND (to_jsonb(NEW)-ARRAY['status','usage_count','quantity_used','updated_at'])
          IS NOT DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','usage_count','quantity_used','updated_at'])
      THEN RETURN NEW;
    END IF;
  END IF;
  IF EXISTS(SELECT FROM recycle_bin WHERE kind=TG_ARGV[0] AND id=(to_jsonb(OLD)->>TG_ARGV[1])::bigint)
    AND (TG_OP='DELETE' OR (to_jsonb(NEW)-ARRAY['usage_count','quantity_used','updated_at'])
                            IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['usage_count','quantity_used','updated_at'])) THEN
    RAISE EXCEPTION 'BUSINESS_RULE_VIOLATION::Bản ghi đã lưu trữ. Hãy sử dụng Thùng rác & Khôi phục.';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;

-- The identifiers used in dynamic statements are exclusively from this map.
CREATE FUNCTION fn_archive_target(k text) RETURNS TABLE(tab text,pk text,title text,paused text)
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT t.tab,t.pk,t.title,t.paused FROM (VALUES
    ('brands','brands','brand_id','name','INACTIVE'),
    ('categories','categories','category_id','name','INACTIVE'),
    ('products','products','product_id','name','INACTIVE'),
    ('variants','product_variants','variant_id','sku','INACTIVE'),
    ('colors','colors','color_id','name','INACTIVE'),
    ('sizes','sizes','size_id','size_code','INACTIVE'),
    ('suppliers','suppliers','supplier_id','name','INACTIVE'),
    ('promotions','promotions','promotion_id','name','PAUSED'),
    ('vouchers','vouchers','voucher_id','code','PAUSED'),
    ('flash-sales','flash_sales','flash_sale_id','title','PAUSED'),
    ('banners','hero_banners','banner_id','title','false')
  ) t(kind,tab,pk,title,paused) WHERE t.kind=k
$$;
DO $$
DECLARE k text; t record;
BEGIN
  FOREACH k IN ARRAY ARRAY['brands','categories','products','variants','colors','sizes','suppliers','promotions','vouchers','flash-sales','banners'] LOOP
    SELECT * INTO t FROM fn_archive_target(k);
    EXECUTE format('CREATE TRIGGER trg_guard_archive BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION fn_guard_archive(%L,%L)',t.tab,k,t.pk);
  END LOOP;
END $$;

-- Topological order for capturing the original state and restoring dependencies.
CREATE FUNCTION fn_archive_scope(k text,x bigint) RETURNS TABLE(kind text,id bigint,depth int)
LANGUAGE sql STABLE SET search_path=pg_catalog,public,pg_temp AS $$
  WITH RECURSIVE tree(c,d,path) AS (
    SELECT category_id,0,ARRAY[category_id] FROM categories WHERE k='categories' AND category_id=x
    UNION ALL SELECT category_id,d+1,path||category_id FROM categories JOIN tree ON parent_id=c
      WHERE NOT category_id=ANY(path)
  )
  SELECT k,x,0
  UNION ALL SELECT 'categories',c,d FROM tree WHERE d>0
  UNION ALL SELECT 'products',p.product_id,100000 FROM fn_lifecycle_products(k,ARRAY[x]) p WHERE k IN ('brands','categories')
  UNION ALL SELECT 'variants',v.variant_id,100001 FROM fn_lifecycle_variants(k,ARRAY[x]) v WHERE k IN ('brands','categories','products','colors','sizes')
$$;

CREATE FUNCTION fn_recycle_reason(k text,x bigint,op text) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE old_status text; batch bigint;
BEGIN
  SELECT previous_status,batch_id INTO old_status,batch FROM recycle_bin WHERE kind=k AND id=x;
  IF NOT FOUND THEN RETURN 'Bản ghi không còn trong thùng rác.'; END IF;
  IF op='restore' THEN
    IF k='categories' AND EXISTS(SELECT FROM categories c JOIN categories p ON c.parent_id=p.category_id
      WHERE c.category_id=x AND p.status<>'ACTIVE') THEN RETURN 'Cần khôi phục danh mục cha trước.'; END IF;
    IF k='products' AND EXISTS(SELECT FROM products p JOIN brands b USING(brand_id) JOIN categories c USING(category_id)
      WHERE p.product_id=x AND (b.status<>'ACTIVE' OR c.status<>'ACTIVE')) THEN RETURN 'Thương hiệu hoặc danh mục đang ngừng hoạt động.'; END IF;
    IF k='variants' AND EXISTS(SELECT FROM product_variants v JOIN products p USING(product_id)
      JOIN brands b USING(brand_id) JOIN categories c USING(category_id) JOIN colors co USING(color_id) JOIN sizes s USING(size_id)
      WHERE v.variant_id=x AND 'INACTIVE' IN (p.status,b.status,c.status,co.status,s.status))
      THEN RETURN 'Sản phẩm, thương hiệu, danh mục, màu hoặc kích thước chưa hoạt động.'; END IF;
    IF k='banners' AND (SELECT count(*) FROM hero_banners h WHERE NOT EXISTS(
      SELECT FROM recycle_bin WHERE kind='banners' AND id=h.banner_id))>=10 THEN RETURN 'Đã đủ 10 ảnh bìa.'; END IF;
    IF k='vouchers' AND EXISTS(SELECT FROM vouchers v JOIN promotions p USING(promotion_id) WHERE v.voucher_id=x
      AND (old_status='EXPIRED' OR p.end_at<=now() OR p.status='ENDED' OR EXISTS(SELECT FROM recycle_bin WHERE kind='promotions' AND id=p.promotion_id)))
      THEN RETURN 'Voucher đã hết hạn hoặc chương trình đang lưu trữ.'; END IF;
    IF k='promotions' AND EXISTS(SELECT FROM promotions WHERE promotion_id=x AND (end_at<=now() OR old_status='ENDED'))
      THEN RETURN 'Khuyến mãi đã kết thúc.'; END IF;
    IF k='promotions' AND old_status='ACTIVE' AND EXISTS(
      SELECT FROM product_variants v JOIN products p USING(product_id) WHERE (v.status<>'ACTIVE' OR p.status<>'ACTIVE')
      AND (EXISTS(SELECT FROM promotion_products pp WHERE pp.promotion_id=x AND pp.variant_id=v.variant_id)
        OR EXISTS(SELECT FROM promotion_gifts g WHERE g.promotion_id=x AND v.variant_id IN (g.buy_variant_id,g.gift_variant_id))))
      THEN RETURN 'SKU khuyến mãi chưa hoạt động.'; END IF;
    IF k='flash-sales' AND EXISTS(SELECT FROM flash_sales f JOIN products p USING(product_id)
      WHERE f.flash_sale_id=x AND (f.end_at<=now() OR old_status='ENDED' OR p.status<>'ACTIVE'))
      THEN RETURN 'Flash Sale đã hết hạn hoặc sản phẩm ngừng bán.'; END IF;
  ELSIF op='purge' THEN
    IF k='variants' AND (NOT fn_lifecycle_sku_safe(x)
      OR EXISTS(SELECT FROM product_images pi JOIN image_provenance ip USING(image_id) WHERE pi.variant_id=x))
      THEN RETURN 'SKU còn tồn kho, giữ chỗ, giỏ hàng, khuyến mãi, lịch sử giao dịch hoặc nguồn gốc ảnh.'; END IF;
    IF k='products' AND (EXISTS(SELECT FROM product_variants v WHERE product_id=x AND (
       NOT fn_lifecycle_sku_safe(v.variant_id) OR NOT EXISTS(SELECT FROM recycle_bin WHERE kind='variants' AND id=v.variant_id AND batch_id=batch)))
       OR EXISTS(SELECT FROM reviews WHERE product_id=x) OR EXISTS(SELECT FROM wishlists WHERE product_id=x)
       OR EXISTS(SELECT FROM product_provenance WHERE product_id=x)
       OR EXISTS(SELECT FROM product_images pi JOIN image_provenance ip USING(image_id) WHERE pi.product_id=x)
       OR EXISTS(SELECT FROM flash_sales WHERE product_id=x))
      THEN RETURN 'Còn SKU độc lập, tồn kho, lịch sử giao dịch hoặc tham chiếu sản phẩm.'; END IF;
    IF k='brands' AND EXISTS(SELECT FROM products WHERE brand_id=x) THEN RETURN 'Thương hiệu còn sản phẩm. Kiểm tra từng sản phẩm trước.'; END IF;
    IF k='categories' AND (EXISTS(SELECT FROM products WHERE category_id=x) OR EXISTS(SELECT FROM categories WHERE parent_id=x))
      THEN RETURN 'Danh mục còn sản phẩm hoặc danh mục con.'; END IF;
    IF k='colors' AND EXISTS(SELECT FROM product_variants WHERE color_id=x) OR k='sizes' AND EXISTS(SELECT FROM product_variants WHERE size_id=x)
      THEN RETURN 'Còn SKU tham chiếu.'; END IF;
    IF k='suppliers' AND EXISTS(SELECT FROM stock_receipts WHERE supplier_id=x) THEN RETURN 'Đã có phiếu nhập kho.'; END IF;
    IF k='promotions' AND (old_status<>'DRAFT' OR EXISTS(SELECT FROM vouchers WHERE promotion_id=x)
      OR EXISTS(SELECT FROM promotion_usages WHERE promotion_id=x) OR EXISTS(SELECT FROM order_items WHERE source_promotion_id=x)
      OR EXISTS(SELECT FROM promotions WHERE promotion_id=x AND usage_count>0))
      THEN RETURN 'Chỉ xóa chương trình nháp chưa sử dụng và không còn voucher.'; END IF;
    IF k='vouchers' AND (EXISTS(SELECT FROM user_saved_vouchers WHERE voucher_id=x) OR EXISTS(SELECT FROM promotion_usages WHERE voucher_id=x)
      OR EXISTS(SELECT FROM vouchers v JOIN promotions p USING(promotion_id) WHERE v.voucher_id=x AND (p.status<>'DRAFT' OR v.usage_count>0)))
      THEN RETURN 'Voucher đã lưu, đã dùng hoặc chương trình không ở trạng thái nháp.'; END IF;
    IF k='flash-sales' AND (old_status<>'DRAFT' OR EXISTS(SELECT FROM order_items WHERE flash_sale_id=x)
      OR EXISTS(SELECT FROM flash_sales WHERE flash_sale_id=x AND quantity_used>0)) THEN RETURN 'Flash Sale đã phát hành hoặc đã dùng.'; END IF;
  END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION fn_recycle(k text,x bigint,actor bigint,why text,op text,children boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE t record; s record; metadata jsonb; prior text; entry bigint; batch bigint;
  b recycle_bin%ROWTYPE; msg text; outcomes jsonb:='[]'; child jsonb; urls text[];
BEGIN
  PERFORM pg_advisory_xact_lock(120037);
  IF k='banners' THEN PERFORM pg_advisory_xact_lock(2026121429); END IF;
  SELECT * INTO t FROM fn_archive_target(k);
  IF NOT FOUND OR op IS NULL OR op NOT IN ('archive','restore','purge') OR length(trim(coalesce(why,''))) NOT BETWEEN 1 AND 300
    OR NOT EXISTS (SELECT FROM users u JOIN user_roles ur USING(user_id) JOIN roles r USING(role_id)
      WHERE u.user_id=actor AND u.status='ACTIVE' AND
        (role_code='ADMIN' OR (role_code='WAREHOUSE_STAFF' AND k='suppliers')
         OR (role_code='PROMOTION_STAFF' AND k IN ('promotions','vouchers','flash-sales'))))
    THEN RAISE EXCEPTION 'FORBIDDEN::Không có quyền xử lý bản ghi.'; END IF;
  PERFORM set_config('lucid.actor_id',actor::text,true);
  PERFORM set_config('lucid.status_reason',why,true);
  EXECUTE format('SELECT to_jsonb(d) FROM %I d WHERE %I=$1 FOR UPDATE',t.tab,t.pk) INTO metadata USING x;
  SELECT * INTO b FROM recycle_bin WHERE kind=k AND id=x FOR UPDATE;
  IF metadata IS NULL THEN msg:='Không tìm thấy bản ghi.';
  ELSIF op='archive' THEN
    IF b.id IS NOT NULL THEN msg:='Đã có trong thùng rác.'; END IF;
  ELSE msg:=fn_recycle_reason(k,x,op);
  END IF;
  IF msg IS NOT NULL THEN RETURN jsonb_build_object('id',x::text,'kind',k,'action','blocked','reason',msg); END IF;

  IF op='archive' THEN
    -- Capture all states before changing parents. A separately archived child
    -- belongs to its original batch and cannot be revived with this parent.
    FOR s IN SELECT a.*,m.* FROM fn_archive_scope(k,x) a CROSS JOIN LATERAL fn_archive_target(a.kind) m
      WHERE NOT EXISTS(SELECT FROM recycle_bin z WHERE z.kind=a.kind AND z.id=a.id)
      ORDER BY depth,a.id
    LOOP
      EXECUTE format('SELECT to_jsonb(d) FROM %I d WHERE %I=$1 FOR UPDATE',s.tab,s.pk) INTO metadata USING s.id;
      prior:=coalesce(metadata->>'status',metadata->>'is_active');
      INSERT INTO data_lifecycle_audit(actor_id,entity_kind,entity_id,action,reason)
        VALUES(actor,s.kind,s.id,'archived',why) RETURNING audit_id INTO entry;
      batch:=coalesce(batch,entry);
      INSERT INTO recycle_bin(kind,id,label,previous_status,audit_id,batch_id)
        VALUES(s.kind,s.id,coalesce(nullif(metadata->>s.title,''),'#'||s.id),prior,entry,batch);
    END LOOP;
    IF k IN ('products','brands','categories','colors','sizes','variants') THEN
      PERFORM fn_retire_variants(ARRAY(SELECT variant_id FROM fn_lifecycle_variants(k,ARRAY[x])),actor,why);
      DELETE FROM recommended_products WHERE product_id IN (SELECT id FROM recycle_bin WHERE batch_id=batch AND kind='products');
    END IF;
    FOR s IN SELECT z.*,m.* FROM recycle_bin z CROSS JOIN LATERAL fn_archive_target(z.kind) m WHERE z.batch_id=batch ORDER BY audit_id
    LOOP
      IF s.kind='banners' THEN UPDATE hero_banners SET is_active=false WHERE banner_id=s.id;
      ELSIF s.previous_status NOT IN (s.paused,'ENDED','EXPIRED') THEN
        EXECUTE format('UPDATE %I SET status=$1 WHERE %I=$2',s.tab,s.pk) USING s.paused,s.id;
      END IF;
    END LOOP;
  ELSE
    IF op='purge' AND k IN ('variants','products') THEN
      PERFORM FROM inventory WHERE variant_id IN(SELECT variant_id FROM fn_lifecycle_variants(k,ARRAY[x])) ORDER BY variant_id FOR UPDATE;
      msg:=fn_recycle_reason(k,x,op);
      IF msg IS NOT NULL THEN RETURN jsonb_build_object('id',x::text,'kind',k,'action','blocked','reason',msg); END IF;
    END IF;
    DELETE FROM recycle_bin WHERE kind=k AND id=x;
    IF op='restore' THEN
      -- The explicit restore below writes one audit entry even for paused rows.
      PERFORM set_config('lucid.actor_id','',true);
      IF k='banners' THEN UPDATE hero_banners SET is_active=b.previous_status::boolean WHERE banner_id=x;
      ELSE EXECUTE format('UPDATE %I SET status=$1 WHERE %I=$2 AND status<>$1',t.tab,t.pk) USING b.previous_status,x; END IF;
      PERFORM set_config('lucid.actor_id',actor::text,true);
      IF children THEN
        FOR s IN SELECT z.* FROM fn_archive_scope(k,x) a JOIN recycle_bin z USING(kind,id)
          WHERE z.batch_id=b.batch_id ORDER BY a.depth,a.id
        LOOP
          BEGIN
            child:=fn_recycle(s.kind,s.id,actor,why,'restore',false);
          EXCEPTION WHEN integrity_constraint_violation OR raise_exception THEN
            child:=jsonb_build_object('kind',s.kind,'id',s.id::text,'action','blocked','reason','Không đủ điều kiện khôi phục.');
          END;
          outcomes:=outcomes||jsonb_build_array(child);
        END LOOP;
      END IF;
    ELSE
      IF k='products' THEN
        FOR s IN SELECT variant_id FROM product_variants WHERE product_id=x ORDER BY variant_id LOOP
          child:=fn_recycle('variants',s.variant_id,actor,why,'purge',false);
          IF child->>'action'<>'deleted' THEN RAISE EXCEPTION 'BUSINESS_RULE_VIOLATION::Còn SKU cần bảo toàn.'; END IF;
          outcomes:=outcomes||jsonb_build_array(child);
        END LOOP;
        urls:=ARRAY(SELECT image_url FROM product_images WHERE product_id=x);
      ELSIF k='variants' THEN
        urls:=ARRAY(SELECT image_url FROM product_images WHERE variant_id=x);
        DELETE FROM product_images WHERE variant_id=x;
        DELETE FROM inventory WHERE variant_id=x;
      ELSIF k='brands' THEN urls:=ARRAY[metadata->>'banner_image_url',metadata->>'banner_original_image_url'];
      ELSIF k='banners' THEN urls:=ARRAY[metadata->>'image_url',metadata->>'original_image_url'];
      ELSIF k='promotions' THEN
        DELETE FROM promotion_products WHERE promotion_id=x;
        DELETE FROM promotion_gifts WHERE promotion_id=x;
      END IF;
      INSERT INTO storage_cleanup_jobs(image_url) SELECT DISTINCT url FROM unnest(urls) url WHERE url IS NOT NULL
        ON CONFLICT(image_url) DO UPDATE SET completed_at=NULL,next_attempt_at=now(),attempts=0,last_attempt_at=NULL;
      EXECUTE format('DELETE FROM %I WHERE %I=$1',t.tab,t.pk) USING x;
    END IF;
    INSERT INTO data_lifecycle_audit(actor_id,entity_kind,entity_id,action,reason)
      VALUES(actor,k,x,CASE op WHEN 'restore' THEN 'restored' ELSE 'deleted' END,why);
  END IF;
  RETURN jsonb_build_object('kind',k,'id',x::text,'action',CASE op WHEN 'restore' THEN 'restored' WHEN 'archive' THEN 'archived' ELSE 'deleted' END,'children',outcomes);
END $$;

CREATE OR REPLACE FUNCTION fn_catalog_status_retirement() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp AS $$
DECLARE
  kind text := CASE TG_TABLE_NAME WHEN 'product_variants' THEN 'variants' ELSE TG_TABLE_NAME END;
  entity_key bigint := (to_jsonb(NEW)->>CASE TG_TABLE_NAME WHEN 'product_variants' THEN 'variant_id'
    WHEN 'categories' THEN 'category_id' ELSE left(TG_TABLE_NAME,-1)||'_id' END)::bigint;
  actor bigint := nullif(current_setting('lucid.actor_id',true),'')::bigint;
  reason text := coalesce(nullif(current_setting('lucid.status_reason',true),''),'Sản phẩm ngừng kinh doanh');
  variants bigint[];
BEGIN
  IF NEW.status=OLD.status OR EXISTS(SELECT FROM recycle_bin z WHERE z.kind=CASE TG_TABLE_NAME WHEN 'product_variants' THEN 'variants' ELSE TG_TABLE_NAME END AND z.id=entity_key) THEN RETURN NEW; END IF;
  IF NEW.status='INACTIVE' THEN
    SELECT ARRAY(SELECT variant_id FROM fn_lifecycle_variants(kind,ARRAY[entity_key])) INTO variants;
    IF pg_trigger_depth()=1 THEN
      PERFORM fn_retire_variants(variants,actor,reason);
    END IF;
    IF kind IN ('products','categories','brands') THEN
      DELETE FROM recommended_products WHERE product_id IN(SELECT product_id FROM fn_lifecycle_products(kind,ARRAY[entity_key]));
    END IF;
    IF kind='categories' THEN
      UPDATE categories SET status='INACTIVE' WHERE parent_id=entity_key AND status='ACTIVE';
      UPDATE products SET status='INACTIVE' WHERE category_id=entity_key AND status='ACTIVE';
    ELSIF kind='brands' THEN
      UPDATE products SET status='INACTIVE' WHERE brand_id=entity_key AND status='ACTIVE';
    ELSIF kind IN ('colors','sizes') THEN
      UPDATE product_variants SET status='INACTIVE' WHERE variant_id=ANY(variants) AND status='ACTIVE';
    END IF;
    IF actor IS NOT NULL THEN
      INSERT INTO data_lifecycle_audit(actor_id,entity_kind,entity_id,action,reason)
      VALUES(actor,kind,entity_key,'archived',reason);
    END IF;
  ELSIF actor IS NOT NULL THEN
    INSERT INTO data_lifecycle_audit(actor_id,entity_kind,entity_id,action,reason)
    VALUES(actor,kind,entity_key,'restored',reason);
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION fn_delete_lifecycle(p_kind text,p_id bigint,p_actor bigint,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE action text:='archived'; matched bigint; target_table text; target_column text;
BEGIN
  IF p_kind NOT IN ('users','reviews','recommendations') THEN
    RETURN fn_recycle(p_kind,p_id,p_actor,p_reason,'archive');
  END IF;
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

  IF p_kind='recommendations' THEN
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
    PERFORM pg_advisory_xact_lock(120037);
    SELECT to_jsonb(s) INTO v_doc FROM public.suppliers s WHERE supplier_id = p_id FOR UPDATE;
    IF v_doc IS NULL THEN
      RETURN NULL;
    END IF;
    SELECT COUNT(*)::int INTO v_count FROM public.stock_receipts WHERE supplier_id = p_id;
    v_action:='ARCHIVE';
    v_reason:='Lưu trữ nhà cung cấp và giữ nguyên phiếu nhập.';
    IF p_execute THEN
      v_doc:=fn_recycle('suppliers',p_id,p_actor_id,p_reason,'archive');
      IF v_doc->>'action'='blocked' THEN v_action:='BLOCKED'; v_reason:=v_doc->>'reason'; END IF;
    END IF;
    RETURN jsonb_build_object('action',v_action,'reason',v_reason,'receiptCount',v_count);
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
      EXECUTE format('DELETE FROM public.%I WHERE %I = $1', v_items, v_key) USING p_id;
      EXECUTE format('DELETE FROM public.%I WHERE %I = $1', v_header, v_key) USING p_id;
    INSERT INTO public.data_lifecycle_audit(actor_id, entity_kind, entity_id, action, reason)
    VALUES (p_actor_id, p_kind, p_id, CASE v_action WHEN 'DELETE' THEN 'deleted' ELSE 'archived' END, p_reason);
  END IF;
  RETURN v_impact || jsonb_build_object('action', v_action, 'reason', v_reason);
END;
$$;

-- Upgrades can be applied by an administrator to a schema already owned by lucid_owner.
DO $$
DECLARE owner_role name;
BEGIN
  SELECT pg_get_userbyid(relowner) INTO owner_role FROM pg_class WHERE oid='public.data_lifecycle_audit'::regclass;
  IF owner_role='lucid_owner' AND current_user<>owner_role THEN
    ALTER TABLE recycle_bin OWNER TO lucid_owner;
    ALTER FUNCTION fn_recycle(text,bigint,bigint,text,text,boolean) OWNER TO lucid_owner;
    ALTER FUNCTION fn_recycle_reason(text,bigint,text) OWNER TO lucid_owner;
    ALTER FUNCTION fn_guard_archive() OWNER TO lucid_owner;
    ALTER FUNCTION fn_archive_scope(text,bigint) OWNER TO lucid_owner;
    ALTER FUNCTION fn_archive_target(text) OWNER TO lucid_owner;
  END IF;
END $$;
DO $$
DECLARE r text;
BEGIN
  IF to_regclass('public.recycle_bin') IS NULL THEN RETURN; END IF;
  REVOKE ALL ON recycle_bin FROM PUBLIC;
  REVOKE EXECUTE ON FUNCTION fn_recycle(text,bigint,bigint,text,text,boolean),fn_recycle_reason(text,bigint,text),
    fn_guard_archive(),fn_snapshot_order_catalog(),fn_archive_scope(text,bigint),fn_archive_target(text) FROM PUBLIC;
  FOR r IN SELECT rolname FROM pg_roles WHERE rolname IN ('lucid_app','lucid_vercel','anon','authenticated','service_role','lucid_report_reader') LOOP
    EXECUTE format('REVOKE ALL ON recycle_bin FROM %I',r);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION fn_recycle(text,bigint,bigint,text,text,boolean),fn_recycle_reason(text,bigint,text),
      fn_guard_archive(),fn_snapshot_order_catalog(),fn_archive_scope(text,bigint),fn_archive_target(text) FROM %I',r);
    IF r IN ('lucid_app','lucid_vercel') THEN
      EXECUTE format('GRANT SELECT ON recycle_bin TO %I',r);
      EXECUTE format('DROP POLICY IF EXISTS %I ON recycle_bin',r||'_recycle_read');
      EXECUTE format('CREATE POLICY %I ON recycle_bin FOR SELECT TO %I USING(true)',r||'_recycle_read',r);
      EXECUTE format('GRANT EXECUTE ON FUNCTION fn_recycle(text,bigint,bigint,text,text,boolean),fn_recycle_reason(text,bigint,text) TO %I',r);
      EXECUTE format('REVOKE DELETE ON products,brands,categories,product_variants,colors,sizes,suppliers,promotions,vouchers,flash_sales,hero_banners FROM %I',r);
    END IF;
  END LOOP;
END $$;
