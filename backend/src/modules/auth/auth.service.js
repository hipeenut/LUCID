import { hashPassword, verifyPassword } from '../../utils/password.js';
import { pool, withTransaction } from '../../config/db.js';
import { AppError } from '../../utils/errors.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
} from '../../utils/jwt.js';



// Valid 60-char cost-12 bcrypt dummy hash for constant-time missing-user login verification (M-04)
const DUMMY_PASSWORD_HASH =
  'lucid-sha256-bcrypt-v1:$2b$12$C6UzMDM.H6dfI/f/IKxGhu67.L5X1N7Q9Y3E5K7W9U1B3D5F7H9J2';

export function formatUserProfile(row) {
  const roles = row.roles || [];
  const profile = {
    userId: row.user_id,
    email: row.email,
    fullName: row.full_name,
    phone: row.phone,
    status: row.status,
    roles,
    createdAt: row.created_at,
  };
  if (roles.includes('CUSTOMER')) {
    profile.membershipTier = {
      code: row.membership_tier_code || 'MEMBER',
      name: row.membership_tier_name || 'Thành viên',
    };
  }
  return profile;
}

export async function getUserWithRolesById(client, userId) {
  const res = await client.query(
    `SELECT u.user_id, u.email, u.full_name, u.phone, u.status, u.token_version, u.created_at,
            COALESCE(ARRAY_AGG(r.role_code ORDER BY r.role_code) FILTER (WHERE r.role_code IS NOT NULL), '{}') AS roles,
            MAX(mt.code) AS membership_tier_code,
            MAX(mt.name) AS membership_tier_name
     FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.user_id
     LEFT JOIN roles r ON r.role_id = ur.role_id
     LEFT JOIN customer_memberships cm ON cm.user_id = u.user_id
     LEFT JOIN membership_tiers mt ON mt.tier_id = cm.tier_id
     WHERE u.user_id = $1
     GROUP BY u.user_id`,
    [userId]
  );
  return res.rows[0] || null;
}

function issueTokenPair(userRow) {
  const payload = { sub: userRow.user_id, tokenVersion: userRow.token_version };
  return {
    accessToken: signAccessToken(payload),
    refreshToken: signRefreshToken(payload),
  };
}

export async function registerCustomer({ email, password, fullName, phone }) {
  const normalizedEmail = email.trim().toLowerCase();
  const passwordHash = await hashPassword(password);

  const userRow = await withTransaction(async (client) => {
    const existing = await client.query('SELECT 1 FROM users WHERE LOWER(email) = $1', [normalizedEmail]);
    if (existing.rowCount > 0) {
      throw AppError.conflict('EMAIL_ALREADY_EXISTS', 'Email đã được sử dụng.');
    }

    const userRes = await client.query(
      `INSERT INTO users (email, password_hash, full_name, phone, status)
       VALUES ($1, $2, $3, $4, 'ACTIVE')
       RETURNING user_id`,
      [normalizedEmail, passwordHash, fullName.trim(), phone?.trim() || null]
    );
    const userId = userRes.rows[0].user_id;

    // Hardcode duy nhất vai trò CUSTOMER cho đăng ký công khai (chống leo thang quyền)
    const roleRes = await client.query(`SELECT role_id FROM roles WHERE role_code = 'CUSTOMER'`);
    if (roleRes.rowCount === 0) {
      throw new AppError(500, 'SYSTEM_CONFIG_ERROR', 'Vai trò CUSTOMER chưa được khởi tạo.');
    }
    await client.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`, [
      userId,
      roleRes.rows[0].role_id,
    ]);
    await client.query(
      `INSERT INTO carts (user_id, status) VALUES ($1, 'ACTIVE')
       ON CONFLICT (user_id) WHERE status = 'ACTIVE' DO NOTHING`,
      [userId]
    );

    return getUserWithRolesById(client, userId);
  });

  return {
    user: formatUserProfile(userRow),
    tokens: issueTokenPair(userRow),
  };
}

export async function loginUser({ email, password }) {
  const normalizedEmail = email.trim().toLowerCase();
  const res = await pool.query(
    `SELECT u.user_id, u.email, u.password_hash, u.full_name, u.phone, u.status, u.token_version, u.created_at,
            COALESCE(ARRAY_AGG(r.role_code ORDER BY r.role_code) FILTER (WHERE r.role_code IS NOT NULL), '{}') AS roles,
            MAX(mt.code) AS membership_tier_code,
            MAX(mt.name) AS membership_tier_name
     FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.user_id
     LEFT JOIN roles r ON r.role_id = ur.role_id
     LEFT JOIN customer_memberships cm ON cm.user_id = u.user_id
     LEFT JOIN membership_tiers mt ON mt.tier_id = cm.tier_id
     WHERE LOWER(u.email) = $1
     GROUP BY u.user_id`,
    [normalizedEmail]
  );

  const userRow = res.rows[0];
  if (!userRow) {
    // M-04: Equalize bcrypt timing when email does not exist to prevent account enumeration
    await verifyPassword(password, DUMMY_PASSWORD_HASH).catch(() => false);
    throw AppError.unauthorized('INVALID_CREDENTIALS', 'Email hoặc mật khẩu không chính xác.');
  }
  const ok = await verifyPassword(password, userRow.password_hash);
  if (!ok) {
    throw AppError.unauthorized('INVALID_CREDENTIALS', 'Email hoặc mật khẩu không chính xác.');
  }
  if (userRow.status !== 'ACTIVE') {
    throw AppError.forbidden('ACCOUNT_LOCKED', 'Tài khoản của bạn đã bị khóa.');
  }

  return {
    user: formatUserProfile(userRow),
    tokens: issueTokenPair(userRow),
  };
}

export async function refreshSession(refreshToken) {
  if (!refreshToken) {
    throw AppError.unauthorized('UNAUTHORIZED', 'Thiếu refresh token.');
  }
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw AppError.unauthorized('INVALID_TOKEN', 'Refresh token không hợp lệ hoặc đã hết hạn.');
  }

  const userRow = await getUserWithRolesById(pool, payload.sub);
  if (!userRow || userRow.status !== 'ACTIVE' || userRow.token_version !== payload.tokenVersion) {
    throw AppError.unauthorized('TOKEN_REVOKED', 'Phiên đăng nhập đã bị thu hồi.');
  }

  return {
    user: formatUserProfile(userRow),
    tokens: issueTokenPair(userRow),
  };
}

export async function changePassword({ userId, currentPassword, newPassword }) {
  const userRow = await withTransaction(async (client) => {
    const res = await client.query(
      'SELECT user_id, password_hash, status FROM users WHERE user_id = $1 FOR UPDATE',
      [userId]
    );
    const u = res.rows[0];
    if (!u || u.status !== 'ACTIVE') {
      throw AppError.unauthorized();
    }
    const ok = await verifyPassword(currentPassword, u.password_hash);
    if (!ok) {
      throw AppError.unauthorized('INVALID_CREDENTIALS', 'Mật khẩu hiện tại không chính xác.');
    }
    const newHash = await hashPassword(newPassword);
    await client.query(
      `UPDATE users SET password_hash = $1, token_version = token_version + 1 WHERE user_id = $2`,
      [newHash, userId]
    );
    return getUserWithRolesById(client, userId);
  });

  return {
    user: formatUserProfile(userRow),
    tokens: issueTokenPair(userRow),
  };
}

export async function revokeAllSessions(userId) {
  await pool.query('UPDATE users SET token_version = token_version + 1 WHERE user_id = $1', [userId]);
}
