import { pool } from '../../config/db.js';
import { AppError } from '../../utils/errors.js';
import { formatPaginated } from '../../utils/pagination.js';
import { escapeLike } from '../../utils/sql.js';

function serializeTier(row) {
  return {
    code: row.code,
    name: row.name,
    minimumSpend: row.minimum_spend,
    orderValueLimit: row.order_value_limit,
    pendingOrderLimit: row.pending_order_limit,
  };
}

export async function getMembership(userId) {
  const { rows } = await pool.query(
    `WITH spending AS (SELECT public.fn_membership_spending($1) AS amount)
     SELECT t.*, spending.amount AS spending,
            next_tier.code AS next_code, next_tier.name AS next_name,
            next_tier.minimum_spend AS next_minimum,
            GREATEST(0, next_tier.minimum_spend - spending.amount) AS remaining
     FROM public.customer_memberships m
     JOIN public.membership_tiers t ON t.tier_id = m.tier_id
     LEFT JOIN public.membership_tiers next_tier ON next_tier.tier_id = t.tier_id + 1
     CROSS JOIN spending
     WHERE m.user_id = $1`,
    [userId]
  );
  const member = rows[0];
  if (!member)
    throw AppError.notFound('MEMBERSHIP_NOT_FOUND', 'Không tìm thấy thông tin hạng thành viên.');
  return {
    tier: serializeTier(member),
    spending: member.spending,
    nextTier: member.next_code
      ? {
          code: member.next_code,
          name: member.next_name,
          minimumSpend: member.next_minimum,
          remaining: member.remaining,
        }
      : null,
  };
}

export async function getMembershipHistory(userId, { page, limit, offset }) {
  const [history, count] = await Promise.all([
    pool.query(
      `SELECT h.history_id AS "historyId", previous.name AS "oldTier", current_tier.name AS "newTier",
              h.spending, h.actor_id AS "actorId", h.reason, h.created_at AS "createdAt"
       FROM public.membership_history h
       LEFT JOIN public.membership_tiers previous ON previous.tier_id = h.old_tier_id
       JOIN public.membership_tiers current_tier ON current_tier.tier_id = h.new_tier_id
       WHERE h.user_id = $1
       ORDER BY h.history_id DESC LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    ),
    pool.query('SELECT count(*) AS total FROM public.membership_history WHERE user_id = $1', [
      userId,
    ]),
  ]);
  return formatPaginated(history.rows, count.rows[0].total, page, limit);
}

export async function getCustomerMembershipHistory(userId, pagination) {
  const userCheck = await pool.query('SELECT 1 FROM public.users WHERE user_id = $1', [userId]);
  if (userCheck.rowCount === 0) {
    throw AppError.notFound('USER_NOT_FOUND', 'Không tìm thấy khách hàng.');
  }
  return getMembershipHistory(userId, pagination);
}

export async function listTiers() {
  const { rows } = await pool.query(
    `SELECT t.*, count(m.user_id)::int AS customer_count
     FROM public.membership_tiers t LEFT JOIN public.customer_memberships m USING (tier_id)
     GROUP BY t.tier_id ORDER BY t.tier_id`
  );
  return rows.map((row) => ({ ...serializeTier(row), customerCount: row.customer_count }));
}

export async function updateTier(actorId, code, { minimumSpend, orderValueLimit }) {
  await pool.query('SELECT public.fn_update_membership_policy($1, $2, $3, $4, $5)', [
    actorId,
    code,
    minimumSpend,
    null,
    orderValueLimit,
  ]);
}

export async function listCustomers({ search, tier, page, limit, offset }) {
  const conditions = `FROM public.customer_memberships m
    JOIN public.users u USING (user_id)
    JOIN public.membership_tiers t USING (tier_id)
    WHERE ($1::text IS NULL OR u.full_name ILIKE $1 ESCAPE '\\' OR u.email ILIKE $1 ESCAPE '\\')
      AND ($2::text IS NULL OR t.code = $2)`;
  const values = [search ? `%${escapeLike(search)}%` : null, tier || null];
  const [customers, count] = await Promise.all([
    pool.query(
      `SELECT u.user_id AS "userId", u.full_name AS "fullName", u.email,
              t.code AS "tierCode", t.name AS "tierName", public.fn_membership_spending(u.user_id) AS spending
       ${conditions} ORDER BY u.user_id LIMIT $3 OFFSET $4`,
      [...values, limit, offset]
    ),
    pool.query(`SELECT count(*) AS total ${conditions}`, values),
  ]);
  return formatPaginated(customers.rows, count.rows[0].total, page, limit);
}
