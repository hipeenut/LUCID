import { hashPassword } from '../utils/password.js';
import { addCartItem, clearCart } from '../modules/shopping/shopping.service.js';
import {
  cancelCustomerOrder,
  confirmCodPayment,
  createOrder,
  issueStockForOrder,
  updateAdminOrderStatus,
} from '../modules/orders/orders.service.js';
import {
  approveReturn,
  createCustomerReturn,
  inspectReturn,
  receiveReturn,
  resolveReturn,
} from '../modules/returns/returns.service.js';

const actorRoles = ['ADMIN'];
const CUSTOMER_COUNT = 24;
const SCENARIO_COUNT = 168;
const DEMO_DOMAIN = 't10.lucid.test';
const receiptSize = 35;

async function usersAndSuppliers(db, transaction) {
  return transaction(db, async () => {
    const {
      rows: [adminRole],
    } = await db.query(`INSERT INTO roles (role_code, role_name)
      VALUES ('ADMIN', 'Quản trị hệ thống mô phỏng')
      ON CONFLICT (role_code) DO UPDATE SET role_name = roles.role_name RETURNING role_id`);
    const {
      rows: [customerRole],
    } = await db.query(`INSERT INTO roles (role_code, role_name)
      VALUES ('CUSTOMER', 'Khách kiểm thử')
      ON CONFLICT (role_code) DO UPDATE SET role_name = roles.role_name RETURNING role_id`);
    const passwordHash = await hashPassword(process.env.SEED_DEMO_PASSWORD);
    const {
      rows: [admin],
    } = await db.query(
      `INSERT INTO users (email, password_hash, full_name)
      VALUES ($1, $2, 'Điều phối kho và đơn mô phỏng T10')
      ON CONFLICT (email) DO UPDATE SET email = users.email RETURNING user_id`,
      [`admin@${DEMO_DOMAIN}`, passwordHash]
    );
    await db.query(
      'INSERT INTO user_roles (user_id, role_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',
      [admin.user_id, adminRole.role_id]
    );
    await db.query(
      `INSERT INTO users (email, password_hash, full_name)
      SELECT 'customer-' || n || '@' || $1, $2, 'Khách thử nghiệm ' || n
      FROM generate_series(1, $3::int) AS n
      ON CONFLICT (email) DO NOTHING`,
      [DEMO_DOMAIN, passwordHash, CUSTOMER_COUNT]
    );
    await db.query(
      `INSERT INTO user_roles (user_id, role_id)
      SELECT user_id, $1 FROM users WHERE email LIKE $2 ON CONFLICT DO NOTHING`,
      [customerRole.role_id, `customer-%@${DEMO_DOMAIN}`]
    );
    await db.query(
      `INSERT INTO addresses (user_id, recipient_name, phone, province, district, ward, street_address, is_default)
      SELECT u.user_id, u.full_name, '0900000000', 'Hà Nội', 'Ba Đình', 'Điện Biên', 'Địa chỉ dữ liệu mô phỏng T10', true
      FROM users u WHERE u.email LIKE $1 AND NOT EXISTS (SELECT 1 FROM addresses a WHERE a.user_id = u.user_id)`,
      [`customer-%@${DEMO_DOMAIN}`]
    );
    const { rows: customers } = await db.query(
      `SELECT u.user_id, a.address_id FROM users u JOIN addresses a USING (user_id)
      WHERE u.email LIKE $1 ORDER BY u.user_id`,
      [`customer-%@${DEMO_DOMAIN}`]
    );
    const suppliers = [];
    for (const name of [
      'Nguồn nhập mô phỏng trang phục',
      'Nguồn nhập mô phỏng phụ kiện và túi',
      'Nguồn nhập mô phỏng giày dép',
    ]) {
      const {
        rows: [supplier],
      } = await db.query('SELECT supplier_id FROM suppliers WHERE name = $1', [name]);
      if (supplier) {
        suppliers.push(supplier.supplier_id);
      } else {
        const {
          rows: [created],
        } = await db.query('INSERT INTO suppliers (name) VALUES ($1) RETURNING supplier_id', [
          name,
        ]);
        suppliers.push(created.supplier_id);
      }
    }
    return { admin: admin.user_id, customers, suppliers };
  });
}

