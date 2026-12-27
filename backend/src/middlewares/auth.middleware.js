import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { pool } from '../config/db.js';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { ACCESS_COOKIE, CSRF_COOKIE, verifyAccessToken } from '../utils/jwt.js';
import { timingSafeStringEqual } from './csrf.middleware.js';

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.isTest ? 500 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    code: 'TOO_MANY_REQUESTS',
    message: 'Bạn thao tác quá nhiều lần. Vui lòng thử lại sau 15 phút.',
  },
});

export const writeRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.isTest ? 10000 : 60,
  skip: () => env.isTest,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    code: 'TOO_MANY_REQUESTS',
    message: 'Bạn gửi quá nhiều yêu cầu liên tiếp. Vui lòng thử lại sau ít giây.',
  },
});

export const publicReadRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: env.isTest ? 10000 : 240,
  skip: () => env.isTest,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    code: 'TOO_MANY_REQUESTS',
    message: 'Lưu lượng truy vấn vượt quá giới hạn tạm thời. Vui lòng thử lại sau ít giây.',
  },
});

export function createLoginAccountRateLimiter({ limit = env.isTest ? 500 : 10 } = {}) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      const ip = ipKeyGenerator(req.ip || 'unknown');
      const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      return `${ip}:${email}`;
    },
    message: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Bạn đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.',
    },
  });
}

async function loadActiveUserWithRoles(userId) {
  const res = await pool.query(
    `SELECT u.user_id, u.email, u.full_name, u.phone, u.status, u.token_version,
            COALESCE(ARRAY_AGG(r.role_code ORDER BY r.role_code) FILTER (WHERE r.role_code IS NOT NULL), '{}') AS roles
     FROM users u
     LEFT JOIN user_roles ur ON ur.user_id = u.user_id
     LEFT JOIN roles r ON r.role_id = ur.role_id
     WHERE u.user_id = $1
     GROUP BY u.user_id`,
    [userId]
  );
  return res.rows[0] || null;
}

export async function authenticate(req, _res, next) {
  try {
    const authHeader = req.headers.authorization;
    let token = null;
    let authViaCookie = false;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice(7).trim();
    } else if (req.cookies?.[ACCESS_COOKIE]) {
      token = req.cookies[ACCESS_COOKIE];
      authViaCookie = true;
    }

    if (!token) {
      return next(AppError.unauthorized('UNAUTHORIZED', 'Vui lòng đăng nhập để tiếp tục.'));
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      return next(
        AppError.unauthorized('INVALID_TOKEN', 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.')
      );
    }

    // Kiểm tra CSRF Double-Submit cho các request thay đổi dữ liệu dùng Cookie (DEC-20)
    if (authViaCookie && MUTATION_METHODS.has(req.method)) {
      const cookieCsrf = req.cookies?.[CSRF_COOKIE];
      const headerCsrf = req.headers['x-csrf-token'];
      if (!timingSafeStringEqual(cookieCsrf, headerCsrf)) {
        return next(AppError.forbidden('CSRF_TOKEN_INVALID', 'Mã xác thực CSRF không hợp lệ.'));
      }
    }

    const user = await loadActiveUserWithRoles(payload.sub);
    if (!user) {
      return next(AppError.unauthorized('UNAUTHORIZED', 'Tài khoản không tồn tại.'));
    }
    if (user.status !== 'ACTIVE') {
      return next(AppError.forbidden('ACCOUNT_LOCKED', 'Tài khoản của bạn đã bị khóa.'));
    }
    if (user.token_version !== payload.tokenVersion) {
      return next(
        AppError.unauthorized(
          'TOKEN_REVOKED',
          'Phiên đăng nhập đã bị thu hồi. Vui lòng đăng nhập lại.'
        )
      );
    }

    req.user = {
      userId: user.user_id,
      email: user.email,
      fullName: user.full_name,
      phone: user.phone,
      status: user.status,
      roles: user.roles,
    };
    return next();
  } catch (err) {
    return next(err);
  }
}

export async function optionalAuthenticate(req, _res, next) {
  const authHeader = req.headers.authorization;
  const hasToken =
    (authHeader && authHeader.startsWith('Bearer ')) || Boolean(req.cookies?.[ACCESS_COOKIE]);
  if (!hasToken) {
    req.user = null;
    return next();
  }
  return authenticate(req, _res, (err) => {
    if (err) {
      req.user = null;
    }
    return next();
  });
}

export function requireRoles(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(AppError.unauthorized());
    }
    const hasRole = req.user.roles.some((r) => allowedRoles.includes(r));
    if (!hasRole) {
      return next(
        AppError.forbidden('FORBIDDEN', 'Vai trò của bạn không được phép truy cập chức năng này.')
      );
    }
    return next();
  };
}
