import { hashPassword } from '../../utils/password.js';
import { pool, withTransaction } from '../../config/db.js';
import { AppError } from '../../utils/errors.js';
import { formatPaginated } from '../../utils/pagination.js';
import { escapeLike } from '../../utils/sql.js';
import { formatUserProfile, getUserWithRolesById } from '../auth/auth.service.js';

export async function updateMyProfile(userId, input) {
  const { fullName, phone } = input;
  const hasPhone = Object.prototype.hasOwnProperty.call(input, 'phone');
  const res = await pool.query(
    `UPDATE users
     SET full_name = COALESCE($1, full_name),
         phone = CASE WHEN $2::boolean THEN $3 ELSE phone END
     WHERE user_id = $4
     RETURNING user_id`,
    [fullName?.trim() ?? null, hasPhone, phone?.trim() || null, userId]
  );
  if (res.rowCount === 0) throw AppError.notFound();
  return formatUserProfile(await getUserWithRolesById(pool, userId));
}

// ==================== ADDRESSES (OWNERSHIP) ====================
function formatAddress(r) {
  return {
    addressId: r.address_id,
    userId: r.user_id,
    recipientName: r.recipient_name,
    phone: r.phone,
    province: r.province,
    district: r.district,
    ward: r.ward,
    streetAddress: r.street_address,
    isDefault: r.is_default,
  };
}

export async function listAddresses(userId) {
  const res = await pool.query(
    `SELECT address_id, user_id, recipient_name, phone, province, district, ward, street_address, is_default
     FROM addresses WHERE user_id = $1 ORDER BY is_default DESC, address_id DESC LIMIT 100`,
    [userId]
  );
  return res.rows.map(formatAddress);
}

