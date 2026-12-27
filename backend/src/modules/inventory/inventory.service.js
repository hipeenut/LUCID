import { pool, withTransaction } from '../../config/db.js';
import { AppError } from '../../utils/errors.js';
import { formatPaginated } from '../../utils/pagination.js';
import { toCostString } from '../../utils/money.js';
import {
  DOC_CODE_CONSTRAINTS,
  escapeLike,
  generateDocCode,
  insertWithDocCodeRetry,
} from '../../utils/sql.js';

function genDocCode(prefix) {
  return generateDocCode(prefix);
}

// ==================== SUPPLIERS ====================
export async function listSuppliers() {
  const res = await pool.query(
    "SELECT * FROM suppliers WHERE NOT EXISTS(SELECT FROM recycle_bin z WHERE z.kind='suppliers' AND z.id=suppliers.supplier_id) ORDER BY supplier_id DESC LIMIT 500"
  );
  return res.rows.map((r) => ({
    supplierId: r.supplier_id,
    name: r.name,
    phone: r.phone,
    email: r.email,
    address: r.address,
    status: r.status,
    createdAt: r.created_at,
  }));
}

export async function createSupplier({ name, phone = null, email = null, address = null }) {
  const res = await pool.query(
    `INSERT INTO suppliers (name, phone, email, address, status)
     VALUES ($1, $2, $3, $4, 'ACTIVE') RETURNING *`,
    [name.trim(), phone, email, address]
  );
  const r = res.rows[0];
  return {
    supplierId: r.supplier_id,
    name: r.name,
    phone: r.phone,
    email: r.email,
    address: r.address,
    status: r.status,
  };
}

export async function updateSupplier(supplierId, input) {
  const hasPhone = Object.prototype.hasOwnProperty.call(input, 'phone');
  const hasEmail = Object.prototype.hasOwnProperty.call(input, 'email');
  const hasAddress = Object.prototype.hasOwnProperty.call(input, 'address');
  const res = await pool.query(
    `UPDATE suppliers
     SET name = COALESCE($1, name),
         phone = CASE WHEN $2::boolean THEN $3 ELSE phone END,
         email = CASE WHEN $4::boolean THEN $5 ELSE email END,
         address = CASE WHEN $6::boolean THEN $7 ELSE address END,
         status = COALESCE($8, status)
     WHERE supplier_id = $9 RETURNING *`,
    [
      input.name?.trim() ?? null,
      hasPhone,
      input.phone ?? null,
      hasEmail,
      input.email ?? null,
      hasAddress,
      input.address ?? null,
      input.status ?? null,
      supplierId,
    ]
  );
  if (res.rowCount === 0)
    throw AppError.notFound('SUPPLIER_NOT_FOUND', 'Nhà cung cấp không tồn tại.');
  const r = res.rows[0];
  return {
    supplierId: r.supplier_id,
    name: r.name,
    phone: r.phone,
    email: r.email,
    address: r.address,
    status: r.status,
  };
}

export async function warehouseDeleteImpact(kind, id, actorId) {
  const result = await pool.query(
    'SELECT fn_delete_warehouse_entity($1, $2, $3, false, NULL) AS impact',
    [kind, id, actorId]
  );
  return result.rows[0].impact;
}

export async function deleteWarehouseEntity(kind, id, actorId, reason) {
  const result = await withTransaction(
    async (client) => {
      const response = await client.query(
        'SELECT fn_delete_warehouse_entity($1, $2, $3, true, $4) AS impact',
        [kind, id, actorId, reason]
      );
      return response.rows[0].impact;
    },
    { actorId, reason }
  );
  if (result?.action === 'BLOCKED')
    throw AppError.conflict('WAREHOUSE_DELETE_BLOCKED', result.reason);
  return result;
}

