import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  api,
  readCsrfCookie,
  restoreSession,
  setCsrfToken,
  setSessionExpiredHandler,
} from '../src/services/apiClient.js';

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
afterEach(() => {
  vi.unstubAllGlobals();
  setCsrfToken(null);
  setSessionExpiredHandler(null);
});
describe('T32 session restoration & H-14/M-13 hardening', () => {
  it('restores an expired session without exposing a guest state', async () => {
    setCsrfToken('csrf');
    const user = { userId: '1', roles: ['ADMIN'] };
    const f = vi
      .fn()
      .mockResolvedValueOnce(json({ authenticated: false }))
      .mockResolvedValueOnce(json({ csrfToken: 'new' }))
      .mockResolvedValueOnce(json({ authenticated: true, user }));
    vi.stubGlobal('fetch', f);
    expect(await restoreSession()).toEqual(user);
    expect(f.mock.calls[1][1].headers['X-CSRF-Token']).toBe('csrf');
  });
  it('does not refresh visitors or an active session', async () => {
    const f = vi.fn().mockResolvedValue(json({ authenticated: false }));
    vi.stubGlobal('fetch', f);
    expect(await restoreSession()).toBe(null);
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('coalesces concurrent 401 responses and retries each request once', async () => {
    setCsrfToken('csrf');
    let refreshed = false;
    let refreshes = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (url.endsWith('/auth/refresh')) {
          refreshes++;
          await new Promise((resolve) => setTimeout(resolve, 10));
          refreshed = true;
          return json({ csrfToken: 'new' });
        }
        return refreshed ? json({ ok: true }) : json({ code: 'INVALID_TOKEN' }, 401);
      })
    );
    expect(await Promise.all([api.get('/users/me'), api.get('/cart'), api.get('/orders')])).toEqual(
      [{ ok: true }, { ok: true }, { ok: true }]
    );
    expect(refreshes).toBe(1);
  });
  it('stops after failed refresh when both tokens expire', async () => {
    setCsrfToken('csrf');
    const f = vi
      .fn()
      .mockResolvedValueOnce(json({ authenticated: false }))
      .mockResolvedValueOnce(json({}, 401));
    vi.stubGlobal('fetch', f);
    expect(await restoreSession()).toBe(null);
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('does not repeat a rejected refresh for a late protected request and permits a fresh login', async () => {
    setCsrfToken('old-session');
    let refreshCount = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        if (url.endsWith('/auth/refresh')) refreshCount++;
        return json({ code: 'INVALID_TOKEN' }, 401);
      })
    );
    await expect(api.get('/cart')).rejects.toMatchObject({ status: 401 });
    await expect(api.get('/orders')).rejects.toMatchObject({ status: 401 });
    expect(refreshCount).toBe(1);
    setCsrfToken('new-session');
    await expect(api.get('/orders')).rejects.toMatchObject({ status: 401 });
    expect(refreshCount).toBe(2);
  });
  it('H-14: invokes sessionExpiredHandler on mid-session 401 refresh failure and 403 ACCOUNT_LOCKED', async () => {
    const onExpired = vi.fn();
    setSessionExpiredHandler(onExpired);
    setCsrfToken('csrf');
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(json({ code: 'INVALID_TOKEN' }, 401))
        .mockResolvedValueOnce(json({ code: 'INVALID_REFRESH' }, 401))
    );
    await expect(api.get('/orders')).rejects.toThrow();
    expect(onExpired).toHaveBeenCalledWith('SESSION_EXPIRED');

    onExpired.mockClear();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(json({ code: 'ACCOUNT_LOCKED', message: 'Locked' }, 403))
    );
    await expect(api.get('/orders')).rejects.toThrow();
    expect(onExpired).toHaveBeenCalledWith('ACCOUNT_LOCKED');
  });
  it('M-13: skips refresh retry on /auth/change-password and safely parses CSRF cookies containing =', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(json({ code: 'INVALID_PASSWORD', message: 'Wrong password' }, 401));
    vi.stubGlobal('fetch', f);
    await expect(
      api.post('/auth/change-password', { currentPassword: 'bad', newPassword: 'newpassword123' })
    ).rejects.toThrow();
    expect(f).toHaveBeenCalledTimes(1);

    vi.stubGlobal('document', { cookie: 'other=1; lucid_csrf_token=abc%3Ddef==; tail=2' });
    expect(readCsrfCookie()).toBe('abc=def==');
  });
});
