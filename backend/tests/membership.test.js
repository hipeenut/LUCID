import crypto from 'node:crypto';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { closePool } from '../src/config/db.js';
import { getMigrationDbConfig, runMigrations } from '../src/db/migrate.js';
import { runSeed } from '../src/db/seed.js';
import { testOwnerClient } from './support/testDb.js';

const app = createApp();
const path = '/api/v1';
const code = () => crypto.randomUUID();
const bearer = (token) => ({ Authorization: `Bearer ${token}` });
let db;
let admin;

async function register() {
  const result = await request(app)
    .post(path + '/auth/register')
    .send({
      email: `member-${code()}@lucid.test`,
      fullName: 'Khách kiểm thử thành viên',
      password: process.env.SEED_DEMO_PASSWORD,
    });
  expect(result.status, JSON.stringify(result.body)).toBe(201);
  return result.body;
}

async function membership(customer) {
  const response = await request(app)
    .get(path + '/membership/me')
    .set(bearer(customer.accessToken));
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body;
}

async function order(
  customer,
  subtotal,
  { status = 'COMPLETED', paid = true, discount = 0, credit = 0, parent = null } = {}
) {
  const result = await db.query(
    `INSERT INTO orders (order_code, user_id, replacement_for_order_id, recipient_name, recipient_phone,
       shipping_address_snapshot, subtotal, direct_discount_amount, exchange_credit_amount, shipping_fee,
       total_amount, status, delivered_at)
     VALUES ($1, $2, $3, 'Fixture', '0900000000', 'Fixture address', $4, $5, $6, 30000,
             $4::numeric - $5::numeric - $6::numeric + 30000, $7, now()) RETURNING order_id`,
    [code(), customer.userId, parent, subtotal, discount, credit, status]
  );
  const orderId = result.rows[0].order_id;
  const payment = await db.query(
    `INSERT INTO payments (order_id, amount, status, collected_at)
     SELECT order_id, total_amount, $2::varchar, CASE WHEN $2::varchar = 'COLLECTED' THEN now() END
     FROM orders WHERE order_id = $1 RETURNING payment_id`,
    [orderId, paid ? 'COLLECTED' : 'PENDING']
  );
  return { orderId, paymentId: payment.rows[0].payment_id };
}

async function history(customer) {
  const res = await request(app)
    .get(path + '/membership/me/history')
    .set(bearer(customer.accessToken));
  expect(res.status).toBe(200);
  return res.body.data;
}

const policy = { minimumSpend: '8000000', cartSkuLimit: 41, orderValueLimit: '41000000' };
const defaultPolicy = { minimumSpend: '10000000', cartSkuLimit: 40, orderValueLimit: '40000000' };
const silver = path + '/admin/membership/tiers/SILVER';

