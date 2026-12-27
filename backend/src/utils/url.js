/**
 * Validates that a banner/redirect linkUrl is a safe internal application path
 * (starts with single '/', rejects protocol-relative '//', backslashes, schemes, and control chars).
 */
export function isSafeInternalPath(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 255) return false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return false;
  }
  return /^\/(?![/\\])/.test(trimmed);
}
