import rateLimit from 'express-rate-limit';
import { requireCookieCsrf } from '../../middlewares/csrf.middleware.js';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { validate } from '../../middlewares/validate.middleware.js';
import {
  authenticate,
  authRateLimiter,
  createLoginAccountRateLimiter,
  optionalAuthenticate,
} from '../../middlewares/auth.middleware.js';
import { clearAuthCookies, REFRESH_COOKIE, setAuthCookies } from '../../utils/jwt.js';
import * as authService from './auth.service.js';

const registerSchema = z
  .object({
    email: z.string().email('Email không hợp lệ.').max(255),
    password: z.string().min(8, 'Mật khẩu phải có ít nhất 8 ký tự.').max(128),
    fullName: z.string().trim().min(2, 'Họ tên tối thiểu 2 ký tự.').max(150),
    phone: z.string().trim().max(20).optional().nullable(),
  })
  .strict(); // Từ chối mọi field lạ như role/roles

const loginSchema = z.object({
  email: z.string().email('Email không hợp lệ.'),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu.').max(128),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8, 'Mật khẩu mới phải có ít nhất 8 ký tự.').max(128),
});

const refreshBodySchema = z
  .object({
    refreshToken: z.string().min(10).max(2048).optional(),
  })
  .strict()
  .optional();

const logoutSchema = z
  .object({
    allDevices: z.boolean().optional(),
  })
  .strict()
  .optional();

function buildAuthPayload(user, csrfToken, tokens, { exposeAccessToken = false } = {}) {
  return exposeAccessToken
    ? { ...user, csrfToken, accessToken: tokens.accessToken }
    : { ...user, csrfToken };
}

export function createAuthRouter({
  refreshLimit = 60,
  loginAccountLimit,
  changePasswordLimit,
} = {}) {
  const refreshLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: refreshLimit,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Bạn yêu cầu khôi phục phiên quá nhiều lần. Vui lòng thử lại sau.',
    },
  });
  const changePasswordLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: changePasswordLimit ?? (env.isTest ? 500 : 15),
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      code: 'TOO_MANY_REQUESTS',
      message: 'Bạn thao tác đổi mật khẩu quá nhiều lần. Vui lòng thử lại sau 15 phút.',
    },
  });
  const loginAccountLimiter = createLoginAccountRateLimiter(
    loginAccountLimit !== undefined ? { limit: loginAccountLimit } : {}
  );
  const router = Router();

  router.get('/session', optionalAuthenticate, (req, res) => {
    res.status(200).json({
      authenticated: Boolean(req.user),
      user: req.user || null,
    });
  });

  router.post(
    '/register',
    authRateLimiter,
    validate({ body: registerSchema }),
    async (req, res) => {
      const { user, tokens } = await authService.registerCustomer(req.validatedBody);
      const csrfToken = setAuthCookies(res, tokens);
      // M-01: Never expose JWT accessToken in JSON body for browser cookie sessions outside automated tests
      res
        .status(201)
        .json(buildAuthPayload(user, csrfToken, tokens, { exposeAccessToken: env.isTest }));
    }
  );

  router.post(
    '/login',
    authRateLimiter,
    loginAccountLimiter,
    validate({ body: loginSchema }),
    async (req, res) => {
      const { user, tokens } = await authService.loginUser(req.validatedBody);
      const csrfToken = setAuthCookies(res, tokens);
      res
        .status(200)
        .json(buildAuthPayload(user, csrfToken, tokens, { exposeAccessToken: env.isTest }));
    }
  );

  router.post(
    '/refresh',
    refreshLimiter,
    (req, res, next) =>
      req.cookies?.[REFRESH_COOKIE] ? requireCookieCsrf(req, res, next) : next(),
    validate({ body: refreshBodySchema }),
    async (req, res) => {
      const hasRefreshCookie = Boolean(req.cookies?.[REFRESH_COOKIE]);
      const refreshToken = req.cookies?.[REFRESH_COOKIE] || req.validatedBody?.refreshToken;
      const { user, tokens } = await authService.refreshSession(refreshToken);
      const csrfToken = setAuthCookies(res, tokens);
      // M-01: Cookie-authenticated refresh never returns accessToken in JSON body
      res.status(200).json(
        buildAuthPayload(user, csrfToken, tokens, {
          exposeAccessToken: env.isTest && !hasRefreshCookie,
        })
      );
    }
  );

  router.post('/logout', authenticate, validate({ body: logoutSchema }), async (req, res) => {
    if (req.validatedBody?.allDevices) {
      await authService.revokeAllSessions(req.user.userId);
    } else {
      await authService.revokeSingleSession(req.user.userId, req.cookies?.[REFRESH_COOKIE]);
    }
    clearAuthCookies(res);
    res.status(200).json({ message: 'Đăng xuất thành công.' });
  });

  router.post(
    '/change-password',
    authenticate,
    changePasswordLimiter,
    validate({ body: changePasswordSchema }),
    async (req, res) => {
      const { user, tokens } = await authService.changePassword({
        userId: req.user.userId,
        ...req.validatedBody,
      });
      const csrfToken = setAuthCookies(res, tokens);
      res
        .status(200)
        .json(buildAuthPayload(user, csrfToken, tokens, { exposeAccessToken: env.isTest }));
    }
  );

  return router;
}
