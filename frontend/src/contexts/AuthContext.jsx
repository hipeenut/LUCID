import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  api,
  setCsrfToken,
  setSessionExpiredHandler,
  restoreSession,
} from '../services/apiClient.js';
import { STAFF_ROLES } from '../utils/constants.js';

const AuthContext = createContext(null);

function sanitizeUser(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const src = raw.user && typeof raw.user === 'object' ? raw.user : raw;
  const clean = { ...src };
  delete clean.accessToken;
  delete clean.csrfToken;
  return clean;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const me = await restoreSession();
      setUser(sanitizeUser(me));
      return sanitizeUser(me);
    } catch {
      setUser(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    setSessionExpiredHandler(() => {
      setCsrfToken(null);
      setUser(null);
    });
    return () => setSessionExpiredHandler(null);
  }, []);

  const login = useCallback(async (email, password) => {
    const data = await api.post('/auth/login', { email, password });
    if (data?.csrfToken) setCsrfToken(data.csrfToken);
    const clean = sanitizeUser(data);
    setUser(clean);
    return clean;
  }, []);

  const register = useCallback(async (payload) => {
    const data = await api.post('/auth/register', payload);
    if (data?.csrfToken) setCsrfToken(data.csrfToken);
    const clean = sanitizeUser(data);
    setUser(clean);
    return clean;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/logout', {});
    } catch {
      // Clear local session state even if server tokens already expired
    } finally {
      setCsrfToken(null);
      setUser(null);
    }
  }, []);

  const roles = useMemo(() => user?.roles || [], [user]);
  const hasRole = useCallback((...allowed) => roles.some((r) => allowed.includes(r)), [roles]);
  const isStaff = useMemo(() => roles.some((r) => STAFF_ROLES.includes(r)), [roles]);
  const isCustomer = useMemo(() => roles.includes('CUSTOMER'), [roles]);

  const value = useMemo(
    () => ({
      user,
      roles,
      loading,
      isAuthenticated: Boolean(user),
      isStaff,
      isCustomer,
      hasRole,
      login,
      register,
      logout,
      refreshUser,
    }),
    [user, roles, loading, isStaff, isCustomer, hasRole, login, register, logout, refreshUser]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