export async function warehouseDeleteBatch(kind, ids, actorId, { preview, reason }) {
  const uniqueIds = [...new Set(ids)].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
  return withTransaction(
    async (client) => {
      const results = [];
      for (const id of uniqueIds) {
        const response = await client.query(
          'SELECT fn_delete_warehouse_entity($1, $2, $3, $4, $5) AS impact',
          [kind, id, actorId, !preview, reason ?? null]
        );
        const impact = response.rows[0].impact;
        results.push({
          id,
          ...(impact ?? { action: 'BLOCKED', reason: 'Bản ghi không tồn tại.' }),
        });
      }
      return { results };
    },
    { actorId, reason }
  );
}

// ==================== INVENTORY SUMMARY, THRESHOLD, LOW STOCK & MOVEMENTS ====================
function formatInventoryRow(r) {
  return {
    variantId: r.variant_id,
    sku: r.sku,
    productId: r.product_id,
    productName: r.product_name,
    productSlug: r.product_slug,
    categoryName: r.category_name,
    brandName: r.brand_name,
    colorName: r.color_name,
    sizeCode: r.size_code,
    sellingPrice: r.selling_price,
    variantStatus: r.variant_status,
    quantityOnHand: r.quantity_on_hand,
    quantityReserved: r.quantity_reserved,
    quantityAvailable: r.quantity_available,
    averageCost: r.average_cost,
    inventoryValue: r.inventory_value,
    lowStockThreshold: r.low_stock_threshold,
    isLowStock: r.is_low_stock,
    updatedAt: r.updated_at,
  };
}

