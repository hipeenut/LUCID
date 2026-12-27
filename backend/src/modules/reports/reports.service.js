import { pool } from '../../config/db.js';
import { Decimal, toVndString } from '../../utils/money.js';
import { formatPaginated } from '../../utils/pagination.js';

function summarizeRevenueRows(rows) {
  const summary = rows.reduce(
    (acc, r) => ({
      orderCount: acc.orderCount + Number(r.order_count),
      grossMerchandiseRevenue: acc.grossMerchandiseRevenue.plus(r.gross_merchandise_revenue),
      merchandiseRefunded: acc.merchandiseRefunded.plus(r.merchandise_refunded),
      netMerchandiseRevenue: acc.netMerchandiseRevenue.plus(r.net_merchandise_revenue),
      shippingCollected: acc.shippingCollected.plus(r.shipping_collected),
      shippingRefunded: acc.shippingRefunded.plus(r.shipping_refunded),
      netShippingRevenue: acc.netShippingRevenue.plus(r.net_shipping_revenue),
    }),
    {
      orderCount: 0,
      grossMerchandiseRevenue: new Decimal(0),
      merchandiseRefunded: new Decimal(0),
      netMerchandiseRevenue: new Decimal(0),
      shippingCollected: new Decimal(0),
      shippingRefunded: new Decimal(0),
      netShippingRevenue: new Decimal(0),
    }
  );
  return {
    orderCount: summary.orderCount,
    grossMerchandiseRevenue: toVndString(summary.grossMerchandiseRevenue),
    merchandiseRefunded: toVndString(summary.merchandiseRefunded),
    netMerchandiseRevenue: toVndString(summary.netMerchandiseRevenue),
    shippingCollected: toVndString(summary.shippingCollected),
    shippingRefunded: toVndString(summary.shippingRefunded),
    netShippingRevenue: toVndString(summary.netShippingRevenue),
  };
}