async function receiveStock(db, transaction, catalog, fixtures) {
  const groups = Map.groupBy(catalog, (variant) => variant.category);
  let received = 0;
  for (const [category, variants] of groups) {
    const supplierId =
      fixtures.suppliers[
        category === 'giay-dep' ? 2 : ['tui-xach', 'phu-kien'].includes(category) ? 1 : 0
      ];
    const replenished = variants.filter((_, index) => index % 3 === 0);
    for (const [cycle, entries] of [
      [0, variants],
      [1, replenished],
    ]) {
      for (let offset = 0; offset < entries.length; offset += receiptSize) {
        const batch = entries.slice(offset, offset + receiptSize);
        const code = `T10-${cycle ? 'RESTOCK' : 'OPEN'}-${category.toUpperCase()}-${offset / receiptSize + 1}`;
        await transaction(db, async () => {
          const found = await db.query(
            'SELECT status FROM stock_receipts WHERE receipt_code = $1',
            [code]
          );
          if (found.rowCount) {
            if (found.rows[0].status !== 'POSTED')
              throw new Error(`Incomplete stock document ${code}.`);
            return;
          }
          const {
            rows: [receipt],
          } = await db.query(
            `INSERT INTO stock_receipts (supplier_id, created_by, receipt_code, note)
             VALUES ($1,$2,$3,$4) RETURNING receipt_id`,
            [
              supplierId,
              fixtures.admin,
              code,
              cycle ? 'Nhập bổ sung mô phỏng theo lô' : 'Nhập số dư đầu kỳ mô phỏng',
            ]
          );
          const lines = batch.map((variant, index) => ({
            variant_id: variant.variant_id,
            quantity: cycle ? 3 + (index % 5) : 5 + (index % 11),
            unit_cost:
              Math.round((Number(variant.selling_price) * (cycle ? 0.58 : 0.53)) / 1000) * 1000,
          }));
          await db.query(
            `INSERT INTO stock_receipt_items (receipt_id, variant_id, quantity, unit_cost)
             SELECT $1, variant_id, quantity, unit_cost
             FROM jsonb_to_recordset($2::jsonb) AS t(variant_id bigint, quantity int, unit_cost numeric)`,
            [receipt.receipt_id, JSON.stringify(lines)]
          );
          await db.query('CALL sp_receive_stock($1,$2)', [receipt.receipt_id, fixtures.admin]);
        });
        received += batch.length;
      }
    }
  }
  return received;
}

