import crypto from 'node:crypto';
import { hashPassword, verifyPassword } from '../../utils/password.js';
import { pool, withTransaction } from '../../config/db.js';
import { AppError } from '../../utils/errors.js';
import {
  getRefreshExpiresMs,
  hashToken,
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

async function issueTrackedTokenPair(client, userRow, { familyId = null } = {}) {
  const sessionId = crypto.randomUUID();
  const fam = familyId || crypto.randomUUID();
  const accessToken = signAccessToken({
    sub: userRow.user_id,
    tokenVersion: userRow.token_version,
  });
  const refreshToken = signRefreshToken({
    sub: userRow.user_id,
    tokenVersion: userRow.token_version,
    jti: sessionId,
    fam,
  });
  const expiresAt = new Date(Date.now() + getRefreshExpiresMs());

  await client.query(
    `INSERT INTO refresh_sessions (session_id, user_id, family_id, token_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [sessionId, userRow.user_id, fam, hashToken(refreshToken), expiresAt]
  );

  await client.query(
    `DELETE FROM refresh_sessions
     WHERE user_id = $1
       AND (expires_at < now() OR revoked_at < now() - interval '7 days')`,
    [userRow.user_id]
  );

  return { sessionId, familyId: fam, accessToken, refreshToken };
}

export async function registerCustomer({ email, password, fullName, phone }) {
  const normalizedEmail = email.trim().toLowerCase();
  const passwordHash = await hashPassword(password);

  const userRow = await withTransaction(async (client) => {
    const existing = await client.query('SELECT 1 FROM users WHERE LOWER(email) = $1', [
      normalizedEmail,
    ]);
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

    const profileRow = await getUserWithRolesById(client, userId);
    const tokens = await issueTrackedTokenPair(client, profileRow);
    return { profileRow, tokens };
  });

  return {
    user: formatUserProfile(userRow.profileRow),
    tokens: { accessToken: userRow.tokens.accessToken, refreshToken: userRow.tokens.refreshToken },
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

  const tokens = await issueTrackedTokenPair(pool, userRow);
  return {
    user: formatUserProfile(userRow),
    tokens: { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken },
  };
}

export async function refreshSession(refreshToken) {
  if (!refreshToken || typeof refreshToken !== 'string') {
    throw AppError.unauthorized('UNAUTHORIZED', 'Thiếu refresh token.');
  }
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw AppError.unauthorized('INVALID_TOKEN', 'Refresh token không hợp lệ hoặc đã hết hạn.');
  }

  let reuseDetectedFamilyId = null;
  let result;
  try {
    result = await withTransaction(async (client) => {
      const userRow = await getUserWithRolesById(client, payload.sub);
      if (
        !userRow ||
        userRow.status !== 'ACTIVE' ||
        userRow.token_version !== payload.tokenVersion
      ) {
        throw AppError.unauthorized('TOKEN_REVOKED', 'Phiên đăng nhập đã bị thu hồi.');
      }

      if (payload.jti) {
        const tokenHash = hashToken(refreshToken);
        const sessRes = await client.query(
          `SELECT session_id, user_id, family_id, token_hash, expires_at, revoked_at, replaced_by
           FROM refresh_sessions
           WHERE session_id = $1
           FOR UPDATE`,
          [payload.jti]
        );
        const sess = sessRes.rows[0];
        if (
          !sess ||
          String(sess.user_id) !== String(userRow.user_id) ||
          sess.token_hash !== tokenHash
        ) {
          throw AppError.unauthorized(
            'TOKEN_REVOKED',
            'Phiên đăng nhập không hợp lệ hoặc đã bị thu hồi.'
          );
        }
        if (sess.revoked_at) {
          reuseDetectedFamilyId = sess.family_id;
          throw AppError.unauthorized(
            'TOKEN_REVOKED',
            'Phiên đăng nhập đã bị thu hồi do phát hiện sử dụng lại mã làm mới.'
          );
        }
        if (new Date(sess.expires_at).getTime() <= Date.now()) {
          throw AppError.unauthorized('INVALID_TOKEN', 'Refresh token đã hết hạn.');
        }

        const nextTokens = await issueTrackedTokenPair(client, userRow, {
          familyId: sess.family_id,
        });
        await client.query(
          `UPDATE refresh_sessions
           SET revoked_at = now(), replaced_by = $2
           WHERE session_id = $1`,
          [sess.session_id, nextTokens.sessionId]
        );
        return { userRow, tokens: nextTokens };
      }

      const upgraded = await issueTrackedTokenPair(client, userRow);
      return { userRow, tokens: upgraded };
    });
  } catch (err) {
    if (reuseDetectedFamilyId) {
      await pool
        .query(
          `UPDATE refresh_sessions
           SET revoked_at = now()
           WHERE family_id = $1 AND revoked_at IS NULL`,
          [reuseDetectedFamilyId]
        )
        .catch(() => {});
    }
    throw err;
  }

  return {
    user: formatUserProfile(result.userRow),
    tokens: { accessToken: result.tokens.accessToken, refreshToken: result.tokens.refreshToken },
  };
}

export async function changePassword({ userId, currentPassword, newPassword }) {
  const { profileRow, tokens } = await withTransaction(async (client) => {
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
    await client.query(
      `UPDATE refresh_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL`,
      [userId]
    );
    const updatedUser = await getUserWithRolesById(client, userId);
    const nextTokens = await issueTrackedTokenPair(client, updatedUser);
    return { profileRow: updatedUser, tokens: nextTokens };
  });

  return {
    user: formatUserProfile(profileRow),
    tokens: { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken },
  };
}

export async function revokeSingleSession(userId, refreshToken) {
  if (!refreshToken || typeof refreshToken !== 'string') return;
  await pool.query(
    `UPDATE refresh_sessions
     SET revoked_at = now()
     WHERE user_id = $1 AND token_hash = $2 AND revoked_at IS NULL`,
    [userId, hashToken(refreshToken)]
  );
}

export async function revokeAllSessions(userId) {
  await withTransaction(async (client) => {
    await client.query('UPDATE users SET token_version = token_version + 1 WHERE user_id = $1', [
      userId,
    ]);
    await client.query(
      'UPDATE refresh_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
      [userId]
    );
  });
}