export async function getRevenueReport({ granularity = 'day', from = null, to = null }) {
  // H-07: Always filter exact [from, to] dates on vw_daily_revenue before aggregating to month/year
  const conditions = [];
  const params = [];

  if (from) {
    params.push(from);
    conditions.push(`report_date >= $${params.length}::date`);
  }
  if (to) {
    params.push(to);
    conditions.push(`report_date <= $${params.length}::date`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

  if (granularity === 'year') {
    const res = await pool.query(
      `SELECT TO_CHAR(report_date, 'YYYY') AS report_year,
              SUM(order_count)::int AS order_count,
              SUM(gross_merchandise_revenue)::numeric(15,2) AS gross_merchandise_revenue,
              SUM(merchandise_refunded)::numeric(15,2) AS merchandise_refunded,
              SUM(net_merchandise_revenue)::numeric(15,2) AS net_merchandise_revenue,
              SUM(shipping_collected)::numeric(15,2) AS shipping_collected,
              SUM(shipping_refunded)::numeric(15,2) AS shipping_refunded,
              SUM(net_shipping_revenue)::numeric(15,2) AS net_shipping_revenue
       FROM vw_daily_revenue
       ${where}
       GROUP BY TO_CHAR(report_date, 'YYYY')
       ORDER BY report_year ASC`,
      params
    );
    return {
      granularity: 'year',
      timezone: 'Asia/Ho_Chi_Minh',
      summary: summarizeRevenueRows(res.rows),
      series: res.rows,
    };
  }

  if (granularity === 'month') {
    const res = await pool.query(
      `SELECT TO_CHAR(report_date, 'YYYY-MM') AS report_month,
              SUM(order_count)::int AS order_count,
              SUM(gross_merchandise_revenue)::numeric(15,2) AS gross_merchandise_revenue,
              SUM(merchandise_refunded)::numeric(15,2) AS merchandise_refunded,
              SUM(net_merchandise_revenue)::numeric(15,2) AS net_merchandise_revenue,
              SUM(shipping_collected)::numeric(15,2) AS shipping_collected,
              SUM(shipping_refunded)::numeric(15,2) AS shipping_refunded,
              SUM(net_shipping_revenue)::numeric(15,2) AS net_shipping_revenue
       FROM vw_daily_revenue
       ${where}
       GROUP BY TO_CHAR(report_date, 'YYYY-MM')
       ORDER BY report_month ASC`,
      params
    );
    return {
      granularity: 'month',
      timezone: 'Asia/Ho_Chi_Minh',
      summary: summarizeRevenueRows(res.rows),
      series: res.rows,
    };
  }

  const res = await pool.query(
    `SELECT * FROM vw_daily_revenue ${where} ORDER BY report_date ASC`,
    params
  );
  return {
    granularity: 'day',
    timezone: 'Asia/Ho_Chi_Minh',
    summary: summarizeRevenueRows(res.rows),
    series: res.rows,
  };
}

export async function getProfitReport({ from = null, to = null }) {
  let rows;
  if (!from && !to) {
    const res = await pool.query('SELECT * FROM vw_monthly_profit ORDER BY report_month ASC');
    rows = res.rows;
  } else {
    // H-07: Respect exact [from, to] date bounds (Asia/Ho_Chi_Minh) across revenue, gross COGS, and reversed COGS
    const res = await pool.query(
      `WITH daily_rev AS (
         SELECT TO_CHAR(report_date, 'YYYY-MM') AS report_month,
                SUM(net_merchandise_revenue)::numeric(15,2) AS net_merchandise_revenue
         FROM vw_daily_revenue
         WHERE ($1::date IS NULL OR report_date >= $1::date)
           AND ($2::date IS NULL OR report_date <= $2::date)
         GROUP BY TO_CHAR(report_date, 'YYYY-MM')
       ),
       cogs_sold AS (
         SELECT TO_CHAR((p.collected_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM') AS report_month,
                ROUND(COALESCE(SUM(oi.quantity::numeric * COALESCE(oi.unit_cost, 0)), 0), 0)::numeric(15,2) AS gross_cogs
         FROM orders o
         JOIN payments p ON p.order_id = o.order_id
         JOIN order_items oi ON oi.order_id = o.order_id
         WHERE o.status IN ('DELIVERED', 'COMPLETED')
           AND p.status IN ('COLLECTED', 'PARTIALLY_REFUNDED', 'REFUNDED')
           AND p.collected_at IS NOT NULL
           AND ($1::date IS NULL OR (p.collected_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $1::date)
           AND ($2::date IS NULL OR (p.collected_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $2::date)
         GROUP BY TO_CHAR((p.collected_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM')
       ),
       cogs_restocked AS (
         SELECT TO_CHAR((r.inspected_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM') AS report_month,
                ROUND(COALESCE(SUM(ri.restock_qty::numeric * COALESCE(oi.unit_cost, 0)), 0), 0)::numeric(15,2) AS reversed_cogs
         FROM returns r
         JOIN orders o ON o.order_id = r.order_id
         JOIN payments p ON p.order_id = o.order_id
         JOIN return_items ri ON ri.return_id = r.return_id
         JOIN order_items oi ON oi.order_item_id = ri.order_item_id
         WHERE r.status IN ('INSPECTED', 'RESOLVED')
           AND r.inspected_at IS NOT NULL
           AND ri.restock_qty > 0
           AND o.status IN ('DELIVERED', 'COMPLETED')
           AND p.status IN ('COLLECTED', 'PARTIALLY_REFUNDED', 'REFUNDED')
           AND p.collected_at IS NOT NULL
           AND ($1::date IS NULL OR (r.inspected_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $1::date)
           AND ($2::date IS NULL OR (r.inspected_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $2::date)
         GROUP BY TO_CHAR((r.inspected_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date, 'YYYY-MM')
       ),
       all_months AS (
         SELECT report_month FROM daily_rev
         UNION SELECT report_month FROM cogs_sold
         UNION SELECT report_month FROM cogs_restocked
       )
       SELECT m.report_month,
              COALESCE(dr.net_merchandise_revenue, 0.00)::numeric(15,2) AS net_merchandise_revenue,
              COALESCE(cs.gross_cogs, 0.00)::numeric(15,2) AS gross_cogs,
              COALESCE(cr.reversed_cogs, 0.00)::numeric(15,2) AS reversed_cogs,
              (COALESCE(cs.gross_cogs, 0.00) - COALESCE(cr.reversed_cogs, 0.00))::numeric(15,2) AS net_cogs,
              (COALESCE(dr.net_merchandise_revenue, 0.00) - (COALESCE(cs.gross_cogs, 0.00) - COALESCE(cr.reversed_cogs, 0.00)))::numeric(15,2) AS gross_profit
       FROM all_months m
       LEFT JOIN daily_rev dr ON dr.report_month = m.report_month
       LEFT JOIN cogs_sold cs ON cs.report_month = m.report_month
       LEFT JOIN cogs_restocked cr ON cr.report_month = m.report_month
       ORDER BY m.report_month ASC`,
      [from, to]
    );
    rows = res.rows;
  }

  const totals = rows.reduce(
    (acc, r) => ({
      netMerchandiseRevenue: acc.netMerchandiseRevenue.plus(r.net_merchandise_revenue),
      grossCogs: acc.grossCogs.plus(r.gross_cogs),
      reversedCogs: acc.reversedCogs.plus(r.reversed_cogs),
      netCogs: acc.netCogs.plus(r.net_cogs),
      grossProfit: acc.grossProfit.plus(r.gross_profit),
    }),
    {
      netMerchandiseRevenue: new Decimal(0),
      grossCogs: new Decimal(0),
      reversedCogs: new Decimal(0),
      netCogs: new Decimal(0),
      grossProfit: new Decimal(0),
    }
  );

  return {
    timezone: 'Asia/Ho_Chi_Minh',
    summary: {
      netMerchandiseRevenue: toVndString(totals.netMerchandiseRevenue),
      grossCogs: toVndString(totals.grossCogs),
      reversedCogs: toVndString(totals.reversedCogs),
      netCogs: toVndString(totals.netCogs),
      grossProfit: toVndString(totals.grossProfit),
    },
    series: rows,
  };
}

export async function getBestSellersReport({ limit = 20, from = null, to = null }) {
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 20));
  if (!from && !to) {
    const res = await pool.query('SELECT * FROM vw_best_selling_products LIMIT $1', [safeLimit]);
    return { data: res.rows };
  }

  // H-07: Date-bounded best sellers (Asia/Ho_Chi_Minh on payment collected_at)
  const res = await pool.query(
    `WITH returned_by_oi AS (
       SELECT ri.order_item_id,
              COALESCE(SUM(ri.accepted_qty), 0)::int AS returned_qty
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
            COALESCE(SUM(CASE WHEN NOT oi.is_gift THEN GREATEST(0, oi.quantity - COALESCE(rb.returned_qty, 0)) ELSE 0 END), 0)::int AS net_sold_qty,
            COALESCE(SUM(CASE WHEN oi.is_gift THEN oi.quantity ELSE 0 END), 0)::int AS gift_qty,
            ROUND(COALESCE(SUM(CASE WHEN NOT oi.is_gift THEN
              CASE WHEN COALESCE(rb.returned_qty, 0) >= oi.quantity THEN 0
                   ELSE oi.line_total * (oi.quantity - COALESCE(rb.returned_qty, 0))::numeric / oi.quantity::numeric END
            ELSE 0 END), 0), 2)::numeric(15,2) AS net_sales_amount
     FROM order_items oi
     JOIN orders o ON o.order_id = oi.order_id
     JOIN payments pay ON pay.order_id = o.order_id
     LEFT JOIN product_variants pv ON pv.variant_id = oi.variant_id
     LEFT JOIN products p ON p.product_id = pv.product_id
     LEFT JOIN returned_by_oi rb ON rb.order_item_id = oi.order_item_id
     WHERE o.status IN ('DELIVERED', 'COMPLETED')
       AND pay.status IN ('COLLECTED', 'PARTIALLY_REFUNDED', 'REFUNDED')
       AND pay.collected_at IS NOT NULL
       AND ($1::date IS NULL OR (pay.collected_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $1::date)
       AND ($2::date IS NULL OR (pay.collected_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $2::date)
     GROUP BY pv.product_id, COALESCE(p.name, oi.product_name_snapshot), p.slug, oi.variant_id, COALESCE(pv.sku, oi.sku_snapshot)
     ORDER BY net_sold_qty DESC, net_sales_amount DESC
     LIMIT $3`,
    [from, to, safeLimit]
  );
  return { data: res.rows };
}

