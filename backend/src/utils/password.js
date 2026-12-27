import { createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import { AppError } from './errors.js';

// Versioned prehash keeps every UTF-8 byte while retaining bcrypt's salted cost 12.
// Domain separation prevents this representation being confused with raw passwords.
const PREFIX = 'lucid-sha256-bcrypt-v1:';
const prehash = (password) =>
  createHash('sha256').update('LUCID password v1\0').update(password, 'utf8').digest('base64');

export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    throw AppError.badRequest(
      'INVALID_PASSWORD',
      'Mật khẩu phải có từ 8 đến 128 ký tự, hỗ trợ Unicode.'
    );
  }
  return PREFIX + (await bcrypt.hash(prehash(password), 12));
}

export async function verifyPassword(password, hash) {
  if (hash.startsWith(PREFIX)) return bcrypt.compare(prehash(password), hash.slice(PREFIX.length));
  // Legacy hashes cannot prove bytes beyond 72. Never authenticate an ambiguous suffix.
  if (Buffer.byteLength(password, 'utf8') > 72) {
    throw AppError.badRequest(
      'LEGACY_PASSWORD_RECOVERY_REQUIRED',
      'Mật khẩu dùng định dạng cũ vượt 72 byte UTF-8. Vui lòng liên hệ quản trị để khôi phục an toàn; hệ thống không tự cắt mật khẩu.'
    );
  }
  return bcrypt.compare(password, hash);
}
