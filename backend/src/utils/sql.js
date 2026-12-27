import crypto from 'node:crypto';
import { AppError } from './errors.js';

export const DOC_CODE_CONSTRAINTS = Object.freeze({
  ORDER: 'orders_order_code_key',
  RETURN: 'returns_return_code_key',
  STOCK_RECEIPT: 'stock_receipts_receipt_code_key',
  STOCK_ISSUE: 'stock_issues_issue_code_key',
  STOCK_CHECK: 'stock_checks_check_code_key',
});

export const DEFAULT_DOC_CODE_MAX_ATTEMPTS = 5;

/** Escape SQL LIKE/ILIKE wildcard characters using backslash escape. */
export function escapeLike(value) {
  return String(value ?? '').replace(/[\\%_]/g, '\\$&');
}

/** Exact BIGINT string comparator (ascending) without JS Number precision loss. */
export function compareBigIntAsc(a, b) {
  const ba = BigInt(a);
  const bb = BigInt(b);
  return ba < bb ? -1 : ba > bb ? 1 : 0;
}

/** Format YYYYMMDD in Asia/Ho_Chi_Minh timezone. */
export function getHoChiMinhYmd(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value || '2026';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}${m}${d}`;
}

/** Cryptographically random document code using Asia/Ho_Chi_Minh date. */
export function generateDocCode(prefix) {
  const ymd = getHoChiMinhYmd();
  const rand = crypto.randomBytes(4).toString('hex').toUpperCase();
  return `${prefix}-${ymd}-${rand}`;
}

/**
 * Bounded SAVEPOINT-protected INSERT retry strictly for PostgreSQL 23505 collisions
 * on a specific document-code UNIQUE constraint.
 *
 * Never retries unrelated UNIQUE constraints (e.g. idempotency keys or source_return_id)
 * or non-23505 errors, preserving outer transaction locks and preventing duplicate side effects.
 */
export async function insertWithDocCodeRetry(
  client,
  { constraintName, generateCode, insertFn, maxAttempts = DEFAULT_DOC_CODE_MAX_ATTEMPTS }
) {
  const attemptsLimit = Math.max(
    1,
    Math.min(10, Number(maxAttempts) || DEFAULT_DOC_CODE_MAX_ATTEMPTS)
  );
  for (let attempt = 1; attempt <= attemptsLimit; attempt += 1) {
    const savepoint = `sp_doc_code_${attempt}`;
    const code = generateCode(attempt);
    await client.query(`SAVEPOINT ${savepoint}`);
    try {
      const result = await insertFn(code);
      await client.query(`RELEASE SAVEPOINT ${savepoint}`);
      return { result, code, attempts: attempt };
    } catch (err) {
      if (err?.code === '23505' && err?.constraint === constraintName) {
        await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        await client.query(`RELEASE SAVEPOINT ${savepoint}`);
        if (attempt < attemptsLimit) {
          continue;
        }
        throw AppError.conflict(
          'DOC_CODE_GENERATION_FAILED',
          'Không thể tạo mã chứng từ duy nhất sau nhiều lần thử. Vui lòng thử lại.'
        );
      }
      try {
        await client.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        await client.query(`RELEASE SAVEPOINT ${savepoint}`);
      } catch {
        // Ignore cleanup failure if transaction/connection is already aborted
      }
      throw err;
    }
  }
  throw AppError.conflict(
    'DOC_CODE_GENERATION_FAILED',
    'Không thể tạo mã chứng từ duy nhất sau nhiều lần thử. Vui lòng thử lại.'
  );
}