export async function getInventoryReport() {
  const [summaryRes, lowStockRes, topValueRes] = await Promise.all([
    pool.query(
      `SELECT COUNT(*)::int AS total_skus,
              COALESCE(SUM(quantity_on_hand), 0)::int AS total_on_hand,
              COALESCE(SUM(quantity_reserved), 0)::int AS total_reserved,
              COALESCE(SUM(quantity_available), 0)::int AS total_available,
              COALESCE(SUM(inventory_value), 0.00)::numeric(15,2) AS total_inventory_value,
              COUNT(*) FILTER (WHERE is_low_stock AND variant_status = 'ACTIVE' AND product_status = 'ACTIVE')::int AS low_stock_count
       FROM vw_inventory_summary`
    ),
    pool.query('SELECT * FROM vw_low_stock LIMIT 50'),
    pool.query(
      'SELECT * FROM vw_inventory_summary ORDER BY inventory_value DESC, variant_id ASC LIMIT 30'
    ),
  ]);

  return {
    summary: summaryRes.rows[0],
    lowStock: lowStockRes.rows,
    topValuation: topValueRes.rows,
  };
}

export async function getCustomersReport({
  page,
  limit,
  offset,
  from = null,
  to = null,
  tier = null,
}) {
  if (!from && !to) {
    const whereTier = tier ? 'WHERE tier_code = $1' : '';
    const countParams = tier ? [tier] : [];
    const dataParams = tier ? [tier, limit, offset] : [limit, offset];
    const limitOffsetSql = tier ? 'LIMIT $2 OFFSET $3' : 'LIMIT $1 OFFSET $2';
    const [countRes, dataRes] = await Promise.all([
      pool.query(
        `SELECT COUNT(*)::int AS total FROM vw_customer_statistics ${whereTier}`,
        countParams
      ),
      pool.query(
        `SELECT * FROM vw_customer_statistics ${whereTier} ORDER BY net_spend DESC, user_id ASC ${limitOffsetSql}`,
        dataParams
      ),
    ]);
    return formatPaginated(dataRes.rows, countRes.rows[0].total, page, limit);
  }

  // H-07 & v1.1.0: Date-bounded customer spend & order statistics (Asia/Ho_Chi_Minh), aligned with COD membership formula
  const cteSql = `
    WITH eligible_payments AS (
      SELECT o.user_id,
             o.order_id,
             o.created_at,
             p.payment_id,
             GREATEST(0, (o.subtotal - o.discount_amount) - o.exchange_credit_amount) AS merchandise,
             p.collected_at
      FROM orders o
      JOIN payments p ON p.order_id = o.order_id
      WHERE o.status = 'COMPLETED'
        AND p.method = 'COD'
        AND p.status IN ('COLLECTED', 'PARTIALLY_REFUNDED', 'REFUNDED')
        AND p.collected_at IS NOT NULL
    ),
    cust_orders AS (
      SELECT ep.user_id,
             COUNT(ep.order_id)::int AS completed_order_count,
             COALESCE(SUM(ep.merchandise), 0)::numeric(15,2) AS gross_spend,
             MAX(ep.created_at) AS last_order_at
      FROM eligible_payments ep
      WHERE ($1::date IS NULL OR (ep.collected_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $1::date)
        AND ($2::date IS NULL OR (ep.collected_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $2::date)
      GROUP BY ep.user_id
    ),
    cust_refunds AS (
      SELECT ep.user_id,
             COALESCE(SUM(rf.merchandise_amount), 0)::numeric(15,2) AS refunded_amount
      FROM refunds rf
      JOIN eligible_payments ep ON ep.payment_id = rf.payment_id
      WHERE rf.status = 'COMPLETED'
        AND ($1::date IS NULL OR (rf.refunded_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $1::date)
        AND ($2::date IS NULL OR (rf.refunded_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $2::date)
      GROUP BY ep.user_id
    ),
    cust_pending AS (
      SELECT user_id, COUNT(*)::int AS pending_order_count
      FROM orders
      WHERE status = 'PENDING'
      GROUP BY user_id
    ),
    filtered AS (
      SELECT u.user_id, u.full_name, u.email, u.status,
             COALESCE(co.completed_order_count, 0)::int AS completed_order_count,
             ROUND(GREATEST(0, COALESCE(co.gross_spend, 0.00) - COALESCE(cr.refunded_amount, 0.00)), 2)::numeric(15,2) AS net_spend,
             co.last_order_at,
             COALESCE(mt.code, member_tier.code) AS tier_code,
             COALESCE(mt.name, member_tier.name) AS tier_name,
             COALESCE(cp.pending_order_count, 0)::int AS pending_order_count
      FROM users u
      JOIN user_roles ur ON ur.user_id = u.user_id
      JOIN roles r ON r.role_id = ur.role_id AND r.role_code = 'CUSTOMER'
      CROSS JOIN (SELECT code, name FROM membership_tiers WHERE code = 'MEMBER') member_tier
      LEFT JOIN customer_memberships cm ON cm.user_id = u.user_id
      LEFT JOIN membership_tiers mt ON mt.tier_id = cm.tier_id
      LEFT JOIN cust_orders co ON co.user_id = u.user_id
      LEFT JOIN cust_refunds cr ON cr.user_id = u.user_id
      LEFT JOIN cust_pending cp ON cp.user_id = u.user_id
      WHERE (co.completed_order_count IS NOT NULL OR cr.refunded_amount IS NOT NULL)
        AND ($3::text IS NULL OR COALESCE(mt.code, member_tier.code) = $3)
    )
  `;

  const [countRes, dataRes] = await Promise.all([
    pool.query(`${cteSql} SELECT COUNT(*)::int AS total FROM filtered`, [from, to, tier]),
    pool.query(
      `${cteSql} SELECT * FROM filtered ORDER BY net_spend DESC, user_id ASC LIMIT $4 OFFSET $5`,
      [from, to, tier, limit, offset]
    ),
  ]);
  return formatPaginated(dataRes.rows, countRes.rows[0].total, page, limit);
}