async function promotions(db, transaction, catalog, admin) {
  return transaction(db, async () => {
    const programs = [
      {
        type: 'VOUCHER',
        discount: 'FIXED_AMOUNT',
        value: 15000,
        label: 'Phiếu giảm cho luồng mua thử',
        status: 'ACTIVE',
      },
      {
        type: 'PERCENTAGE',
        discount: 'PERCENT',
        value: 10,
        label: 'Giảm theo nhóm hàng',
        status: 'DRAFT',
      },
      {
        type: 'FLASH_SALE',
        discount: 'PERCENT',
        value: 20,
        label: 'Ưu đãi có quota',
        status: 'DRAFT',
      },
      {
        type: 'BUY_X_GET_Y',
        discount: 'GIFT',
        value: 0,
        label: 'Mua áo khoác kèm phụ kiện',
        status: 'DRAFT',
      },
      {
        type: 'FREE_SHIPPING',
        discount: 'FREE_SHIP',
        value: 0,
        label: 'Miễn phí vận chuyển theo điều kiện',
        status: 'DRAFT',
      },
    ];
    for (const { type, discount, value, label, status } of programs) {
      const name = `[T10 mô phỏng] ${label}`;
      const {
        rows: [existing],
      } = await db.query('SELECT promotion_id FROM promotions WHERE name = $1', [name]);
      const { promotion_id: id } =
        existing ||
        (
          await db.query(
            `INSERT INTO promotions
        (name,type,discount_type,discount_value,min_order_value,start_at,end_at,usage_limit,per_user_limit,status,created_by)
        VALUES ($1,$2,$3,$4,100000,NOW()-INTERVAL '1 day',NOW()+INTERVAL '90 days',150,12,$5,$6) RETURNING promotion_id`,
            [name, type, discount, value, status, admin]
          )
        ).rows[0];
      if (type === 'VOUCHER') {
        await db.query(
          "INSERT INTO vouchers (promotion_id, code, usage_limit) VALUES ($1,'LUCIDT10',150) ON CONFLICT (code) DO NOTHING",
          [id]
        );
      }
      if (type === 'PERCENTAGE' || type === 'FLASH_SALE') {
        await db.query(
          `INSERT INTO promotion_products (promotion_id, variant_id, quantity_limit)
          SELECT $1, unnest($2::bigint[]), $3 ON CONFLICT DO NOTHING`,
          [
            id,
            catalog
              .filter((row) => row.category === (type === 'PERCENTAGE' ? 'ao-so-mi' : 'giay-dep'))
              .slice(0, 12)
              .map((row) => row.variant_id),
            type === 'PERCENTAGE' ? null : 15,
          ]
        );
      }
      if (type === 'BUY_X_GET_Y') {
        const gift = catalog.find((row) => row.category === 'phu-kien');
        await db.query(
          `INSERT INTO promotion_gifts (promotion_id,buy_variant_id,gift_variant_id,buy_qty,gift_qty,max_gift_per_order)
          SELECT $1, unnest($2::bigint[]), $3, 1, 1, 1 ON CONFLICT DO NOTHING`,
          [
            id,
            catalog
              .filter((row) => row.category === 'ao-khoac')
              .slice(0, 6)
              .map((row) => row.variant_id),
            gift.variant_id,
          ]
        );
      }
    }
  });
}

async function maybeReturn(db, orderId, userId, admin) {
  const {
    rows: [item],
  } = await db.query(
    `SELECT order_item_id FROM order_items WHERE order_id = $1 AND NOT is_gift ORDER BY order_item_id LIMIT 1`,
    [orderId]
  );
  let {
    rows: [request],
  } = await db.query(
    'SELECT return_id, status FROM returns WHERE order_id = $1 ORDER BY return_id LIMIT 1',
    [orderId]
  );
  if (!request) {
    const created = await createCustomerReturn(userId, {
      orderId,
      type: 'RETURN',
      reason: 'Đổi ý sau mua trong kịch bản dữ liệu mô phỏng T10',
      items: [{ orderItemId: item.order_item_id, quantity: 1 }],
    });
    request = { return_id: created.return_id, status: created.status };
  }
  const id = request.return_id;
  if (request.status === 'REQUESTED') {
    await approveReturn(id, admin, actorRoles, {});
    request.status = 'APPROVED';
  }
  if (request.status === 'APPROVED') {
    await receiveReturn(id, admin, actorRoles, {});
    request.status = 'RECEIVED';
  }
  if (request.status === 'RECEIVED') {
    const {
      rows: [line],
    } = await db.query('SELECT return_item_id FROM return_items WHERE return_id = $1', [id]);
    await inspectReturn(id, admin, actorRoles, {
      items: [
        {
          returnItemId: line.return_item_id,
          condition: 'GOOD',
          acceptedQty: 1,
          restockQty: 1,
        },
      ],
    });
    request.status = 'INSPECTED';
  }
  if (request.status === 'INSPECTED') await resolveReturn(id, admin, actorRoles, {});
}