export async function listInventory({ search, lowStockOnly, page, limit, offset }) {
  const params = [];
  const conds = [];
  if (search && search.trim()) {
    params.push(`%${escapeLike(search.trim().toLowerCase())}%`);
    conds.push(
      `(LOWER(sku) LIKE $${params.length} ESCAPE '\\' OR LOWER(product_name) LIKE $${params.length} ESCAPE '\\')`
    );
  }
  if (lowStockOnly) {
    conds.push(`is_low_stock = TRUE`);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const cnt = await pool.query(
    `SELECT COUNT(*)::int AS total FROM vw_inventory_summary ${where}`,
    params
  );
  params.push(limit, offset);
  const res = await pool.query(
    `SELECT * FROM vw_inventory_summary ${where} ORDER BY variant_id ASC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return formatPaginated(res.rows.map(formatInventoryRow), cnt.rows[0].total, page, limit);
}

export async function listLowStock() {
  const res = await pool.query('SELECT * FROM vw_low_stock LIMIT 500');
  return res.rows.map(formatInventoryRow);
}

export async function searchVariants({ search = '', limit = 50, includeCost = false }) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
  const params = [];
  let where = '';
  if (search && search.trim()) {
    params.push(`%${escapeLike(search.trim().toLowerCase())}%`);
    where =
      "WHERE LOWER(sku) LIKE $1 ESCAPE '\\' OR LOWER(product_name) LIKE $1 ESCAPE '\\' OR LOWER(brand_name) LIKE $1 ESCAPE '\\'";
  }
  params.push(safeLimit);
  const res = await pool.query(
    `SELECT * FROM vw_inventory_summary ${where} ORDER BY variant_id ASC LIMIT $${params.length}`,
    params
  );
  return res.rows.map((r) => {
    const row = formatInventoryRow(r);
    if (!includeCost) {
      delete row.averageCost;
      delete row.inventoryValue;
    }
    return row;
  });
}

export async function updateLowStockThreshold(variantId, lowStockThreshold) {
  const res = await pool.query(
    `UPDATE inventory SET low_stock_threshold = $1 WHERE variant_id = $2 RETURNING *`,
    [lowStockThreshold, variantId]
  );
  if (res.rowCount === 0)
    throw AppError.notFound('INVENTORY_NOT_FOUND', 'Không tìm thấy tồn kho SKU.');
  const r = res.rows[0];
  return {
    variantId: r.variant_id,
    quantityOnHand: r.quantity_on_hand,
    quantityReserved: r.quantity_reserved,
    quantityAvailable: r.quantity_available,
    lowStockThreshold: r.low_stock_threshold,
  };
}

export async function listMovements({ variantId, movementType, page, limit, offset }) {
  const params = [];
  const conds = [];
  if (variantId) {
    params.push(variantId);
    conds.push(`m.variant_id = $${params.length}`);
  }
  if (movementType) {
    params.push(movementType);
    conds.push(`m.movement_type = $${params.length}`);
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const cnt = await pool.query(
    `SELECT COUNT(*)::int AS total FROM stock_movements m ${where}`,
    params
  );
  params.push(limit, offset);
  const res = await pool.query(
    `SELECT m.*,
            COALESCE(pv.sku, m.sku_snapshot, 'SKU đã xóa') AS sku,
            COALESCE(p.name, m.product_name_snapshot, 'Sản phẩm đã xóa') AS product_name,
            u.full_name AS actor_name
     FROM stock_movements m
     LEFT JOIN product_variants pv ON pv.variant_id = m.variant_id
     LEFT JOIN products p ON p.product_id = pv.product_id
     JOIN users u ON u.user_id = m.actor_id
     ${where}
     ORDER BY m.movement_id DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return formatPaginated(
    res.rows.map((r) => ({
      movementId: r.movement_id,
      variantId: r.variant_id,
      sku: r.sku,
      productName: r.product_name,
      movementType: r.movement_type,
      deltaOnHand: r.delta_on_hand,
      deltaReserved: r.delta_reserved,
      balanceOnHandAfter: r.balance_on_hand_after,
      balanceReservedAfter: r.balance_reserved_after,
      unitCost: r.unit_cost,
      sourceType: r.source_type,
      receiptId: r.receipt_id,
      issueId: r.issue_id,
      checkId: r.check_id,
      orderId: r.order_id,
      returnId: r.return_id,
      actorId: r.actor_id,
      actorName: r.actor_name,
      note: r.note,
      createdAt: r.created_at,
    })),
    cnt.rows[0].total,
    page,
    limit
  );
}

async function documentMovements(client, sourceColumn, id) {
  const { rows } = await client.query(
    `SELECT m.*, COALESCE(pv.sku, m.sku_snapshot, 'SKU đã xóa') AS sku, u.full_name AS actor_name
     FROM stock_movements m
     LEFT JOIN product_variants pv ON pv.variant_id = m.variant_id
     JOIN users u ON u.user_id = m.actor_id
     WHERE m.${sourceColumn} = $1 ORDER BY movement_id`,
    [id]
  );
  return rows.map((m) => ({
    movementId: m.movement_id,
    sku: m.sku,
    movementType: m.movement_type,
    deltaOnHand: m.delta_on_hand,
    deltaReserved: m.delta_reserved,
    balanceOnHandAfter: m.balance_on_hand_after,
    balanceReservedAfter: m.balance_reserved_after,
    unitCost: m.unit_cost,
    actorName: m.actor_name,
    note: m.note,
    createdAt: m.created_at,
  }));
}

// ==================== STOCK RECEIPTS (T09) ====================
export async function listStockReceipts({ page, limit, offset, search, status }) {
  const params = [];
  const conditions = [];
  if (search && search.trim()) {
    params.push(`%${escapeLike(search.trim().toLowerCase())}%`);
    conditions.push(`LOWER(sr.receipt_code) LIKE $${params.length} ESCAPE '\\'`);
  }
  if (status) {
    params.push(status);
    conditions.push(`sr.status = $${params.length}`);
  }
  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const cnt = await pool.query(
    `SELECT COUNT(*)::int AS total FROM stock_receipts sr ${where}`,
    params
  );
  params.push(limit, offset);
  const res = await pool.query(
    `SELECT sr.*, COALESCE(s.name, sr.supplier_name_snapshot, 'Nhà cung cấp đã xóa') AS supplier_name, u.full_name AS created_by_name,
            (SELECT COUNT(*)::int FROM stock_receipt_items sri WHERE sri.receipt_id = sr.receipt_id) AS item_count,
            (SELECT COALESCE(SUM(sri.quantity * sri.unit_cost), 0)::NUMERIC(15,2) FROM stock_receipt_items sri WHERE sri.receipt_id = sr.receipt_id) AS total_cost
     FROM stock_receipts sr
     LEFT JOIN suppliers s ON s.supplier_id = sr.supplier_id
     JOIN users u ON u.user_id = sr.created_by
     ${where}
     ORDER BY sr.receipt_id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return formatPaginated(
    res.rows.map((r) => ({
      receiptId: r.receipt_id,
      receiptCode: r.receipt_code,
      supplierId: r.supplier_id,
      supplierName: r.supplier_name,
      status: r.status,
      note: r.note,
      itemCount: r.item_count,
      totalCost: r.total_cost,
      createdByName: r.created_by_name,
      postedAt: r.posted_at,
      createdAt: r.created_at,
    })),
    cnt.rows[0].total,
    page,
    limit
  );
}

export async function getStockReceiptDetail(receiptId) {
  return withTransaction(async (client) => {
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const hRes = await client.query(
      `SELECT sr.*, COALESCE(s.name, sr.supplier_name_snapshot, 'Nhà cung cấp đã xóa') AS supplier_name,
              u.full_name AS created_by_name, confirmer.full_name AS posted_by_name
       FROM stock_receipts sr
       LEFT JOIN suppliers s ON s.supplier_id = sr.supplier_id
       JOIN users u ON u.user_id = sr.created_by
       LEFT JOIN users confirmer ON confirmer.user_id = sr.posted_by
       WHERE sr.receipt_id = $1`,
      [receiptId]
    );
    if (hRes.rowCount === 0)
      throw AppError.notFound('RECEIPT_NOT_FOUND', 'Phiếu nhập kho không tồn tại.');
    const itemsRes = await client.query(
      `SELECT sri.*,
              COALESCE(pv.sku, sri.sku_snapshot, 'SKU đã xóa') AS sku,
              COALESCE(p.name, sri.product_name_snapshot, 'Sản phẩm đã xóa') AS product_name,
              COALESCE(co.name, sri.color_name_snapshot, '—') AS color_name,
              COALESCE(sz.size_code, sri.size_code_snapshot, '—') AS size_code,
              (sri.quantity * sri.unit_cost) AS line_total,
              SUM(sri.quantity) OVER () AS total_quantity,
              SUM(sri.quantity * sri.unit_cost) OVER () AS total_cost
       FROM stock_receipt_items sri
       LEFT JOIN product_variants pv ON pv.variant_id = sri.variant_id
       LEFT JOIN products p ON p.product_id = pv.product_id
       LEFT JOIN colors co ON co.color_id = pv.color_id
       LEFT JOIN sizes sz ON sz.size_id = pv.size_id
       WHERE sri.receipt_id = $1 ORDER BY sri.receipt_item_id ASC`,
      [receiptId]
    );
    const r = hRes.rows[0];
    return {
      receiptId: r.receipt_id,
      receiptCode: r.receipt_code,
      supplierId: r.supplier_id,
      supplierName: r.supplier_name,
      status: r.status,
      note: r.note,
      createdByName: r.created_by_name,
      postedAt: r.posted_at,
      postedByName: r.posted_by_name,
      totalQuantity: itemsRes.rows[0]?.total_quantity ?? '0',
      totalCost: itemsRes.rows[0]?.total_cost ?? '0',
      movements: await documentMovements(client, 'receipt_id', receiptId),
      createdAt: r.created_at,
      items: itemsRes.rows.map((it) => ({
        receiptItemId: it.receipt_item_id,
        variantId: it.variant_id,
        sku: it.sku,
        productName: it.product_name,
        colorName: it.color_name,
        sizeCode: it.size_code,
        quantity: it.quantity,
        unitCost: it.unit_cost,
        lineTotal: it.line_total,
        averageCostBefore: it.average_cost_before,
        averageCostAfter: it.average_cost_after,
      })),
    };
  });
}

export async function createStockReceipt(actorId, { supplierId, note = null, items }) {
  const receiptId = await withTransaction(async (client) => {
    // M-07: Ensure supplier exists and is ACTIVE
    const supRes = await client.query(
      'SELECT status FROM suppliers WHERE supplier_id = $1 FOR SHARE',
      [supplierId]
    );
    if (supRes.rowCount === 0) {
      throw AppError.notFound('SUPPLIER_NOT_FOUND', 'Nhà cung cấp không tồn tại.');
    }
    if (supRes.rows[0].status !== 'ACTIVE') {
      throw AppError.conflict(
        'SUPPLIER_INACTIVE',
        'Nhà cung cấp đã ngừng hoạt động, không thể tạo phiếu nhập.'
      );
    }

    const { result: hRes } = await insertWithDocCodeRetry(client, {
      constraintName: DOC_CODE_CONSTRAINTS.STOCK_RECEIPT,
      generateCode: () => genDocCode('PN'),
      insertFn: (code) =>
        client.query(
          `INSERT INTO stock_receipts (supplier_id, created_by, receipt_code, status, note)
           VALUES ($1, $2, $3, 'DRAFT', $4) RETURNING receipt_id`,
          [supplierId, actorId, code, note]
        ),
    });
    const id = hRes.rows[0].receipt_id;
    for (const item of items) {
      await client.query(
        `INSERT INTO stock_receipt_items (receipt_id, variant_id, quantity, unit_cost)
         VALUES ($1, $2, $3, $4)`,
        [id, item.variantId, item.quantity, toCostString(item.unitCost)]
      );
    }
    return id;
  });
  return getStockReceiptDetail(receiptId);
}

export async function updateStockReceipt(receiptId, input) {
  const { supplierId, note, items } = input;
  const hasNote = Object.prototype.hasOwnProperty.call(input, 'note');
  await withTransaction(async (client) => {
    const cur = await client.query(
      'SELECT status FROM stock_receipts WHERE receipt_id = $1 FOR UPDATE',
      [receiptId]
    );
    if (cur.rowCount === 0)
      throw AppError.notFound('RECEIPT_NOT_FOUND', 'Phiếu nhập kho không tồn tại.');
    if (cur.rows[0].status !== 'DRAFT') {
      throw AppError.conflict(
        'RECEIPT_IMMUTABLE',
        'Phiếu nhập kho đã chốt hoặc đã hủy không thể chỉnh sửa.'
      );
    }
    if (supplierId !== undefined) {
      const supRes = await client.query(
        'SELECT status FROM suppliers WHERE supplier_id = $1 FOR SHARE',
        [supplierId]
      );
      if (supRes.rowCount === 0) {
        throw AppError.notFound('SUPPLIER_NOT_FOUND', 'Nhà cung cấp không tồn tại.');
      }
      if (supRes.rows[0].status !== 'ACTIVE') {
        throw AppError.conflict('SUPPLIER_INACTIVE', 'Nhà cung cấp đã ngừng hoạt động.');
      }
    }
    await client.query(
      `UPDATE stock_receipts
       SET supplier_id = COALESCE($1, supplier_id),
           note = CASE WHEN $2::boolean THEN $3 ELSE note END
       WHERE receipt_id = $4`,
      [supplierId ?? null, hasNote, note ?? null, receiptId]
    );
    if (items) {
      await client.query('DELETE FROM stock_receipt_items WHERE receipt_id = $1', [receiptId]);
      for (const item of items) {
        await client.query(
          `INSERT INTO stock_receipt_items (receipt_id, variant_id, quantity, unit_cost) VALUES ($1, $2, $3, $4)`,
          [receiptId, item.variantId, item.quantity, toCostString(item.unitCost)]
        );
      }
    }
  });
  return getStockReceiptDetail(receiptId);
}

export async function postStockReceipt(receiptId, actorId) {
  await withTransaction(
    async (client) => {
      await client.query('CALL sp_receive_stock($1, $2)', [receiptId, actorId]);
    },
    { actorId }
  );
  return getStockReceiptDetail(receiptId);
}

// ==================== STOCK ISSUES (T10 — MANUAL_OUT) ====================
export async function listStockIssues({ page, limit, offset, search, status }) {
  const params = [];
  const conditions = [];
  if (search && search.trim()) {
    params.push(`%${escapeLike(search.trim().toLowerCase())}%`);
    conditions.push(`LOWER(si.issue_code) LIKE $${params.length} ESCAPE '\\'`);
  }
  if (status) {
    params.push(status);
    conditions.push(`si.status = $${params.length}`);
  }
  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const cnt = await pool.query(
    `SELECT COUNT(*)::int AS total FROM stock_issues si ${where}`,
    params
  );
  params.push(limit, offset);
  const res = await pool.query(
    `SELECT si.*, u.full_name AS created_by_name, o.order_code,
            (SELECT COUNT(*)::int FROM stock_issue_items sii WHERE sii.issue_id = si.issue_id) AS item_count
     FROM stock_issues si
     JOIN users u ON u.user_id = si.created_by
     LEFT JOIN orders o ON o.order_id = si.order_id
     ${where}
     ORDER BY si.issue_id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return formatPaginated(
    res.rows.map((r) => ({
      issueId: r.issue_id,
      issueCode: r.issue_code,
      issueType: r.issue_type,
      orderId: r.order_id,
      orderCode: r.order_code,
      status: r.status,
      reason: r.reason,
      itemCount: r.item_count,
      createdByName: r.created_by_name,
      postedAt: r.posted_at,
      createdAt: r.created_at,
    })),
    cnt.rows[0].total,
    page,
    limit
  );
}

export async function getStockIssueDetail(issueId) {
  return withTransaction(async (client) => {
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const hRes = await client.query(
      `SELECT si.*, creator.full_name AS created_by_name, confirmer.full_name AS posted_by_name, o.order_code
       FROM stock_issues si
       JOIN users creator ON creator.user_id = si.created_by
       LEFT JOIN users confirmer ON confirmer.user_id = si.posted_by
       LEFT JOIN orders o ON o.order_id = si.order_id WHERE si.issue_id = $1`,
      [issueId]
    );
    if (hRes.rowCount === 0)
      throw AppError.notFound('ISSUE_NOT_FOUND', 'Phiếu xuất kho không tồn tại.');
    const iRes = await client.query(
      `SELECT sii.*,
              COALESCE(pv.sku, sii.sku_snapshot, 'SKU đã xóa') AS sku,
              COALESCE(p.name, sii.product_name_snapshot, 'Sản phẩm đã xóa') AS product_name,
              COALESCE(co.name, sii.color_name_snapshot, '—') AS color_name,
              COALESCE(sz.size_code, sii.size_code_snapshot, '—') AS size_code,
              (sii.quantity * sii.unit_cost) AS line_total,
              SUM(sii.quantity) OVER () AS total_quantity,
              SUM(sii.quantity * sii.unit_cost) OVER () AS total_cost
       FROM stock_issue_items sii
       LEFT JOIN product_variants pv ON pv.variant_id = sii.variant_id
       LEFT JOIN products p ON p.product_id = pv.product_id
       LEFT JOIN colors co ON co.color_id = pv.color_id
       LEFT JOIN sizes sz ON sz.size_id = pv.size_id
       WHERE sii.issue_id = $1 ORDER BY sii.issue_item_id ASC`,
      [issueId]
    );
    const r = hRes.rows[0];
    return {
      issueId: r.issue_id,
      issueCode: r.issue_code,
      issueType: r.issue_type,
      orderId: r.order_id,
      orderCode: r.order_code,
      createdByName: r.created_by_name,
      postedByName: r.posted_by_name,
      totalQuantity: iRes.rows[0]?.total_quantity ?? '0',
      totalCost: r.status === 'POSTED' ? (iRes.rows[0]?.total_cost ?? '0') : null,
      movements: await documentMovements(client, 'issue_id', issueId),
      status: r.status,
      reason: r.reason,
      postedAt: r.posted_at,
      createdAt: r.created_at,
      items: iRes.rows.map((it) => ({
        issueItemId: it.issue_item_id,
        variantId: it.variant_id,
        sku: it.sku,
        productName: it.product_name,
        orderItemId: it.order_item_id,
        quantity: it.quantity,
        unitCost: it.unit_cost,
        historicalUnitCost: r.status === 'POSTED' ? it.unit_cost : null,
        lineTotal: r.status === 'POSTED' ? it.line_total : null,
        colorName: it.color_name,
        sizeCode: it.size_code,
      })),
    };
  });
}

export async function createManualStockIssue(actorId, { reason, items }) {
  const issueId = await withTransaction(async (client) => {
    const { result: hRes } = await insertWithDocCodeRetry(client, {
      constraintName: DOC_CODE_CONSTRAINTS.STOCK_ISSUE,
      generateCode: () => genDocCode('PX'),
      insertFn: (code) =>
        client.query(
          `INSERT INTO stock_issues (order_id, created_by, issue_code, issue_type, status, reason)
           VALUES (NULL, $1, $2, 'MANUAL_OUT', 'DRAFT', $3) RETURNING issue_id`,
          [actorId, code, reason.trim()]
        ),
    });
    const id = hRes.rows[0].issue_id;
    for (const item of items) {
      await client.query(
        `INSERT INTO stock_issue_items (issue_id, variant_id, quantity, unit_cost)
         VALUES ($1, $2, $3, 0.0000)`,
        [id, item.variantId, item.quantity]
      );
    }
    return id;
  });
  return getStockIssueDetail(issueId);
}

export async function postStockIssue(issueId, actorId) {
  await withTransaction(
    async (client) => {
      await client.query('CALL sp_issue_stock($1, $2)', [issueId, actorId]);
    },
    { actorId }
  );
  return getStockIssueDetail(issueId);
}

// ==================== STOCK CHECKS (T10) ====================
export async function listStockChecks({ page, limit, offset, search, status }) {
  const params = [];
  const conditions = [];
  if (search && search.trim()) {
    params.push(`%${escapeLike(search.trim().toLowerCase())}%`);
    conditions.push(`LOWER(sc.check_code) LIKE $${params.length} ESCAPE '\\'`);
  }
  if (status) {
    params.push(status);
    conditions.push(`sc.status = $${params.length}`);
  }
  const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
  const cnt = await pool.query(
    `SELECT COUNT(*)::int AS total FROM stock_checks sc ${where}`,
    params
  );
  params.push(limit, offset);
  const res = await pool.query(
    `SELECT sc.*, u.full_name AS created_by_name, u2.full_name AS approved_by_name,
            (SELECT COUNT(*)::int FROM stock_check_items sci WHERE sci.check_id = sc.check_id) AS item_count
     FROM stock_checks sc
     JOIN users u ON u.user_id = sc.created_by
     LEFT JOIN users u2 ON u2.user_id = sc.approved_by
     ${where}
     ORDER BY sc.check_id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return formatPaginated(
    res.rows.map((r) => ({
      checkId: r.check_id,
      checkCode: r.check_code,
      status: r.status,
      reason: r.reason,
      itemCount: r.item_count,
      createdByName: r.created_by_name,
      approvedByName: r.approved_by_name,
      checkedAt: r.checked_at,
      approvedAt: r.approved_at,
    })),
    cnt.rows[0].total,
    page,
    limit
  );
}

export async function getStockCheckDetail(checkId) {
  return withTransaction(async (client) => {
    await client.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const hRes = await client.query(
      `SELECT sc.*, creator.full_name AS created_by_name, approver.full_name AS approved_by_name
       FROM stock_checks sc
       JOIN users creator ON creator.user_id = sc.created_by
       LEFT JOIN users approver ON approver.user_id = sc.approved_by
       WHERE sc.check_id = $1`,
      [checkId]
    );
    if (hRes.rowCount === 0)
      throw AppError.notFound('STOCK_CHECK_NOT_FOUND', 'Phiếu kiểm kê không tồn tại.');
    const iRes = await client.query(
      `SELECT sci.*,
              COALESCE(pv.sku, sci.sku_snapshot, 'SKU đã xóa') AS sku,
              COALESCE(p.name, sci.product_name_snapshot, 'Sản phẩm đã xóa') AS product_name,
              COALESCE(co.name, sci.color_name_snapshot, '—') AS color_name,
              COALESCE(sz.size_code, sci.size_code_snapshot, '—') AS size_code,
              SUM(GREATEST(sci.adjustment_qty, 0)) OVER () AS total_surplus,
              SUM(GREATEST(-sci.adjustment_qty, 0)) OVER () AS total_shortage
       FROM stock_check_items sci
       LEFT JOIN product_variants pv ON pv.variant_id = sci.variant_id
       LEFT JOIN products p ON p.product_id = pv.product_id
       LEFT JOIN colors co ON co.color_id = pv.color_id
       LEFT JOIN sizes sz ON sz.size_id = pv.size_id
       WHERE sci.check_id = $1 ORDER BY sci.check_item_id ASC`,
      [checkId]
    );
    const r = hRes.rows[0];
    return {
      checkId: r.check_id,
      checkCode: r.check_code,
      status: r.status,
      reason: r.reason,
      checkedAt: r.checked_at,
      createdAt: r.created_at,
      createdByName: r.created_by_name,
      approvedByName: r.approved_by_name,
      totalSku: iRes.rows.length,
      totalSurplus: iRes.rows[0]?.total_surplus ?? '0',
      totalShortage: iRes.rows[0]?.total_shortage ?? '0',
      movements: await documentMovements(client, 'check_id', checkId),
      approvedAt: r.approved_at,
      items: iRes.rows.map((it) => ({
        checkItemId: it.check_item_id,
        variantId: it.variant_id,
        sku: it.sku,
        productName: it.product_name,
        expectedQty: it.expected_qty,
        colorName: it.color_name,
        sizeCode: it.size_code,
        countedQty: it.counted_qty,
        adjustmentQty: it.adjustment_qty,
        note: it.note,
      })),
    };
  });
}

export async function createStockCheck(actorId, { reason, items }) {
  const checkId = await withTransaction(async (client) => {
    const { result: hRes } = await insertWithDocCodeRetry(client, {
      constraintName: DOC_CODE_CONSTRAINTS.STOCK_CHECK,
      generateCode: () => genDocCode('KK'),
      insertFn: (code) =>
        client.query(
          `INSERT INTO stock_checks (check_code, created_by, status, reason)
           VALUES ($1, $2, 'DRAFT', $3) RETURNING check_id`,
          [code, actorId, reason.trim()]
        ),
    });
    const id = hRes.rows[0].check_id;
    for (const item of items) {
      const invRes = await client.query(
        'SELECT quantity_on_hand FROM inventory WHERE variant_id = $1',
        [item.variantId]
      );
      if (invRes.rowCount === 0) {
        throw AppError.notFound(
          'INVENTORY_NOT_FOUND',
          `Không tìm thấy tồn kho SKU ${item.variantId}.`
        );
      }
      await client.query(
        `INSERT INTO stock_check_items (check_id, variant_id, expected_qty, counted_qty, note)
         VALUES ($1, $2, $3, $4, $5)`,
        [id, item.variantId, invRes.rows[0].quantity_on_hand, item.countedQty, item.note || null]
      );
    }
    return id;
  });
  return getStockCheckDetail(checkId);
}

export async function approveStockCheck(checkId, actorId) {
  await withTransaction(
    async (client) => {
      await client.query('CALL sp_adjust_inventory($1, $2)', [checkId, actorId]);
    },
    { actorId }
  );
  return getStockCheckDetail(checkId);
}
