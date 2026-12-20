export function getApiBaseUrl(customEnv = import.meta.env) {
  const configured = customEnv?.VITE_API_BASE_URL;
  if (typeof configured === 'string' && configured.trim().length > 0) {
    return configured.trim().replace(/\/+$/, '');
  }
  return '/api/v1';
}

let inMemoryCsrfToken = null;
let refreshPromise = null;
let refreshRejected = false;
let sessionExpiredHandler = null;

export function setSessionExpiredHandler(handler) {
  sessionExpiredHandler = typeof handler === 'function' ? handler : null;
}

export function setCsrfToken(token) {
  inMemoryCsrfToken = token || null;
  if (token) refreshRejected = false;
}

export function readCsrfCookie() {
  if (typeof document === 'undefined') return inMemoryCsrfToken;
  const match = document.cookie
    .split('; ')
    .find((row) => row.startsWith('lucid_csrf_token='));
  if (match) {
    const raw = match.slice(match.indexOf('=') + 1);
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return inMemoryCsrfToken;
}

export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message || 'Đã xảy ra lỗi khi gọi máy chủ.');
    this.name = 'ApiError';
    this.status = status;
    this.code = code || 'API_ERROR';
    this.details = details;
  }
}

async function tryRefreshSession() {
  if (refreshPromise) return refreshPromise;
  if (refreshRejected) return false;
  refreshPromise = (async () => {
    try {
      const res = await fetch(`${getApiBaseUrl()}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: {
          Accept: 'application/json',
          ...(readCsrfCookie() ? { 'X-CSRF-Token': readCsrfCookie() } : {}),
        },
      });
      if (!res.ok) {
        if (res.status === 401 || res.status === 403) refreshRejected = true;
        return false;
      }
      const body = await res.json().catch(() => null);
      if (body?.csrfToken) setCsrfToken(body.csrfToken);
      return true;
    } catch {
      return false;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

export async function apiRequest(
  path,
  { method = 'GET', body, headers = {}, query, signal, skipAuthRefresh = false } = {}
) {
  let url = `${getApiBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`;
  if (query && typeof query === 'object') {
    const searchParams = new URLSearchParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null && v !== '') {
        searchParams.set(k, String(v));
      }
    }
    const qs = searchParams.toString();
    if (qs) url += `${url.includes('?') ? '&' : '?'}${qs}`;
  }

  const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(method.toUpperCase());
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

  const finalHeaders = {
    Accept: 'application/json',
    ...(!isFormData && body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(isMutation && readCsrfCookie() ? { 'X-CSRF-Token': readCsrfCookie() } : {}),
    ...headers,
  };

  let response;
  try {
    response = await fetch(url, {
      method, signal,
      credentials: 'include',
      headers: finalHeaders,
      body: body === undefined ? undefined : isFormData ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Lỗi mạng. Vui lòng thử lại !');
  }

  const isAuthBypassPath =
    path.includes('/auth/login') ||
    path.includes('/auth/refresh') ||
    path.includes('/auth/register') ||
    path.includes('/auth/logout') ||
    path.includes('/auth/change-password');

  if (response.status === 401 && !skipAuthRefresh && !isAuthBypassPath) {
    const refreshed = await tryRefreshSession();
    if (refreshed) {
      return apiRequest(path, { method, body, headers, query, signal, skipAuthRefresh: true });
    }
    setCsrfToken(null);
    sessionExpiredHandler?.('SESSION_EXPIRED');
  }

  if (response.status === 204) return null;

  const payload = await response.json().catch(() => null);
  if (payload?.csrfToken) {
    setCsrfToken(payload.csrfToken);
  }

  if (!response.ok) {
    if (
      !isAuthBypassPath &&
      !path.includes('/auth/session') &&
      ((response.status === 403 && payload?.code === 'ACCOUNT_LOCKED') ||
        (response.status === 401 && skipAuthRefresh))
    ) {
      setCsrfToken(null);
      sessionExpiredHandler?.(payload?.code || 'SESSION_EXPIRED');
    }
    const fallbackMessage =
      response.status === 413
        ? 'Dung lượng tệp tải lên vượt quá giới hạn máy chủ (4.5 MB). Vui lòng chọn ảnh nhẹ hơn hoặc định dạng WebP/JPEG.'
        : response.status >= 502 && response.status <= 504
          ? 'Máy chủ tạm thời quá tải hoặc không phản hồi. Vui lòng thử lại sau giây lát.'
          : 'Thao tác không thành công.';
    throw new ApiError(
      response.status,
      payload?.code || `HTTP_${response.status}`,
      payload?.message || fallbackMessage,
      payload?.details || null
    );
  }

  return payload;
}

export const api = {
  get: (path, opts) => apiRequest(path, { ...opts, method: 'GET' }),
  post: (path, body, opts) => apiRequest(path, { ...opts, method: 'POST', body }),
  patch: (path, body, opts) => apiRequest(path, { ...opts, method: 'PATCH', body }),
  put: (path, body, opts) => apiRequest(path, { ...opts, method: 'PUT', body }),
  delete: (path, opts) => apiRequest(path, { ...opts, method: 'DELETE' }),
};

export async function fetchApiStatus(endpoint) {
  const url = `${getApiBaseUrl()}${endpoint}`;
  try {
    const response = await fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'application/json' },
    });
    const payload = await response.json().catch(() => null);
    return {
      ok: response.ok,
      status: response.status,
      data: payload,
    };
  } catch {
    return {
      ok: false,
      status: 0,
      data: {
        code: 'NETWORK_ERROR',
        message: 'Lỗi mạng. Vui lòng thử lại !',
      },
    };
  }
}

// The public session probe stays 200 for visitors. Refresh once only when a CSRF
// cookie signals a prior session, keeping the initial auth loading state intact.
export async function restoreSession() {
  let session = await api.get('/auth/session', { skipAuthRefresh: true });
  if (!session?.authenticated && readCsrfCookie() && await tryRefreshSession()) {
    session = await api.get('/auth/session', { skipAuthRefresh: true });
  }
  return session?.authenticated ? session.user : null;
}