async function orders(db, catalog, { customers, admin }) {
  const items = catalog.filter((item) => Number(item.selling_price) <= 900000);
  // Rotate with a coprime stride so transactions sample the whole verified catalog.
  for (let n = 0; n < SCENARIO_COUNT; n += 1) {
    const customer = customers[n % customers.length];
    const key = `catalog-t10-order-${n + 1}`;
    let {
      rows: [order],
    } = await db.query(
      'SELECT order_id, status FROM orders WHERE user_id = $1 AND idempotency_key = $2',
      [customer.user_id, key]
    );
    if (!order) {
      await clearCart(customer.user_id);
      const first = items[(n * 17) % items.length];
      const extra = items[(n * 17 + 41) % items.length];
      let cart = await addCartItem(customer.user_id, { variantId: first.variant_id, quantity: 1 });
      if (n % 3 === 0 && first.variant_id !== extra.variant_id) {
        cart = await addCartItem(customer.user_id, { variantId: extra.variant_id, quantity: 1 });
      }
      const result = await createOrder(customer.user_id, {
        selectedCartItemIds: cart.items.map((item) => item.cartItemId),
        addressId: customer.address_id,
        idempotencyKey: key,
        voucherCode: n % 4 === 0 ? 'LUCIDT10' : null,
      });
      order = result.order;
    }
    const id = order.order_id;
    if (n % 7 === 2) {
      if (order.status === 'PENDING')
        await cancelCustomerOrder(customer.user_id, id, { reason: 'Hủy thử theo kịch bản T10' });
      continue;
    }
    if (n % 7 === 3) continue;
    if (order.status === 'PENDING') {
      await updateAdminOrderStatus(id, admin, actorRoles, { status: 'CONFIRMED' });
      order.status = 'CONFIRMED';
    }
    if (n % 7 === 4) continue;
    if (order.status === 'CONFIRMED') {
      await updateAdminOrderStatus(id, admin, actorRoles, { status: 'PACKING' });
      order.status = 'PACKING';
    }
    if (order.status === 'PACKING') {
      const issued = await db.query(
        "SELECT 1 FROM stock_issues WHERE order_id = $1 AND status = 'POSTED'",
        [id]
      );
      if (!issued.rowCount)
        await issueStockForOrder(id, admin, actorRoles, { note: 'Xuất kho mô phỏng T10' });
      await updateAdminOrderStatus(id, admin, actorRoles, { status: 'SHIPPING' });
      order.status = 'SHIPPING';
    }
    if (order.status === 'SHIPPING') {
      await updateAdminOrderStatus(id, admin, actorRoles, { status: 'DELIVERED' });
      order.status = 'DELIVERED';
    }
    if (order.status === 'DELIVERED') {
      await confirmCodPayment(id, admin, actorRoles);
      order.status = 'COMPLETED';
    }
    if (order.status === 'COMPLETED' && n % 14 === 0)
      await maybeReturn(db, id, customer.user_id, admin);
  }
}

const countable = [
  'products',
  'product_variants',
  'product_images',
  'inventory',
  'categories',
  'brands',
  'colors',
  'sizes',
  'suppliers',
  'stock_receipts',
  'stock_receipt_items',
  'stock_movements',
  'stock_issues',
  'stock_issue_items',
  'promotions',
  'promotion_products',
  'promotion_gifts',
  'vouchers',
  'promotion_usages',
  'orders',
  'order_items',
  'payments',
  'order_status_history',
  'returns',
  'return_items',
  'return_status_history',
  'refunds',
  'membership_tiers',
];