export async function createAddress(userId, input) {
  return withTransaction(async (client) => {
    // M-02: Serialize concurrent address default mutations per user
    await client.query('SELECT user_id FROM users WHERE user_id = $1 FOR UPDATE', [userId]);

    const existingCount = await client.query(
      'SELECT COUNT(*)::int AS cnt FROM addresses WHERE user_id = $1',
      [userId]
    );
    const shouldBeDefault = Boolean(input.isDefault) || existingCount.rows[0].cnt === 0;
    if (shouldBeDefault) {
      await client.query(
        'UPDATE addresses SET is_default = FALSE WHERE user_id = $1 AND is_default = TRUE',
        [userId]
      );
    }
    const res = await client.query(
      `INSERT INTO addresses (user_id, recipient_name, phone, province, district, ward, street_address, is_default)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        userId,
        input.recipientName.trim(),
        input.phone.trim(),
        input.province.trim(),
        input.district.trim(),
        input.ward.trim(),
        input.streetAddress.trim(),
        shouldBeDefault,
      ]
    );
    return formatAddress(res.rows[0]);
  });
}

export async function updateAddress(userId, addressId, input) {
  return withTransaction(async (client) => {
    await client.query('SELECT user_id FROM users WHERE user_id = $1 FOR UPDATE', [userId]);
    const ex = await client.query(
      'SELECT address_id, user_id FROM addresses WHERE address_id = $1 FOR UPDATE',
      [addressId]
    );
    if (ex.rowCount === 0) throw AppError.notFound('ADDRESS_NOT_FOUND', 'Địa chỉ không tồn tại.');
    if (ex.rows[0].user_id !== userId) {
      throw AppError.forbidden('FORBIDDEN', 'Bạn không có quyền chỉnh sửa địa chỉ của người khác.');
    }
    if (input.isDefault === true) {
      await client.query(
        'UPDATE addresses SET is_default = FALSE WHERE user_id = $1 AND address_id <> $2 AND is_default = TRUE',
        [userId, addressId]
      );
    }
    const res = await client.query(
      `UPDATE addresses
       SET recipient_name = COALESCE($1, recipient_name),
           phone = COALESCE($2, phone),
           province = COALESCE($3, province),
           district = COALESCE($4, district),
           ward = COALESCE($5, ward),
           street_address = COALESCE($6, street_address),
           is_default = COALESCE($7, is_default)
       WHERE address_id = $8
       RETURNING *`,
      [
        input.recipientName?.trim() ?? null,
        input.phone?.trim() ?? null,
        input.province?.trim() ?? null,
        input.district?.trim() ?? null,
        input.ward?.trim() ?? null,
        input.streetAddress?.trim() ?? null,
        input.isDefault ?? null,
        addressId,
      ]
    );
    return formatAddress(res.rows[0]);
  });
}

export async function deleteAddress(userId, addressId) {
  return withTransaction(async (client) => {
    await client.query('SELECT user_id FROM users WHERE user_id = $1 FOR UPDATE', [userId]);
    const ex = await client.query(
      'SELECT address_id, user_id, is_default FROM addresses WHERE address_id = $1 FOR UPDATE',
      [addressId]
    );
    if (ex.rowCount === 0) throw AppError.notFound('ADDRESS_NOT_FOUND', 'Địa chỉ không tồn tại.');
    if (ex.rows[0].user_id !== userId) {
      throw AppError.forbidden('FORBIDDEN', 'Bạn không có quyền xóa địa chỉ của người khác.');
    }
    await client.query('DELETE FROM addresses WHERE address_id = $1', [addressId]);
    if (ex.rows[0].is_default) {
      await client.query(
        `UPDATE addresses SET is_default = TRUE
         WHERE address_id = (
           SELECT address_id FROM addresses WHERE user_id = $1 ORDER BY address_id DESC LIMIT 1
         )`,
        [userId]
      );
    }
  });
}

// ==================== ADMIN USERS & CUSTOMERS ====================
export async function listAdminUsers({ role, search, page, limit, offset, customersOnly = false }) {
  const params = [];
  const conds = [];

  if (customersOnly) {
    conds.push(
      `EXISTS (SELECT 1 FROM user_roles ur2 JOIN roles r2 ON r2.role_id = ur2.role_id WHERE ur2.user_id = u.user_id AND r2.role_code = 'CUSTOMER')`
    );
  } else if (role) {
    params.push(role);
    conds.push(
      `EXISTS (SELECT 1 FROM user_roles ur2 JOIN roles r2 ON r2.role_id = ur2.role_id WHERE ur2.user_id = u.user_id AND r2.role_code = $${params.length})`
    );
  }

  if (search && search.trim()) {
    params.push(`%${escapeLike(search.trim().toLowerCase())}%`);
    conds.push(
      `(LOWER(u.email) LIKE $${params.length} ESCAPE '\\' OR LOWER(u.full_name) LIKE $${params.length} ESCAPE '\\' OR COALESCE(u.phone, '') LIKE $${params.length} ESCAPE '\\')`
    );
  }

  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const countRes = await pool.query(`SELECT COUNT(*)::int AS total FROM users u ${where}`, params);
  const total = countRes.rows[0].total;

  params.push(limit, offset);
  const dataRes = await pool.query(
    `SELECT u.user_id, u.email, u.full_name, u.phone, u.status, u.created_at,
            COALESCE(ARRAY_AGG(r.role_code ORDER BY r.role_code) FILTER (WHERE r.role_code IS NOT NULL), '{}') AS roles
     FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.user_id
     LEFT JOIN roles r ON r.role_id = ur.role_id
     ${where}
     GROUP BY u.user_id
     ORDER BY u.user_id DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );

  return formatPaginated(dataRes.rows.map(formatUserProfile), total, page, limit);
}

export async function createAdminUser(actorId, { email, password, fullName, phone, roles }) {
  const normalizedEmail = email.trim().toLowerCase();
  const passwordHash = await hashPassword(password);

  return withTransaction(async (client) => {
    const existing = await client.query('SELECT 1 FROM users WHERE LOWER(email) = $1', [
      normalizedEmail,
    ]);
    if (existing.rowCount > 0) {
      throw AppError.conflict('EMAIL_ALREADY_EXISTS', 'Email đã được đăng ký.');
    }

    const uRes = await client.query(
      `INSERT INTO users (email, password_hash, full_name, phone, status)
       VALUES ($1, $2, $3, $4, 'ACTIVE')
       RETURNING user_id`,
      [normalizedEmail, passwordHash, fullName.trim(), phone?.trim() || null]
    );
    const userId = uRes.rows[0].user_id;

    const rRes = await client.query(
      'SELECT role_id, role_code FROM roles WHERE role_code = ANY($1::varchar[])',
      [roles]
    );
    if (rRes.rowCount !== new Set(roles).size) {
      throw AppError.badRequest('INVALID_ROLE', 'Có vai trò không hợp lệ.');
    }
    for (const r of rRes.rows) {
      await client.query(
        'INSERT INTO user_roles (user_id, role_id, assigned_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        [userId, r.role_id, actorId]
      );
    }
    return formatUserProfile(await getUserWithRolesById(client, userId));
  });
}

export async function updateUserRoles(actorId, targetUserId, roles) {
  return withTransaction(async (client) => {
    // M-02: Serialize admin role/status mutations to eliminate Read Committed EPQ mutual-demotion races
    await client.query("SELECT pg_advisory_xact_lock(hashtext('lucid_admin_roles'))");
    const lockedAdminsRes = await client.query(
      `SELECT u.user_id
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.user_id
       JOIN roles r ON r.role_id = ur.role_id
       WHERE r.role_code = 'ADMIN' AND u.status = 'ACTIVE'
       ORDER BY u.user_id ASC
       FOR UPDATE OF u`
    );
    await client.query('SELECT user_id FROM users WHERE user_id = $1 FOR UPDATE', [targetUserId]);

    const target = await getUserWithRolesById(client, targetUserId);
    if (!target) throw AppError.notFound('USER_NOT_FOUND', 'Người dùng không tồn tại.');

    const uniqueRoles = [...new Set(roles)];
    // Không cho gỡ vai trò ADMIN đang hoạt động cuối cùng (cho phép gỡ ADMIN khỏi tài khoản đã LOCKED)
    if (
      target.status === 'ACTIVE' &&
      target.roles.includes('ADMIN') &&
      !uniqueRoles.includes('ADMIN')
    ) {
      const activeAdminIds = new Set(lockedAdminsRes.rows.map((r) => r.user_id));
      if (activeAdminIds.size <= 1 && activeAdminIds.has(targetUserId)) {
        throw AppError.conflict(
          'LAST_ADMIN_PROTECTED',
          'Không thể gỡ vai trò ADMIN cuối cùng của hệ thống.'
        );
      }
    }

    const rRes = await client.query(
      'SELECT role_id FROM roles WHERE role_code = ANY($1::varchar[])',
      [uniqueRoles]
    );
    if (rRes.rowCount !== uniqueRoles.length) {
      throw AppError.badRequest('INVALID_ROLE', 'Có vai trò không hợp lệ.');
    }

    await client.query('DELETE FROM user_roles WHERE user_id = $1', [targetUserId]);
    for (const r of rRes.rows) {
      await client.query(
        'INSERT INTO user_roles (user_id, role_id, assigned_by) VALUES ($1, $2, $3)',
        [targetUserId, r.role_id, actorId]
      );
    }
    // Thu hồi phiên cũ để vai trò mới có hiệu lực ngay lập tức
    await client.query('UPDATE users SET token_version = token_version + 1 WHERE user_id = $1', [
      targetUserId,
    ]);
    return formatUserProfile(await getUserWithRolesById(client, targetUserId));
  });
}

export async function updateUserStatus(actorId, targetUserId, status) {
  if (actorId === targetUserId && status === 'LOCKED') {
    throw AppError.conflict(
      'CANNOT_LOCK_SELF',
      'Quản trị viên không thể tự khóa tài khoản của chính mình.'
    );
  }
  return withTransaction(async (client) => {
    // M-02: Serialize admin role/status mutations to eliminate Read Committed EPQ mutual-lockout races
    await client.query("SELECT pg_advisory_xact_lock(hashtext('lucid_admin_roles'))");
    const lockedAdminsRes = await client.query(
      `SELECT u.user_id
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.user_id
       JOIN roles r ON r.role_id = ur.role_id
       WHERE r.role_code = 'ADMIN' AND u.status = 'ACTIVE'
       ORDER BY u.user_id ASC
       FOR UPDATE OF u`
    );
    await client.query('SELECT user_id FROM users WHERE user_id = $1 FOR UPDATE', [targetUserId]);

    const target = await getUserWithRolesById(client, targetUserId);
    if (!target) throw AppError.notFound('USER_NOT_FOUND', 'Người dùng không tồn tại.');

    if (status === 'LOCKED' && target.status === 'ACTIVE' && target.roles.includes('ADMIN')) {
      const activeAdminIds = new Set(lockedAdminsRes.rows.map((r) => r.user_id));
      if (activeAdminIds.size <= 1 && activeAdminIds.has(targetUserId)) {
        throw AppError.conflict(
          'LAST_ADMIN_PROTECTED',
          'Không thể khóa tài khoản ADMIN đang hoạt động cuối cùng.'
        );
      }
    }

    await client.query(
      'UPDATE users SET status = $1, token_version = token_version + 1 WHERE user_id = $2',
      [status, targetUserId]
    );
    return formatUserProfile(await getUserWithRolesById(client, targetUserId));
  });
}
