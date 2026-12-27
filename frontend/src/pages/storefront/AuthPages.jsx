import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { useToast } from '../../contexts/ToastContext.jsx';
import { Button, Input } from '../../components/ui/UIKit.jsx';
import { isSafeInternalPath, STAFF_ROLES } from '../../utils/constants.js';

function sanitizeIntendedPath(raw) {
  if (!isSafeInternalPath(raw)) return null;
  const trimmed = raw.trim();
  if (
    trimmed === '/login' ||
    trimmed === '/register' ||
    trimmed.startsWith('/login?') ||
    trimmed.startsWith('/register?')
  ) {
    return null;
  }
  return trimmed;
}

export function LoginPage() {
  const { login, isAuthenticated, isStaff, loading: authLoading } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const intended = sanitizeIntendedPath(location.state?.from);

  if (!authLoading && isAuthenticated) {
    return <Navigate to={isStaff ? '/admin' : '/'} replace />;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const user = await login(email.trim(), password);
      toast.success(`Chào mừng ${user.fullName || user.email} quay trở lại!`);
      const roles = user.roles || [];
      const userIsStaff = roles.some((r) => STAFF_ROLES.includes(r));
      const intendedAllowed =
        intended &&
        ((userIsStaff && intended.startsWith('/admin')) ||
          (!userIsStaff && !intended.startsWith('/admin')));
      if (intendedAllowed) {
        navigate(intended, { replace: true });
      } else if (userIsStaff) {
        navigate('/admin', { replace: true });
      } else {
        navigate('/', { replace: true });
      }
    } catch (err) {
      setError(err.message || 'Email hoặc mật khẩu không chính xác.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6 sm:py-16">
      <div className="lux-editorial-shadow border border-border border-t-2 border-t-bronze bg-canvas p-7 sm:p-9">
        <p className="text-center text-[11px] font-medium tracking-[0.24em] text-bronze-text uppercase">
          Thành viên LUCID
        </p>
        <h1 className="mt-2 text-center font-serif text-4xl font-semibold text-ink">Đăng nhập</h1>

        <form onSubmit={handleSubmit} className="mt-7 space-y-5">
          {error && (
            <div
              role="alert"
              className="border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-800"
            >
              {error}
            </div>
          )}

          <Input
            label="Email"
            type="email"
            required
            autoComplete="email"
            placeholder="email@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />

          <div className="relative">
            <Input
              label="Mật khẩu"
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="current-password"
              placeholder="Nhập mật khẩu..."
              className="pr-11"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              className="absolute right-2.5 bottom-1.5 flex h-8 w-8 items-center justify-center text-muted hover:text-ink"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>

          <Button type="submit" size="lg" className="w-full" loading={loading}>
            Đăng nhập
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-muted-strong">
          Chưa có tài khoản?{' '}
          <Link to="/register" className="font-medium text-ink underline hover:text-bronze-text">
            Đăng ký ngay
          </Link>
        </p>
      </div>
    </div>
  );
}

export function RegisterPage() {
  const { register, isAuthenticated, isStaff, loading: authLoading } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  if (!authLoading && isAuthenticated) {
    return <Navigate to={isStaff ? '/admin' : '/'} replace />;
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (form.password.length < 8 || form.password.length > 128) {
      setError('Mật khẩu cần từ 8 đến 128 ký tự.');
      return;
    }
    if (form.password !== form.confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }
    setLoading(true);
    try {
      await register({
        fullName: form.fullName.trim(),
        email: form.email.trim(),
        phone: form.phone.trim() || null,
        password: form.password,
      });
      toast.success('Đăng ký tài khoản khách hàng thành công!');
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message || 'Đăng ký không thành công.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-12 sm:px-6 sm:py-16">
      <div className="lux-editorial-shadow border border-border border-t-2 border-t-bronze bg-canvas p-7 sm:p-9">
        <p className="text-center text-[11px] font-medium tracking-[0.24em] text-bronze-text uppercase">
          Khách hàng mới
        </p>
        <h1 className="mt-2 text-center font-serif text-4xl font-semibold text-ink">
          Tạo tài khoản
        </h1>

        <form onSubmit={handleSubmit} className="mt-7 space-y-4">
          {error && (
            <div
              role="alert"
              className="border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-800"
            >
              {error}
            </div>
          )}

          <Input
            label="Họ và tên"
            required
            value={form.fullName}
            onChange={(e) => setForm({ ...form, fullName: e.target.value })}
          />
          <Input
            label="Email"
            type="email"
            required
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
          <Input
            label="Số điện thoại"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
          />
          <Input
            label="Mật khẩu"
            type="password"
            required
            hint="Từ 8 đến 128 ký tự, hỗ trợ Unicode"
            minLength={8}
            maxLength={128}
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
          <Input
            label="Xác nhận mật khẩu"
            type="password"
            required
            value={form.confirmPassword}
            onChange={(e) => setForm({ ...form, confirmPassword: e.target.value })}
          />

          <Button type="submit" size="lg" className="w-full" loading={loading}>
            Đăng ký tài khoản
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-muted-strong">
          Đã có tài khoản?{' '}
          <Link to="/login" className="font-medium text-ink underline hover:text-bronze-text">
            Đăng nhập
          </Link>
        </p>
      </div>
    </div>
  );
}