describe('T04 membership and net COD', () => {
  beforeAll(async () => {
    await runMigrations({ target: 'test' });
    await runSeed({ target: 'test' });
    db = testOwnerClient();
    await db.connect();
    const res = await request(app)
      .post(path + '/auth/login')
      .send({
        email: 'admin@lucid.local',
        password: process.env.SEED_DEMO_PASSWORD,
      });
    expect(res.status).toBe(200);
    admin = res.body;
  });

  afterAll(async () => {
    if (db) await db.end();
    await closePool();
  });

  it('initializes a new customer at zero and reports their progress and first history entry', async () => {
    const customer = await register();
    const state = await membership(customer);
    expect(state).toMatchObject({
      tier: { code: 'MEMBER', orderValueLimit: '30000000.00', pendingOrderLimit: 5 },
      spending: '0.00',
      nextTier: { code: 'SILVER', remaining: '10000000.00' },
    });
    const entries = await history(customer);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ oldTier: null, spending: '0.00', reason: 'CUSTOMER_ROLE' });
  });

  it('reaches all three exact tier thresholds and ignores cancelled, pending and unpaid orders', async () => {
    const customer = await register();
    await order(customer, 80000000, { status: 'CANCELLED', paid: false });
    await order(customer, 25000000, { status: 'PENDING' });
    await order(customer, 80000000, { status: 'COMPLETED', paid: false });
    const delivered = await order(customer, 10100000, {
      status: 'DELIVERED',
      paid: false,
      discount: 100000,
    });
    expect((await membership(customer)).spending).toBe('0.00');

    const confirmed = await request(app)
      .post(`${path}/admin/orders/${delivered.orderId}/confirm-cod`)
      .set(bearer(admin.accessToken));
    expect(confirmed.status, JSON.stringify(confirmed.body)).toBe(200);
    expect(await membership(customer)).toMatchObject({
      tier: { code: 'SILVER' },
      spending: '10000000.00',
    });
    await order(customer, 20000000);
    expect((await membership(customer)).tier.code).toBe('GOLD');
    await order(customer, 40000000);
    expect(await membership(customer)).toMatchObject({
      tier: { code: 'DIAMOND' },
      spending: '70000000.00',
      nextTier: null,
    });
    expect(await history(customer)).toHaveLength(4);
  });

  it('subtracts only completed merchandise refunds and records a downgrade', async () => {
    const customer = await register();
    const purchase = await order(customer, 10000000);
    const ret = await db.query(
      `INSERT INTO returns (return_code, order_id, requested_by, type, reason)
       VALUES ($1, $2, $3, 'RETURN', 'Membership test') RETURNING return_id`,
      [code(), purchase.orderId, customer.userId]
    );
    const refund = await db.query(
      `INSERT INTO refunds (return_id, payment_id, merchandise_amount, shipping_amount, status, processed_by)
       VALUES ($1, $2, 1.25, 30000, 'PENDING', $3) RETURNING refund_id`,
      [ret.rows[0].return_id, purchase.paymentId, admin.userId]
    );
    expect((await membership(customer)).spending).toBe('10000000.00');
    await db.query("UPDATE refunds SET status = 'COMPLETED' WHERE refund_id = $1", [
      refund.rows[0].refund_id,
    ]);
    expect(await membership(customer)).toMatchObject({
      tier: { code: 'MEMBER' },
      spending: '9999998.75',
    });
    expect((await history(customer))[0]).toMatchObject({
      oldTier: 'Bạc',
      newTier: 'Thành viên',
      reason: 'FINANCIAL_CHANGE',
    });
  });

  it('counts only additional paid merchandise across replacement orders', async () => {
    const customer = await register();
    const original = await order(customer, 10000000);
    const upgrade = await order(customer, 14000000, { credit: 10000000, parent: original.orderId });
    await order(customer, 14000000, { credit: 14000000, parent: upgrade.orderId });
    expect(await membership(customer)).toMatchObject({
      tier: { code: 'SILVER' },
      spending: '14000000.00',
    });
    expect(await history(customer)).toHaveLength(2);
  });

  it('serializes overlapping COD commits for the same customer and records one threshold crossing', async () => {
    const customer = await register();
    const first = await order(customer, 5000000, { status: 'DELIVERED', paid: false });
    const second = await order(customer, 5000000, { status: 'DELIVERED', paid: false });
    const clients = [testOwnerClient(), testOwnerClient()];
    try {
      await Promise.all(clients.map((c) => c.connect()));
      await Promise.all(clients.map((c) => c.query("BEGIN; SET LOCAL lock_timeout = '5s'")));
      await Promise.all(
        clients.map((c, i) =>
          c.query('CALL sp_confirm_delivery($1, $2)', [
            i === 0 ? first.orderId : second.orderId,
            admin.userId,
          ])
        )
      );
      await Promise.all(clients.map((c) => c.query('COMMIT')));
    } finally {
      await Promise.all(clients.map((c) => c.end()));
    }
    expect(await membership(customer)).toMatchObject({
      tier: { code: 'SILVER' },
      spending: '10000000.00',
    });
    expect(await history(customer)).toHaveLength(2);
  });

  it('validates admin policy edits, refreshes tiers and serves filtered customer history', async () => {
    const customer = await register();
    await order(customer, 9000000);
    expect((await membership(customer)).tier.code).toBe('MEMBER');
    await request(app).patch(silver).set(bearer(customer.accessToken)).send(policy).expect(403);
    await request(app)
      .patch(silver)
      .set(bearer(admin.accessToken))
      .send({ ...policy, minimumSpend: '40000000' })
      .expect(400);
    try {
      await request(app).patch(silver).set(bearer(admin.accessToken)).send(policy).expect(204);
      expect(await membership(customer)).toMatchObject({
        tier: { code: 'SILVER', orderValueLimit: '41000000.00' },
        spending: '9000000.00',
      });
      const filtered = await request(app)
        .get(path + '/admin/membership/customers')
        .set(bearer(admin.accessToken))
        .query({ tier: 'SILVER', search: customer.email })
        .expect(200);
      expect(filtered.body.data.map(({ userId }) => userId)).toEqual([customer.userId]);
      const log = await request(app)
        .get(`${path}/admin/membership/customers/${customer.userId}/history`)
        .set(bearer(admin.accessToken))
        .expect(200);
      expect(log.body.data[0]).toMatchObject({
        actorId: admin.userId,
        reason: 'POLICY_CHANGE',
        newTier: 'Bạc',
      });
      const tiers = await request(app)
        .get(path + '/admin/membership/tiers')
        .set(bearer(admin.accessToken))
        .expect(200);
      expect(
        tiers.body.data.find((entry) => entry.code === 'SILVER').customerCount
      ).toBeGreaterThan(0);
    } finally {
      await request(app)
        .patch(silver)
        .set(bearer(admin.accessToken))
        .send(defaultPolicy)
        .expect(204);
    }
    expect((await membership(customer)).tier.code).toBe('MEMBER');
  });

  it('recalculates using the new policy when a COD transaction overlaps a policy edit', async () => {
    const customer = await register();
    const purchase = await order(customer, 9000000, { status: 'DELIVERED', paid: false });
    const finance = testOwnerClient();
    const settings = testOwnerClient();
    try {
      await Promise.all([finance.connect(), settings.connect()]);
      await Promise.all(
        [finance, settings].map((client) => client.query("BEGIN; SET LOCAL lock_timeout = '5s'"))
      );
      await finance.query('CALL sp_confirm_delivery($1, $2)', [purchase.orderId, admin.userId]);
      await settings.query(
        "SELECT fn_update_membership_policy($1, 'SILVER', 8000000, 41, 41000000)",
        [admin.userId]
      );
      await Promise.all([finance.query('COMMIT'), settings.query('COMMIT')]);
      expect(await membership(customer)).toMatchObject({
        tier: { code: 'SILVER' },
        spending: '9000000.00',
      });
    } finally {
      await Promise.all([finance.end(), settings.end()]);
      await request(app)
        .patch(silver)
        .set(bearer(admin.accessToken))
        .send(defaultPolicy)
        .expect(204);
    }
  });

  it('enforces cookie CSRF and scoped SQL privileges after role provisioning', async () => {
    const customer = await register();
    const agent = request.agent(app);
    await agent
      .post(path + '/auth/login')
      .send({ email: 'admin@lucid.local', password: process.env.SEED_DEMO_PASSWORD })
      .expect(200);
    const blocked = await agent.patch(silver).send(policy).expect(403);
    expect(blocked.body.code).toBe('CSRF_TOKEN_INVALID');
    await request(app)
      .get(path + '/membership/me')
      .expect(401);

    const runtime = new pg.Client({
      ...getMigrationDbConfig('test'),
      user: 'lucid_app',
      password: process.env.DB_APP_PASSWORD,
    });
    await runtime.connect();
    try {
      await expect(
        runtime.query('UPDATE membership_tiers SET minimum_spend = 1 WHERE tier_id = 1')
      ).rejects.toMatchObject({ code: '42501' });
      await expect(
        runtime.query("SELECT fn_sync_membership($1, 'tamper')", [customer.userId])
      ).rejects.toMatchObject({ code: '42501' });
      await expect(
        runtime.query("SELECT fn_initialize_membership('tamper')")
      ).rejects.toMatchObject({ code: '42501' });
      await expect(
        runtime.query("SELECT fn_update_membership_policy($1,'SILVER',8000000,41,41000000)", [
          customer.userId,
        ])
      ).rejects.toThrow(/FORBIDDEN/);
    } finally {
      await runtime.end();
    }
  });

  it('reinitializes tiers and a zero-spend account after membership tables are reset', async () => {
    const customer = await register();
    await db.query('BEGIN');
    try {
      await db.query(
        `TRUNCATE membership_history, customer_memberships, membership_tiers CONTINUE IDENTITY RESTRICT`
      );
      await db.query("SELECT fn_initialize_membership('BUSINESS_RESET')");
      const { rows } = await db.query(
        `SELECT t.code, fn_membership_spending(m.user_id) AS spending, h.reason
         FROM customer_memberships m JOIN membership_tiers t USING (tier_id)
         JOIN membership_history h USING (user_id) WHERE m.user_id = $1`,
        [customer.userId]
      );
      expect(rows).toEqual([{ code: 'MEMBER', spending: '0.00', reason: 'BUSINESS_RESET' }]);
    } finally {
      await db.query('ROLLBACK');
    }
  });
});
