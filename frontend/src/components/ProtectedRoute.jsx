import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext.jsx';
import { Button, ButtonLink, LoadingSkeleton } from './ui/UIKit.jsx';

export function ProtectedRoute({ children, allowedRoles = null }) {
  const { loading, isAuthenticated, hasRole, isStaff } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-6 py-16">
        <LoadingSkeleton rows={5} />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />;
  }

  if (allowedRoles && allowedRoles.length > 0 && !hasRole(...allowedRoles)) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center px-6 py-24 text-center">
        <p className="text-xs font-medium tracking-[0.2em] text-bronze-text uppercase">
          403 Forbidden
        </p>
        <h1 className="mt-3 font-serif text-4xl font-semibold text-ink">
          Bạn không có quyền truy cập
        </h1>
        <p className="mt-3 text-sm text-muted-strong">
          Tài khoản hiện tại không được phân quyền cho chức năng này. Vui lòng quay lại trang phù
          hợp với vai trò của bạn.
        </p>
        <div className="mt-6 flex gap-3">
          <Button onClick={() => window.history.back()} variant="secondary">
            Quay lại
          </Button>
          <ButtonLink to={isStaff ? '/admin' : '/'}>Về trang chủ</ButtonLink>
        </div>
      </div>
    );
  }

  return children;
}