export async function getMembershipReport() {
  const [tiersRes, topRes] = await Promise.all([
    pool.query('SELECT * FROM vw_membership_tier_summary ORDER BY tier_id ASC'),
    pool.query(
      `SELECT user_id, full_name, email, tier_code, tier_name, completed_order_count, net_spend, pending_order_count, last_order_at
       FROM vw_customer_statistics
       ORDER BY net_spend DESC, user_id ASC
       LIMIT 20`
    ),
  ]);
  const totals = tiersRes.rows.reduce(
    (acc, r) => ({
      totalCustomers: acc.totalCustomers + Number(r.customer_count || 0),
      totalCompletedOrders: acc.totalCompletedOrders + Number(r.completed_order_count || 0),
      totalNetSpend: acc.totalNetSpend.plus(r.total_net_spend || 0),
      totalPendingOrders: acc.totalPendingOrders + Number(r.total_pending_orders || 0),
    }),
    {
      totalCustomers: 0,
      totalCompletedOrders: 0,
      totalNetSpend: new Decimal(0),
      totalPendingOrders: 0,
    }
  );
  return {
    summary: {
      totalCustomers: totals.totalCustomers,
      totalCompletedOrders: totals.totalCompletedOrders,
      totalNetSpend: totals.totalNetSpend.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2),
      totalPendingOrders: totals.totalPendingOrders,
    },
    tiers: tiersRes.rows,
    topCustomers: topRes.rows,
  };
}