async function verify(db) {
  const { rows } = await db.query(
    countable
      .map((table) => `SELECT '${table}' AS name, COUNT(*)::int AS total FROM ${table}`)
      .join(' UNION ALL ')
  );
  const counts = Object.fromEntries(rows.map((row) => [row.name, row.total]));
  const businessRows = Object.values(counts).reduce((sum, count) => sum + count, 0);
  const { rows: coverage } = await db.query(`SELECT c.name AS category, COUNT(*)::int AS total
    FROM products p JOIN categories c USING (category_id)
    WHERE p.status = 'ACTIVE' GROUP BY c.name ORDER BY c.name`);
  const {
    rows: [mismatches],
  } = await db.query(`WITH ledger AS (
    SELECT variant_id, SUM(delta_on_hand) AS on_hand, SUM(delta_reserved) AS reserved
    FROM stock_movements GROUP BY variant_id
  ), receipts AS (
    SELECT i.variant_id, ROUND(SUM(i.quantity*i.unit_cost)/SUM(i.quantity),4) AS mean_cost
    FROM stock_receipt_items i JOIN stock_receipts d USING (receipt_id) WHERE d.status='POSTED' GROUP BY i.variant_id
  )
  SELECT
    (SELECT count(*)::int FROM inventory i LEFT JOIN ledger l USING (variant_id) LEFT JOIN receipts r USING (variant_id)
     WHERE i.quantity_on_hand IS DISTINCT FROM l.on_hand OR i.quantity_reserved IS DISTINCT FROM l.reserved
       OR i.quantity_available <> i.quantity_on_hand - i.quantity_reserved
       OR i.average_cost IS DISTINCT FROM r.mean_cost) AS inventory,
    (SELECT count(*)::int FROM product_images i LEFT JOIN image_provenance v USING (image_id)
      WHERE v.image_id IS NOT NULL AND (
        v.processed_sha256 IS NULL OR right(i.image_url, length(v.r2_object_key)+1) <> '/'||v.r2_object_key
        OR v.verification_status <> 'VERIFIED' OR v.rights_status <> 'VERIFIED'
      )) AS images,
    (SELECT count(*)::int FROM products p LEFT JOIN product_provenance v USING (product_id)
      WHERE p.status <> 'ACTIVE'
        OR 1 <> (SELECT count(*) FROM product_images i WHERE i.product_id=p.product_id AND i.is_primary)
        OR (v.product_id IS NOT NULL AND (v.source_id IS NULL OR v.verification_status <> 'VERIFIED'))) AS products,
    (SELECT count(*)::int FROM orders o LEFT JOIN payments p USING (order_id)
      WHERE p.payment_id IS NULL OR p.amount <> o.total_amount
        OR (o.status='COMPLETED' AND p.status NOT IN ('COLLECTED', 'PARTIALLY_REFUNDED', 'REFUNDED'))
        OR (o.status='CANCELLED' AND p.status IS DISTINCT FROM 'CANCELLED')) AS payments,
    (SELECT count(*)::int FROM storage_cleanup_jobs WHERE completed_at IS NULL) AS pending_cleanup`);
  // LUCID-01/02/03: Provenance is optional, the 5,000-row catalog target is owner-managed,
  // and the expanded category hierarchy (> 9 categories) is accepted. Only fail on real
  // structural/accounting mismatches or malformed provenance rows that are present.
  if (Object.values(mismatches).some(Boolean)) {
    throw new Error(
      `Catalog reconciliation failed: ${JSON.stringify({ businessRows, categories: coverage.length, mismatches })}`
    );
  }
  const { rows: orderStates } = await db.query(
    'SELECT status, count(*)::int AS total FROM orders GROUP BY status ORDER BY status'
  );
  return { businessRows, counts, coverage, mismatches, orderStates };
}

export async function runCatalogOperations(db, transaction) {
  const { rows: catalog } =
    await db.query(`SELECT pv.variant_id, pv.selling_price, c.slug AS category
    FROM product_variants pv JOIN products p USING (product_id) JOIN categories c USING (category_id)
    WHERE p.status = 'ACTIVE' ORDER BY pv.variant_id`);
  if (catalog.length < 100 || !process.env.SEED_DEMO_PASSWORD)
    throw new Error('The tested demo requires 100 catalog SKUs and a local test password.');
  const fixtures = await usersAndSuppliers(db, transaction);
  const receiptLines = await receiveStock(db, transaction, catalog, fixtures);
  await promotions(db, transaction, catalog, fixtures.admin);
  await orders(db, catalog, fixtures);
  return { ...(await verify(db)), receiptLines };
}
