import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export const ACCESS_COOKIE = 'lucid_access_token';
export const REFRESH_COOKIE = 'lucid_refresh_token';
export const CSRF_COOKIE = 'lucid_csrf_token';

function parseDurationMs(expr, fallbackMs) {
  if (typeof expr === 'number' && Number.isFinite(expr) && expr > 0) return expr * 1000;
  const match = String(expr || '')
    .trim()
    .match(/^(\d+)\s*([smhd])$/i);
  if (!match) return fallbackMs;
  const amount = Number(match[1]);
  const unit = match[2].toLowerCase();
  const mult = { s: 1000, m: 60 * 1000, h: 3600 * 1000, d: 24 * 3600 * 1000 }[unit];
  return amount > 0 && mult ? amount * mult : fallbackMs;
}

export function hashToken(token) {
  return crypto
    .createHash('sha256')
    .update(String(token || ''), 'utf8')
    .digest('hex');
}

export function getRefreshExpiresMs() {
  return parseDurationMs(env.jwt.refreshExpiresIn, 7 * 24 * 60 * 60 * 1000);
}

export function signAccessToken(payload) {
  return jwt.sign(payload, env.jwt.accessSecret, {
    algorithm: 'HS256',
    expiresIn: env.jwt.accessExpiresIn,
  });
}

export function signRefreshToken(payload) {
  return jwt.sign(payload, env.jwt.refreshSecret, {
    algorithm: 'HS256',
    expiresIn: env.jwt.refreshExpiresIn,
  });
}

export function verifyAccessToken(token) {
  return jwt.verify(token, env.jwt.accessSecret, { algorithms: ['HS256'] });
}

export function verifyRefreshToken(token) {
  return jwt.verify(token, env.jwt.refreshSecret, { algorithms: ['HS256'] });
}

export function generateCsrfToken() {
  return crypto.randomBytes(24).toString('hex');
}

function baseCookieOptions() {
  return {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: env.cookie.sameSite,
    path: '/',
  };
}

export function setAuthCookies(res, { accessToken, refreshToken }) {
  const csrfToken = generateCsrfToken();
  const accessMaxAge = parseDurationMs(env.jwt.accessExpiresIn, 30 * 60 * 1000);
  const refreshMaxAge = parseDurationMs(env.jwt.refreshExpiresIn, 7 * 24 * 60 * 60 * 1000);
  res.cookie(ACCESS_COOKIE, accessToken, {
    ...baseCookieOptions(),
    maxAge: accessMaxAge,
  });
  res.cookie(REFRESH_COOKIE, refreshToken, {
    ...baseCookieOptions(),
    path: '/api/v1/auth',
    maxAge: refreshMaxAge,
  });
  res.cookie(CSRF_COOKIE, csrfToken, {
    httpOnly: false,
    secure: env.isProduction,
    sameSite: env.cookie.sameSite,
    path: '/',
    maxAge: refreshMaxAge,
  });
  return csrfToken;
}

export function clearAuthCookies(res) {
  const opts = baseCookieOptions();
  res.clearCookie(ACCESS_COOKIE, opts);
  res.clearCookie(REFRESH_COOKIE, { ...opts, path: '/api/v1/auth' });
  res.clearCookie(CSRF_COOKIE, {
    httpOnly: false,
    secure: env.isProduction,
    sameSite: env.cookie.sameSite,
    path: '/',
  });
}