export async function getPendingOrdersReport() {
  const res = await pool.query(
    'SELECT * FROM vw_pending_orders_summary ORDER BY pending_order_count DESC, oldest_pending_at ASC, user_id ASC LIMIT 500'
  );
  const totals = res.rows.reduce(
    (acc, r) => ({
      customersWithPending: acc.customersWithPending + 1,
      customersAtLimit: acc.customersAtLimit + (r.is_at_limit ? 1 : 0),
      totalPendingOrders: acc.totalPendingOrders + Number(r.pending_order_count || 0),
      totalPendingAmount: acc.totalPendingAmount.plus(r.total_pending_amount || 0),
    }),
    {
      customersWithPending: 0,
      customersAtLimit: 0,
      totalPendingOrders: 0,
      totalPendingAmount: new Decimal(0),
    }
  );
  return {
    summary: {
      customersWithPending: totals.customersWithPending,
      customersAtLimit: totals.customersAtLimit,
      totalPendingOrders: totals.totalPendingOrders,
      totalPendingAmount: totals.totalPendingAmount
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toFixed(2),
    },
    data: res.rows,
  };
}

export async function getPromotionsReport({ from = null, to = null } = {}) {
  if (!from && !to) {
    const res = await pool.query('SELECT * FROM vw_promotion_performance LIMIT 500');
    return { data: res.rows };
  }

  // H-07: Date-bounded promotion usage & revenue (Asia/Ho_Chi_Minh)
  const res = await pool.query(
    `SELECT pr.promotion_id, pr.name, pr.type, pr.status, pr.start_at, pr.end_at,
            pr.usage_limit, pr.usage_count,
            COUNT(pu.usage_id) FILTER (WHERE pu.status = 'APPLIED')::int AS active_usage_count,
            COUNT(DISTINCT pu.order_id) FILTER (
              WHERE pu.status = 'APPLIED'
                AND o.status IN ('DELIVERED', 'COMPLETED')
                AND pay.status IN ('COLLECTED', 'PARTIALLY_REFUNDED', 'REFUNDED')
                AND pay.collected_at IS NOT NULL
            )::int AS completed_order_count,
            COALESCE(SUM(pu.discount_amount) FILTER (WHERE pu.status = 'APPLIED'), 0.00)::numeric(15,2) AS total_discount_amount,
            COALESCE(SUM(GREATEST(0, (o.subtotal - o.discount_amount) - o.exchange_credit_amount))
              FILTER (
                WHERE pu.status = 'APPLIED'
                  AND o.status IN ('DELIVERED', 'COMPLETED')
                  AND pay.status IN ('COLLECTED', 'PARTIALLY_REFUNDED', 'REFUNDED')
                  AND pay.collected_at IS NOT NULL
              ), 0.00)::numeric(15,2) AS related_merchandise_revenue
     FROM promotions pr
     LEFT JOIN promotion_usages pu
       ON pu.promotion_id = pr.promotion_id
      AND ($1::date IS NULL OR (pu.used_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $1::date)
      AND ($2::date IS NULL OR (pu.used_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $2::date)
     LEFT JOIN orders o ON o.order_id = pu.order_id
     LEFT JOIN payments pay ON pay.order_id = o.order_id
     WHERE ($2::date IS NULL OR (pr.start_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $2::date)
       AND ($1::date IS NULL OR (pr.end_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $1::date)
     GROUP BY pr.promotion_id
     ORDER BY pr.promotion_id DESC
     LIMIT 500`,
    [from, to]
  );
  return { data: res.rows };
}

export async function getOrderStatusReport({ from = null, to = null }) {
  const conditions = [];
  const params = [];

  if (from) {
    params.push(from);
    conditions.push(
      `(created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date >= $${params.length}::date`
    );
  }
  if (to) {
    params.push(to);
    conditions.push(
      `(created_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date <= $${params.length}::date`
    );
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const res = await pool.query(
    `SELECT status,
            COUNT(*)::int AS order_count,
            COALESCE(SUM(total_amount), 0.00)::numeric(15,2) AS total_amount
     FROM orders
     ${where}
     GROUP BY status
     ORDER BY order_count DESC, status ASC`,
    params
  );
  return { data: res.rows };
}

export async function getDashboardOverview(roles = []) {
  const isAdmin = roles.includes('ADMIN');
  const isWarehouse = isAdmin || roles.includes('WAREHOUSE_STAFF');
  const isOrder = isAdmin || roles.includes('ORDER_STAFF');
  const isPromo = isAdmin || roles.includes('PROMOTION_STAFF');

  const payload = { roles };

  // P1 Optimization: run all independent role-authorized dashboard queries concurrently
  const [rev, prof, mem, statusCounts, pendingReport, pendingReturns, inv, promos] =
    await Promise.all([
      isAdmin ? getRevenueReport({ granularity: 'month' }) : null,
      isAdmin ? getProfitReport({}) : null,
      isAdmin ? getMembershipReport() : null,
      isOrder ? getOrderStatusReport({}) : null,
      isOrder ? getPendingOrdersReport() : null,
      isOrder || isWarehouse
        ? pool.query(
            `SELECT COUNT(*) FILTER (WHERE status = 'REQUESTED')::int AS requested,
                  COUNT(*) FILTER (WHERE status = 'APPROVED')::int AS approved,
                  COUNT(*) FILTER (WHERE status = 'RECEIVED')::int AS received,
                  COUNT(*) FILTER (WHERE status = 'INSPECTED')::int AS inspected
           FROM returns`
          )
        : null,
      isWarehouse ? getInventoryReport() : null,
      isPromo ? getPromotionsReport() : null,
    ]);

  if (isAdmin) {
    payload.revenue = rev;
    payload.profit = prof;
    payload.membership = { summary: mem.summary, tiers: mem.tiers };
  }

  // M-08: Align with ACCESS_MATRIX — orderStatus & pendingQueue are ADMIN/ORDER_STAFF only; pendingReturns is shared with WAREHOUSE_STAFF
  if (isOrder) {
    payload.orderStatus = statusCounts.data;
    payload.pendingQueue = {
      summary: pendingReport.summary,
      topCustomers: pendingReport.data.slice(0, 10),
    };
  }

  if (isOrder || isWarehouse) {
    payload.pendingReturns = pendingReturns.rows[0];
  }

  if (isWarehouse) {
    payload.inventory = { summary: inv.summary, lowStock: inv.lowStock.slice(0, 10) };
  }

  if (isPromo) {
    payload.promotions = promos.data.slice(0, 10);
  }

  return payload;
}
