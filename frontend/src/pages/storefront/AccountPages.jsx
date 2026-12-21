import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  User,
  MapPin,
  ShoppingBag,
  RotateCcw,
  Star,
  Plus,
  Trash2,
  Edit3,
  Gift,
  ArrowLeft,
  Ticket,
  BookmarkCheck,
} from 'lucide-react';
import { api } from '../../services/apiClient.js';
import { useCart } from '../../contexts/CartContext.jsx';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { useToast } from '../../contexts/ToastContext.jsx';
import {
  Button,
  ButtonLink,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  Modal,
  Pagination,
  Select,
  StatusBadge,
  Textarea,
} from '../../components/ui/UIKit.jsx';
import { formatDateTime, formatVnd, getStatusMeta } from '../../utils/format.js';

const RETURN_CONDITION_LABELS = {
  GOOD: 'Đạt yêu cầu (nhập lại kho)',
  DEFECTIVE_STORE: 'Lỗi từ cửa hàng (không nhập lại kho)',
  DAMAGED_BY_CUSTOMER: 'Hư hại từ phía khách (không nhập lại kho)',
};

const ACCOUNT_LINKS = [
  { to: '/account', label: 'Hồ sơ & Mật khẩu', icon: User, end: true },
  { to: '/account/membership', label: 'Hạng thành viên', icon: Gift },
  { to: '/account/addresses', label: 'Sổ địa chỉ', icon: MapPin },
  { to: '/account/vouchers', label: 'Voucher đã lưu', icon: Ticket },
  { to: '/account/orders', label: 'Đơn hàng của tôi', icon: ShoppingBag },
  { to: '/account/returns', label: 'Đổi trả & Hoàn tiền', icon: RotateCcw },
  { to: '/account/reviews', label: 'Đánh giá sản phẩm', icon: Star },
];

export function AccountLayout() {
  const { user } = useAuth();
  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="border-b border-border pb-5">
        <p className="text-[11px] font-medium tracking-[0.22em] text-bronze-text uppercase">Tài khoản khách hàng</p>
        <h1 className="mt-1 font-serif text-4xl font-semibold text-ink">
          Xin chào, {user?.fullName || user?.full_name || user?.email}
        </h1>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        <aside className="lg:col-span-3">
          <nav
            aria-label="Menu tài khoản"
            className="no-scrollbar lux-editorial-shadow flex flex-row gap-1 overflow-x-auto border border-border bg-canvas p-2 lg:sticky lg:top-24 lg:flex-col"
          >
            {ACCOUNT_LINKS.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `flex shrink-0 items-center gap-2.5 px-3.5 py-2.5 text-xs font-medium transition-all duration-200 ${
                      isActive
                        ? 'border-b-2 border-bronze bg-cream/80 font-semibold text-ink lg:border-b-0 lg:border-l-2'
                        : 'border-b-2 border-transparent text-ink/80 hover:bg-cream/50 hover:text-ink lg:border-b-0 lg:border-l-2'
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0 text-bronze-text" aria-hidden="true" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>
        </aside>

        <div className="min-w-0 lg:col-span-9">
          <Outlet />
        </div>
      </div>
    </div>
  );
}

// ==================== SF-12: PROFILE & CHANGE PASSWORD ====================
export function AccountProfilePage() {
  const { user, refreshUser } = useAuth();
  const location = useLocation();
  const isAdminRoute = location.pathname.startsWith('/admin');
  const toast = useToast();
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [saving, setSaving] = useState(false);

  const [pwd, setPwd] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [changingPwd, setChangingPwd] = useState(false);

  useEffect(() => {
    setFullName(user?.fullName || '');
    setPhone(user?.phone || '');
  }, [user]);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.patch('/users/me', { fullName: fullName.trim(), phone: phone.trim() || null });
      await refreshUser();
      toast.success('Đã cập nhật thông tin hồ sơ.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (pwd.newPassword.length < 8 || pwd.newPassword.length > 128) {
      toast.error('Mật khẩu mới cần từ 8 đến 128 ký tự.');
      return;
    }
    if (pwd.newPassword !== pwd.confirmPassword) {
      toast.error('Mật khẩu xác nhận không khớp.');
      return;
    }
    setChangingPwd(true);
    try {
      await api.post('/auth/change-password', {
        currentPassword: pwd.currentPassword,
        newPassword: pwd.newPassword,
      });
      setPwd({ currentPassword: '', newPassword: '', confirmPassword: '' });
      toast.success('Đổi mật khẩu thành công. Các phiên đăng nhập cũ đã được thu hồi.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setChangingPwd(false);
    }
  };

  return (
    <div className="space-y-8">
      {isAdminRoute && (
        <div className="border-b border-border pb-4">
          <p className="text-[11px] font-medium tracking-[0.22em] text-bronze-text uppercase">Tài khoản nội bộ</p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-ink">Hồ sơ &amp; Đổi mật khẩu</h1>
        </div>
      )}
      <section className="border border-border bg-canvas p-6">
        <h2 className="font-serif text-2xl font-semibold text-ink">Thông tin cá nhân</h2>
        <form onSubmit={handleSaveProfile} className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input label="Email đăng nhập" value={user?.email || ''} disabled />
          <Input label="Họ và tên" required value={fullName} onChange={(e) => setFullName(e.target.value)} />
          <Input label="Số điện thoại" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <div className="sm:col-span-2 flex justify-end">
            <Button type="submit" loading={saving}>
              Lưu thay đổi
            </Button>
          </div>
        </form>
      </section>

      <section className="border border-border bg-canvas p-6">
        <h2 className="font-serif text-2xl font-semibold text-ink">Đổi mật khẩu</h2>
        <form onSubmit={handleChangePassword} className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Input
            label="Mật khẩu hiện tại"
            type="password"
            required
            value={pwd.currentPassword}
            onChange={(e) => setPwd({ ...pwd, currentPassword: e.target.value })}
          />
          <Input
            label="Mật khẩu mới"
            type="password"
            required
            value={pwd.newPassword}
            onChange={(e) => setPwd({ ...pwd, newPassword: e.target.value })}
          />
          <Input
            label="Xác nhận mật khẩu mới"
            type="password"
            required
            value={pwd.confirmPassword}
            onChange={(e) => setPwd({ ...pwd, confirmPassword: e.target.value })}
          />
          <div className="sm:col-span-3 flex justify-end">
            <Button type="submit" variant="secondary" loading={changingPwd}>
              Cập nhật mật khẩu
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}

// ==================== SF-13: ADDRESSES CRUD ====================
export function AccountAddressesPage() {
  const toast = useToast();
  const [addresses, setAddresses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [form, setForm] = useState({
    recipientName: '',
    phone: '',
    province: '',
    district: '',
    ward: '',
    streetAddress: '',
    isDefault: false,
  });

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.get('/addresses');
      setAddresses(res?.data || []);
    } catch (err) {
      setLoadError(err.message || 'Không thể tải danh sách địa chỉ.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const openCreate = () => {
    setEditing(null);
    setForm({
      recipientName: '',
      phone: '',
      province: 'TP. Hồ Chí Minh',
      district: '',
      ward: '',
      streetAddress: '',
      isDefault: addresses.length === 0,
    });
    setModalOpen(true);
  };

  const openEdit = (addr) => {
    setEditing(addr);
    setForm({
      recipientName: addr.recipientName,
      phone: addr.phone,
      province: addr.province,
      district: addr.district,
      ward: addr.ward,
      streetAddress: addr.streetAddress,
      isDefault: addr.isDefault,
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.patch(`/addresses/${editing.addressId}`, form);
        toast.success('Đã cập nhật địa chỉ.');
      } else {
        await api.post('/addresses', form);
        toast.success('Đã thêm địa chỉ mới.');
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTargetId) return;
    setDeleting(true);
    try {
      await api.delete(`/addresses/${deleteTargetId}`);
      toast.success('Đã xóa địa chỉ.');
      setDeleteTargetId(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between border-b border-border pb-4">
        <h2 className="font-serif text-2xl font-semibold text-ink">Sổ địa chỉ giao hàng</h2>
        <Button size="sm" onClick={openCreate}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Thêm địa chỉ
        </Button>
      </div>

      <div className="mt-6">
        {loading ? (
          <LoadingSkeleton rows={3} />
        ) : loadError ? (
          <ErrorState message={loadError} onRetry={load} />
        ) : addresses.length === 0 ? (
          <EmptyState
            title="Chưa có địa chỉ giao hàng"
            description="Thêm địa chỉ để thanh toán COD nhanh hơn."
            action={<Button onClick={openCreate}>Thêm địa chỉ đầu tiên</Button>}
          />
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {addresses.map((a) => (
              <div key={a.addressId} className="flex flex-col justify-between border border-border bg-canvas p-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-medium text-ink">{a.recipientName}</p>
                    {a.isDefault && (
                      <span className="border border-bronze bg-cream px-2 py-0.5 text-[10px] font-medium text-bronze-text uppercase">
                        Mặc định
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted-strong">{a.phone}</p>
                  <p className="mt-2 text-sm text-muted-strong">
                    {a.streetAddress}, {a.ward}, {a.district}, {a.province}
                  </p>
                </div>
                <div className="mt-4 flex gap-2 border-t border-border pt-3">
                  <Button variant="subtle" size="xs" onClick={() => openEdit(a)}>
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    Sửa
                  </Button>
                  <Button variant="ghost" size="xs" onClick={() => setDeleteTargetId(a.addressId)}>
                    <Trash2 className="h-3.5 w-3.5 text-red-700" aria-hidden="true" />
                    Xóa
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTargetId)}
        onClose={() => setDeleteTargetId(null)}
        onConfirm={confirmDelete}
        title="Xác nhận xóa địa chỉ"
        description="Địa chỉ giao hàng này sẽ bị xóa khỏi sổ địa chỉ của bạn. Các đơn hàng đã đặt trước đó không bị ảnh hưởng."
        confirmLabel="Xóa địa chỉ"
        danger
        loading={deleting}
      />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Chỉnh sửa địa chỉ' : 'Thêm địa chỉ giao hàng'}
      >
        <form onSubmit={handleSave} className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Người nhận"
            required
            value={form.recipientName}
            onChange={(e) => setForm({ ...form, recipientName: e.target.value })}
          />
          <Input
            label="Số điện thoại"
            required
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
          />
          <Input
            label="Tỉnh / Thành phố"
            required
            value={form.province}
            onChange={(e) => setForm({ ...form, province: e.target.value })}
          />
          <Input
            label="Quận / Huyện"
            required
            value={form.district}
            onChange={(e) => setForm({ ...form, district: e.target.value })}
          />
          <Input
            label="Phường / Xã"
            required
            value={form.ward}
            onChange={(e) => setForm({ ...form, ward: e.target.value })}
          />
          <Input
            label="Số nhà, tên đường"
            required
            value={form.streetAddress}
            onChange={(e) => setForm({ ...form, streetAddress: e.target.value })}
          />
          <label className="sm:col-span-2 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.isDefault}
              onChange={(e) => setForm({ ...form, isDefault: e.target.checked })}
              className="accent-ink"
            />
            Đặt làm địa chỉ giao hàng mặc định
          </label>
          <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" loading={saving}>
              Lưu địa chỉ
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// ==================== SF-14: ORDER HISTORY ====================
export function AccountOrdersPage() {
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const [orders, setOrders] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [pendingCapacity, setPendingCapacity] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, cap] = await Promise.all([
        api.get('/orders', { query: { status: statusFilter, page, limit: 10 } }),
        api.get('/orders/pending-capacity').catch(() => null),
      ]);
      setOrders(res?.data || []);
      setPagination(res?.pagination || null);
      if (cap) setPendingCapacity(cap);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, page]);

  useEffect(() => {
    load();
  }, [load]);

  const STATUS_TABS = [
    { value: '', label: 'Tất cả' },
    { value: 'PENDING', label: 'Chờ xác nhận' },
    { value: 'CONFIRMED', label: 'Đã xác nhận' },
    { value: 'PACKING', label: 'Đang đóng gói' },
    { value: 'SHIPPING', label: 'Đang giao' },
    { value: 'DELIVERED', label: 'Đã giao' },
    { value: 'COMPLETED', label: 'Hoàn thành' },
    { value: 'CANCELLED', label: 'Đã hủy' },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className="font-serif text-2xl font-semibold text-ink">Lịch sử đơn hàng</h2>
        {pendingCapacity && (
          <p className={`text-xs font-medium tabular-nums ${pendingCapacity.pendingOrderCount >= pendingCapacity.pendingOrderLimit ? 'text-red-700' : 'text-muted-strong'}`}>
            Đơn chờ xác nhận: <strong>{pendingCapacity.pendingOrderCount}/{pendingCapacity.pendingOrderLimit}</strong>
          </p>
        )}
      </div>

      <div className="mt-4 flex flex-wrap gap-2 border-b border-border pb-4">
        {STATUS_TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            onClick={() => {
              setStatusFilter(t.value);
              setPage(1);
            }}
            className={`px-3 py-1.5 text-xs font-medium transition-colors ${
              statusFilter === t.value
                ? 'bg-ink text-canvas'
                : 'border border-border bg-canvas text-ink hover:border-ink'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {loading ? (
          <LoadingSkeleton rows={4} />
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : orders.length === 0 ? (
          <EmptyState
            title="Chưa có đơn hàng nào"
            description="Đơn hàng của bạn sẽ hiển thị tại đây ngay sau khi đặt hàng COD."
            action={<ButtonLink to="/products">Mua sắm ngay</ButtonLink>}
          />
        ) : (
          <div className="space-y-4">
            {orders.map((o) => (
              <Link
                key={o.order_id}
                to={`/account/orders/${o.order_id}`}
                className="block border border-border bg-canvas p-5 transition-colors hover:border-ink"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-sm font-semibold text-ink">{o.order_code}</span>
                    <span className="ml-3 text-xs text-muted-strong">{formatDateTime(o.created_at)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={o.status} />
                    <StatusBadge status={o.payment_status} kind="payment" />
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="text-muted-strong">{o.total_quantity} sản phẩm</span>
                  <span className="font-semibold text-ink tabular-nums">
                    Tổng COD: {formatVnd(o.total_amount)}
                  </span>
                </div>
              </Link>
            ))}
            <Pagination pagination={pagination} onPageChange={setPage} />
          </div>
        )}
      </div>
    </div>
  );
}

// ==================== SF-15: ORDER DETAIL + TIMELINE + SELF CANCEL ====================
export function AccountOrderDetailPage() {
  const { addToCart } = useCart();
  const [buying, setBuying] = useState(false);
  async function buyAgain(variantId) {
    if (buying) return;
    setBuying(true);
    try {
      await addToCart(variantId, 1);
      toast.success('Đã thêm một sản phẩm vào giỏ theo giá hiện tại.');
    } catch (err) { toast.error(err.message); }
    finally { setBuying(false); }
  }
  const { orderId } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [nowTs] = useState(() => Date.now());

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.get(`/orders/${orderId}`);
      setOrder(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCancel = async (reason) => {
    setCancelling(true);
    try {
      await api.post(`/orders/${orderId}/cancel`, { reason });
      toast.success('Đã hủy đơn hàng và giải phóng tồn giữ thành công.');
      setCancelOpen(false);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCancelling(false);
    }
  };

  if (loading) return <LoadingSkeleton rows={5} />;
  if (error || !order) return <ErrorState message={error || 'Không tìm thấy đơn hàng.'} onRetry={load} />;

  const isReplacementOrder = Boolean(order.replacement_for_order_id);
  const canCustomerCancel = ['PENDING', 'CONFIRMED'].includes(order.status) && !isReplacementOrder;
  const deliveredTime = order.delivered_at ? new Date(order.delivered_at).getTime() : null;
  const withinSevenDays = deliveredTime ? nowTs - deliveredTime <= 7 * 24 * 60 * 60 * 1000 : true;
  const canReviewOrder = ['DELIVERED', 'COMPLETED'].includes(order.status);
  const canRequestReturn = canReviewOrder && withinSevenDays;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <Link to="/account/orders" className="inline-flex items-center gap-1 text-xs text-muted-strong hover:text-ink">
            <ArrowLeft className="h-3.5 w-3.5" />
            Quay lại danh sách đơn hàng
          </Link>
          <h2 className="mt-1 font-serif text-3xl font-semibold text-ink">Đơn hàng {order.order_code}</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={order.status} />
          <StatusBadge status={order.payment_status} kind="payment" />
          {canCustomerCancel && (
            <Button variant="danger" size="sm" onClick={() => setCancelOpen(true)}>
              Hủy đơn hàng
            </Button>
          )}
          {canRequestReturn && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate(`/account/returns?orderId=${order.order_id}`)}
            >
              Yêu cầu đổi / trả
            </Button>
          )}
        </div>
      </div>

      {isReplacementOrder && ['PENDING', 'CONFIRMED'].includes(order.status) && (
        <p className="border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          Đây là đơn đổi hàng thay thế có khấu trừ tín dụng từ đơn gốc. Nếu cần hủy đơn này, vui lòng liên hệ bộ phận Đơn hàng để được hủy và hoàn lại tiền tín dụng đổi hàng đầy đủ.
        </p>
      )}

      {/* Shipping & Summary */}
      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
        <div className="border border-border bg-canvas p-5 text-sm">
          <p className="text-xs font-semibold tracking-wider text-muted uppercase">Thông tin nhận hàng</p>
          <p className="mt-2 font-medium text-ink">{order.recipient_name}</p>
          <p className="text-muted-strong">{order.recipient_phone}</p>
          <p className="mt-1 text-muted-strong">{order.shipping_address_snapshot}</p>
        </div>

        <div className="border border-border bg-cream/40 p-5 text-sm tabular-nums">
          <p className="text-xs font-semibold tracking-wider text-muted uppercase">Chi tiết thanh toán COD</p>
          <div className="mt-2 space-y-1.5">
            <div className="flex justify-between">
              <span className="text-muted-strong">Tạm tính</span>
              <span>{formatVnd(order.subtotal)}</span>
            </div>
            <div className="flex justify-between text-bronze-text">
              <span>Giảm giá trực tiếp + Voucher</span>
              <span>−{formatVnd(order.discount_amount)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-strong">Phí vận chuyển</span>
              <span>{formatVnd(Number(order.shipping_fee) - Number(order.shipping_discount))}</span>
            </div>
            {Number(order.exchange_credit_amount) > 0 && (
              <div className="flex justify-between text-emerald-800">
                <span>Khấu trừ đổi hàng</span>
                <span>−{formatVnd(order.exchange_credit_amount)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-border pt-2 font-semibold text-ink">
              <span>Tổng thanh toán</span>
              <span>{formatVnd(order.total_amount)}</span>
            </div>
          </div>
        </div>
      </div>

      {/* Items */}
      <div className="border border-border bg-canvas p-5">
        <h3 className="font-serif text-xl font-semibold text-ink">Sản phẩm trong đơn</h3>
        <div className="mt-4 divide-y divide-border">
          {(order.items || []).map((it) => (
            <div key={it.order_item_id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              {it.image_url_snapshot && <img width="64" height="80" loading="lazy" className="h-20 w-16 object-cover" src={it.image_url_snapshot} alt={it.product_name_snapshot} />}
              <div className="min-w-0 flex-1 basis-44 break-words">
                <p className="text-xs text-bronze-text">{it.brand_name_snapshot || (it.current_brand_name && it.current_brand_name + ' (tên hiện tại)')}</p>
                <p className="font-medium text-ink">
                  {it.is_gift && <Gift className="mr-1.5 inline h-4 w-4 text-bronze-text" />}
                  {it.product_name_snapshot}
                </p>
                <p className="text-xs text-muted-strong">
                  SKU: {it.sku_snapshot} • {it.color_name_snapshot} / {it.size_code_snapshot} × {it.quantity}
                </p>
                <p className="text-xs text-muted-strong">Đơn giá {formatVnd(it.unit_price)} · Giảm {formatVnd(it.discount_amount)}</p>
                {!it.is_available && <p className="mt-1 font-medium text-red-800">Ngừng bán</p>}
                {!it.is_gift && <Button variant="secondary" size="xs" className="mt-2" disabled={!it.is_available || buying} onClick={() => buyAgain(it.variant_id)}>Mua lại</Button>}
              </div>
              <div className="flex items-center gap-3">
                <span className="font-medium tabular-nums">
                  {it.is_gift ? 'Quà tặng (0 ₫)' : formatVnd(it.line_total)}
                </span>
                {canReviewOrder && !it.is_gift && !it.has_review && (
                  <ButtonLink to="/account/reviews" variant="subtle" size="xs">
                    Đánh giá
                  </ButtonLink>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {Array.isArray(order.returns) && order.returns.length > 0 && (
        <div className="border border-border bg-canvas p-5">
          <div className="flex items-center justify-between">
            <h3 className="font-serif text-xl font-semibold text-ink">Phiếu đổi trả liên kết ({order.returns.length})</h3>
            <Link to="/account/returns" className="text-xs font-medium text-bronze-text hover:underline">
              Theo dõi đổi trả →
            </Link>
          </div>
          <div className="mt-3 divide-y divide-border text-sm">
            {order.returns.map((ret) => (
              <div key={ret.return_id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <span className="font-mono font-medium">{ret.return_code}</span>
                  <span className="ml-2 text-xs text-muted-strong">{ret.reason}</span>
                  {ret.refunds?.map((refund,i)=><p className="mt-1 text-xs" key={i}>Hoàn tiền {formatVnd(refund.amount)} · <StatusBadge status={refund.status} /> {refund.refunded_at && formatDateTime(refund.refunded_at)}</p>)}
                </div>
                <StatusBadge status={ret.status} />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Status Timeline */}
      <div className="border border-border bg-canvas p-5">
        <h3 className="font-serif text-xl font-semibold text-ink">Lịch sử trạng thái</h3>
        <ol className="mt-4 space-y-3 border-l-2 border-border pl-4">
          {(order.statusHistory || []).map((h) => (
            <li key={h.history_id} className="text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={h.new_status} />
                <span className="text-xs text-muted-strong">{formatDateTime(h.created_at)}</span>
              </div>
              {h.reason && <p className="mt-1 text-xs text-muted-strong">{h.reason}</p>}
            </li>
          ))}
        </ol>
      </div>

      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        onConfirm={handleCancel}
        title="Xác nhận hủy đơn hàng"
        description="Đơn hàng chưa đóng gói có thể hủy ngay. Tồn giữ kho và lượt khuyến mãi sẽ được tự động hoàn lại."
        confirmLabel="Xác nhận hủy đơn"
        danger
        requireReason
        reasonLabel="Lý do hủy đơn"
        loading={cancelling}
      />
    </div>
  );
}

// ==================== SF-16: CUSTOMER RETURNS & EXCHANGE ====================
export function AccountReturnsPage() {
  const [searchParams] = useSearchParams();
  const toast = useToast();
  const [returns, setReturns] = useState([]);
  const [page,setPage]=useState(1);
  const [pagination,setPagination]=useState(null);
  const [deliveredOrders, setDeliveredOrders] = useState([]);
  const [catalogVariants, setCatalogVariants] = useState([]);
  const [exchangeSearch, setExchangeSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);

  const [selectedOrderId, setSelectedOrderId] = useState(searchParams.get('orderId') || '');
  const [loadedOrder, setLoadedOrder] = useState(null);
  const [reqType, setReqType] = useState('RETURN');
  const [reqReason, setReqReason] = useState('');
  const [selectedItems, setSelectedItems] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [returnDetail, setReturnDetail] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const orderDetail = String(loadedOrder?.order_id) === selectedOrderId ? loadedOrder : null;

  const selectReturnOrder = useCallback((orderId) => {
    setSelectedOrderId(orderId);
    setSelectedItems({});
  }, []);

  const openReturnDetail = async (returnId) => {
    setLoadingDetail(true);
    try {
      const d = await api.get(`/returns/${returnId}`);
      setReturnDetail(d);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLoadingDetail(false);
    }
  };

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [retRes, delRes, compRes] = await Promise.all([
        api.get('/returns', { query: { page, limit: 20 } }),
        api.get('/orders', { query: { status: 'DELIVERED', limit: 20 } }),
        api.get('/orders', { query: { status: 'COMPLETED', limit: 20 } }),
      ]);
      setReturns(retRes?.data || []);
      setPagination(retRes?.pagination || null);
      setDeliveredOrders([...(delRes?.data || []), ...(compRes?.data || [])]);
    } catch (err) {
      setLoadError(err.message || 'Không thể tải danh sách yêu cầu đổi trả.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page]);

  useEffect(() => {
    const preOrderId = searchParams.get('orderId');
    if (preOrderId) {
      selectReturnOrder(preOrderId);
      setCreateOpen(true);
    }
  }, [searchParams, selectReturnOrder]);

  useEffect(() => {
    if (!selectedOrderId) return undefined;
    let active = true;
    api
      .get(`/orders/${selectedOrderId}`)
      .then((data) => { if (active) setLoadedOrder(data); })
      .catch(() => { if (active) setLoadedOrder(null); });
    return () => { active = false; };
  }, [selectedOrderId]);

  // Load candidate variants for EXCHANGE dropdown: include bought products' variants + searchable catalog items
  useEffect(() => {
    if (!createOpen || reqType !== 'EXCHANGE') return undefined;
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const q = exchangeSearch.trim();
        const searchQueries = [api.get('/products', { query: { search: q || undefined, limit: 30 } })];
        if (!q && orderDetail?.items?.length) {
          const uniqueBoughtNames = [...new Set(orderDetail.items.map((it) => it.product_name_snapshot).filter(Boolean))].slice(0, 4);
          for (const name of uniqueBoughtNames) {
            searchQueries.push(api.get('/products', { query: { search: name, limit: 5 } }).catch(() => ({ data: [] })));
          }
        }
        const results = await Promise.all(searchQueries);
        if (!active) return;
        const bySlug = new Map();
        for (const r of results) {
          for (const p of r?.data || []) {
            if (p?.slug && !bySlug.has(p.slug)) bySlug.set(p.slug, p);
          }
        }
        const list = [...bySlug.values()];
        const boughtIds = new Set((orderDetail?.items || []).map((it) => String(it.product_id)));
        const prioritized = [
          ...list.filter((p) => boughtIds.has(String(p.productId))),
          ...list.filter((p) => !boughtIds.has(String(p.productId))),
        ].slice(0, 15);
        const details = await Promise.all(prioritized.map((p) => api.get(`/products/${p.slug}`).catch(() => null)));
        if (!active) return;
        const map = new Map();
        for (const d of details) {
          if (!d) continue;
          for (const v of d.variants || []) {
            if ((v.availableQuantity ?? v.quantityAvailable ?? 0) > 0 && !map.has(String(v.variantId))) {
              map.set(String(v.variantId), {
                variantId: v.variantId,
                label: `${d.name} (${v.colorName}/${v.sizeCode}) — ${formatVnd(v.sellingPrice)}`,
              });
            }
          }
        }
        setCatalogVariants((prev) => {
          // Preserve currently selected variants even when user narrows search for another item
          const merged = new Map(map);
          for (const v of prev) {
            if (Object.values(selectedItems).some((s) => String(s.exchangeVariantId) === String(v.variantId)) && !merged.has(String(v.variantId))) {
              merged.set(String(v.variantId), v);
            }
          }
          return [...merged.values()];
        });
      } catch {
        // ignore transient error
      }
    }, exchangeSearch.trim() ? 250 : 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createOpen, reqType, orderDetail, exchangeSearch]);

  const handleSubmitReturn = async (e) => {
    e.preventDefault();
    const items = Object.entries(selectedItems)
      .filter(([, cfg]) => cfg.checked && cfg.quantity > 0)
      .map(([orderItemId, cfg]) => ({
        orderItemId,
        quantity: Number(cfg.quantity),
        exchangeVariantId: reqType === 'EXCHANGE' ? cfg.exchangeVariantId || null : null,
      }));
    if (items.length === 0) {
      toast.error('Vui lòng chọn ít nhất 1 sản phẩm để đổi trả.');
      return;
    }
    setSubmitting(true);
    try {
      const created = await api.post('/returns', {
        orderId: selectedOrderId,
        type: reqType,
        reason: reqReason.trim(),
        items,
      });
      toast.success(`Đã gửi yêu cầu ${created.return_code}.`);
      if (created.giftNotice) toast.info(created.giftNotice);
      setCreateOpen(false);
      setReqReason('');
      setSelectedItems({});
      setSelectedOrderId('');
      setLoadedOrder(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <h2 className="font-serif text-2xl font-semibold text-ink">Yêu cầu Đổi trả &amp; Hoàn tiền</h2>
          <p className="text-xs text-muted-strong">Áp dụng trong vòng 07 ngày kể từ ngày nhận hàng.</p>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" />
          Tạo yêu cầu đổi / trả
        </Button>
      </div>

      <div className="mt-6">
        {loading ? (
          <LoadingSkeleton rows={3} />
        ) : loadError ? (
          <ErrorState message={loadError} onRetry={load} />
        ) : returns.length === 0 ? (
          <EmptyState
            title="Chưa có yêu cầu đổi trả nào"
            description="Nếu sản phẩm có lỗi hoặc cần đổi kích cỡ trong 7 ngày sau khi nhận, bạn có thể tạo yêu cầu tại đây."
          />
        ) : (
          <div className="space-y-4">
            {returns.map((r) => (
              <div key={r.return_id} className="border border-border bg-canvas p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-mono text-sm font-semibold text-ink">{r.return_code}</span>
                    <span className="ml-2 text-xs text-muted-strong">Đơn {r.order_code}</span>
                    <span className="ml-2 border border-border px-2 py-0.5 text-[10px] uppercase">
                      {r.type === 'EXCHANGE' ? 'Đổi hàng' : 'Trả & Hoàn tiền'}
                    </span>
                  </div>
                  <StatusBadge status={r.status} />
                </div>
                <p className="mt-2 text-sm text-muted-strong">Lý do: {r.reason}</p>
                {r.rejection_reason && (
                  <p className="mt-1 text-xs text-red-700">Lý do từ chối: {r.rejection_reason}</p>
                )}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-strong">
                  <span>Gửi lúc: {formatDateTime(r.requested_at)}</span>
                  <div className="flex items-center gap-3">
                    {r.refunded_amount && (
                      <span className="font-semibold text-emerald-800 tabular-nums">
                        Đã hoàn: {formatVnd(r.refunded_amount)}
                      </span>
                    )}
                    <Button variant="subtle" size="xs" loading={loadingDetail} onClick={() => openReturnDetail(r.return_id)}>
                      Xem tiến độ chi tiết
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <Pagination pagination={pagination} onPageChange={setPage} />
      <Modal
        open={Boolean(returnDetail)}
        onClose={() => setReturnDetail(null)}
        title={returnDetail ? `Chi tiết phiếu ${returnDetail.return_code}` : ''}
        size="lg"
      >
        {returnDetail && (
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
              <div>
                <p className="text-xs text-muted-strong">Đơn gốc: {returnDetail.order_code}</p>
                <p className="mt-0.5 text-xs text-muted-strong">Lý do: {returnDetail.reason}</p>
              </div>
              <StatusBadge status={returnDetail.status} />
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold tracking-wider text-muted uppercase">Sản phẩm đổi / trả &amp; kết quả kiểm định</p>
              {(returnDetail.items || []).map((it) => (
                <div key={it.return_item_id} className="flex flex-wrap items-center justify-between gap-2 border border-border p-3 text-xs">
                  <div>
                    <p className="font-medium text-ink">{it.product_name_snapshot}</p>
                    <p className="text-muted-strong">
                      SKU {it.sku_snapshot} • Yêu cầu: {it.quantity}
                      {it.condition ? ` • Kết quả: ${RETURN_CONDITION_LABELS[it.condition] || it.condition}` : ''}
                    </p>
                  </div>
                  <div className="text-right tabular-nums">
                    {it.accepted_qty != null && <p>Chấp nhận: {it.accepted_qty}</p>}
                    {Number(it.refund_amount || 0) > 0 && (
                      <p className="font-semibold text-emerald-800">Hoàn: {formatVnd(it.refund_amount)}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {returnDetail.refund && (
              <div className="border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-900">
                Tổng tiền hoàn đã xác nhận:{' '}
                <strong className="tabular-nums">{formatVnd(returnDetail.refund.amount)}</strong>
              </div>
            )}

            {returnDetail.replacementOrder && (
              <div className="border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-900">
                Đơn đổi thay thế:{' '}
                <Link to={`/account/orders/${returnDetail.replacementOrder.order_id}`} className="font-mono font-semibold underline">
                  {returnDetail.replacementOrder.order_code}
                </Link>{' '}
                • COD chênh lệch: {formatVnd(returnDetail.replacementOrder.total_amount)}
              </div>
            )}

            {Array.isArray(returnDetail.statusHistory) && returnDetail.statusHistory.length > 0 && (
              <div className="space-y-1.5 border-t border-border pt-3">
                <p className="text-xs font-semibold tracking-wider text-muted uppercase">Lịch sử xử lý</p>
                {returnDetail.statusHistory.map((h) => (
                  <div key={h.history_id} className="flex items-center justify-between text-xs text-muted-strong">
                    <span>
                      <strong className="text-ink">{getStatusMeta(h.new_status, 'return').label}</strong>
                      {h.reason ? ` — ${h.reason}` : ''}
                    </span>
                    <span>{formatDateTime(h.created_at)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Gửi yêu cầu Đổi / Trả hàng" size="lg">
        <form onSubmit={handleSubmitReturn} className="space-y-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Chọn đơn hàng đã nhận"
              required
              value={selectedOrderId}
              onChange={(e) => selectReturnOrder(e.target.value)}
            >
              <option value="">-- Chọn đơn hàng --</option>
              {deliveredOrders.map((o) => (
                <option key={o.order_id} value={o.order_id}>
                  {o.order_code} — {formatVnd(o.total_amount)}
                </option>
              ))}
            </Select>

            <Select label="Hình thức yêu cầu" value={reqType} onChange={(e) => setReqType(e.target.value)}>
              <option value="RETURN">Trả hàng &amp; Hoàn tiền</option>
              <option value="EXCHANGE">Đổi sang biến thể / sản phẩm khác</option>
            </Select>
          </div>

          {orderDetail && (
            <div className="space-y-3 border border-border bg-cream/40 p-4">
              <p className="text-xs font-semibold tracking-wider text-ink uppercase">Chọn sản phẩm đổi / trả</p>
              {reqType === 'EXCHANGE' && (
                <Input
                  label="Tìm sản phẩm muốn đổi sang"
                  placeholder="Nhập tên sản phẩm để tìm trong toàn bộ danh mục..."
                  value={exchangeSearch}
                  onChange={(e) => setExchangeSearch(e.target.value)}
                />
              )}
              {(orderDetail.items || []).map((oi) => {
                const remain = oi.quantity - Number(oi.requested_return_qty || 0);
                if (remain <= 0) return null;
                const state = selectedItems[oi.order_item_id] || {
                  checked: false,
                  quantity: 1,
                  exchangeVariantId: '',
                };
                return (
                  <div key={oi.order_item_id} className="space-y-2 border border-border bg-canvas p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="flex items-center gap-2 font-medium">
                        <input
                          type="checkbox"
                          checked={state.checked}
                          onChange={(e) =>
                            setSelectedItems({
                              ...selectedItems,
                              [oi.order_item_id]: { ...state, checked: e.target.checked },
                            })
                          }
                          className="accent-ink"
                        />
                        <span>
                          {oi.product_name_snapshot} ({oi.color_name_snapshot}/{oi.size_code_snapshot})
                          {oi.is_gift ? ' [Quà tặng]' : ''}
                        </span>
                      </label>
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-muted-strong">SL tối đa {remain}:</span>
                        <input
                          type="number"
                          aria-label={`Số lượng đổi trả cho ${oi.product_name_snapshot}`}
                          min={1}
                          max={remain}
                          disabled={!state.checked}
                          value={state.quantity}
                          onChange={(e) =>
                            setSelectedItems({
                              ...selectedItems,
                              [oi.order_item_id]: { ...state, quantity: Number(e.target.value) },
                            })
                          }
                          className="w-16 border border-border px-2 py-1 text-center text-xs"
                        />
                      </div>
                    </div>

                    {state.checked && reqType === 'EXCHANGE' && !oi.is_gift && (
                      <Select
                        label="Đổi sang phiên bản"
                        required
                        value={state.exchangeVariantId}
                        onChange={(e) =>
                          setSelectedItems({
                            ...selectedItems,
                            [oi.order_item_id]: { ...state, exchangeVariantId: e.target.value },
                          })
                        }
                      >
                        <option value="">-- Chọn SKU muốn đổi sang --</option>
                        {catalogVariants.map((v) => (
                          <option key={v.variantId} value={v.variantId}>
                            {v.label}
                          </option>
                        ))}
                      </Select>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <Textarea
            label="Lý do đổi / trả chi tiết"
            required
            rows={3}
            placeholder="Mô tả lý do (ví dụ: không vừa kích cỡ, sản phẩm lỗi đường may...)"
            value={reqReason}
            onChange={(e) => setReqReason(e.target.value)}
          />

          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" loading={submitting} disabled={!orderDetail}>
              Gửi yêu cầu
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// ==================== SF-17: CUSTOMER REVIEWS ====================
export function AccountReviewsPage() {
  const toast = useToast();
  const [data, setData] = useState({ reviews: [], pendingItems: [] });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [submittingId, setSubmittingId] = useState(null);

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.get('/reviews/mine');
      setData(res || { reviews: [], pendingItems: [] });
    } catch (err) {
      setLoadError(err.message || 'Không thể tải danh sách đánh giá.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const submitReview = async (orderItemId) => {
    const draft = drafts[orderItemId] || { rating: 5, content: '' };
    setSubmittingId(orderItemId);
    try {
      await api.post('/reviews', {
        orderItemId,
        rating: Number(draft.rating || 5),
        content: draft.content?.trim() || null,
      });
      toast.success('Cảm ơn bạn đã gửi đánh giá sản phẩm!');
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmittingId(null);
    }
  };

  const [editingReviewId, setEditingReviewId] = useState(null);
  const [editDraft, setEditDraft] = useState({ rating: 5, content: '' });

  const saveEditReview = async (reviewId) => {
    setSubmittingId(reviewId);
    try {
      await api.patch(`/reviews/${reviewId}`, {
        rating: Number(editDraft.rating || 5),
        content: editDraft.content?.trim() || null,
      });
      toast.success('Đã cập nhật đánh giá sản phẩm.');
      setEditingReviewId(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSubmittingId(null);
    }
  };

  if (loading) return <LoadingSkeleton rows={4} />;
  if (loadError) return <ErrorState message={loadError} onRetry={load} />;

  return (
    <div className="space-y-8">
      <section>
        <h2 className="font-serif text-2xl font-semibold text-ink">Sản phẩm chờ đánh giá</h2>
        {data.pendingItems.length === 0 ? (
          <p className="mt-3 border border-border bg-cream/40 p-5 text-sm text-muted-strong">
            Không có sản phẩm nào đang chờ đánh giá. Đánh giá mở sau khi đơn hàng được giao thành công.
          </p>
        ) : (
          <div className="mt-4 space-y-4">
            {data.pendingItems.map((item) => {
              const draft = drafts[item.order_item_id] || { rating: 5, content: '' };
              return (
                <div key={item.order_item_id} className="border border-border bg-canvas p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-serif text-xl font-medium text-ink">{item.product_name_snapshot}</p>
                      <p className="text-xs text-muted-strong">
                        Đơn {item.order_code} • {item.color_name_snapshot} / {item.size_code_snapshot}
                      </p>
                    </div>
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          aria-label={`Chọn ${star} sao`}
                          aria-pressed={star === draft.rating}
                          onClick={() =>
                            setDrafts({ ...drafts, [item.order_item_id]: { ...draft, rating: star } })
                          }
                          className="p-1"
                        >
                          <Star
                            className={`h-5 w-5 ${
                              star <= draft.rating ? 'fill-bronze text-bronze' : 'text-border'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="mt-3 flex flex-col gap-3 sm:flex-row">
                    <div className="flex-1">
                      <Input
                        aria-label="Nội dung đánh giá"
                        placeholder="Chia sẻ cảm nhận về chất liệu, phom dáng..."
                        value={draft.content}
                        onChange={(e) =>
                          setDrafts({ ...drafts, [item.order_item_id]: { ...draft, content: e.target.value } })
                        }
                      />
                    </div>
                    <Button
                      loading={submittingId === item.order_item_id}
                      onClick={() => submitReview(item.order_item_id)}
                    >
                      Gửi đánh giá
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section>
        <h2 className="font-serif text-2xl font-semibold text-ink">Đánh giá đã gửi ({data.reviews.length})</h2>
        {data.reviews.length === 0 ? (
          <p className="mt-3 text-sm text-muted-strong">Bạn chưa gửi đánh giá nào.</p>
        ) : (
          <div className="mt-4 space-y-3">
            {data.reviews.map((rv) => (
              <div key={rv.review_id} className="border border-border bg-canvas p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Link to={`/products/${rv.product_slug}`} className="font-serif text-xl font-medium hover:text-bronze-text">
                    {rv.product_name}
                  </Link>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-bronze-text">{rv.rating} ★</span>
                    <StatusBadge status={rv.status} />
                    {rv.status === 'VISIBLE' && editingReviewId !== rv.review_id && (
                      <Button
                        variant="subtle"
                        size="xs"
                        onClick={() => {
                          setEditingReviewId(rv.review_id);
                          setEditDraft({ rating: rv.rating, content: rv.content || '' });
                        }}
                      >
                        Chỉnh sửa
                      </Button>
                    )}
                  </div>
                </div>
                {editingReviewId === rv.review_id ? (
                  <div className="mt-3 space-y-3 border-t border-border pt-3">
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          aria-label={`Sửa ${star} sao`}
                          aria-pressed={star === editDraft.rating}
                          onClick={() => setEditDraft({ ...editDraft, rating: star })}
                          className="p-1"
                        >
                          <Star
                            className={`h-5 w-5 ${
                              star <= editDraft.rating ? 'fill-bronze text-bronze' : 'text-border'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <div className="min-w-[220px] flex-1">
                        <Input
                          aria-label="Sửa nội dung đánh giá"
                          value={editDraft.content}
                          onChange={(e) => setEditDraft({ ...editDraft, content: e.target.value })}
                        />
                      </div>
                      <Button
                        size="sm"
                        loading={submittingId === rv.review_id}
                        onClick={() => saveEditReview(rv.review_id)}
                      >
                        Lưu thay đổi
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => setEditingReviewId(null)}>
                        Hủy
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    {rv.content && <p className="mt-2 text-sm text-muted-strong">{rv.content}</p>}
                    <p className="mt-2 text-xs text-muted">{formatDateTime(rv.created_at)}</p>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

// ==================== SF-18: SAVED VOUCHERS WALLET ====================
const SAVED_VOUCHER_REASON_LABELS = {
  VOUCHER_INACTIVE: 'Đang tạm ngưng',
  VOUCHER_EXPIRED: 'Đã hết hạn / chưa mở',
  VOUCHER_LIMIT_EXCEEDED: 'Đã hết lượt toàn hệ thống',
  VOUCHER_USER_LIMIT_EXCEEDED: 'Bạn đã dùng hết lượt',
  VOUCHER_PER_USER_LIMIT_EXCEEDED: 'Bạn đã dùng hết lượt',
};

function formatVoucherBenefit(v) {
  if (v.discountType === 'PERCENT') {
    const base = `Giảm ${Number(v.discountValue)}%`;
    return v.maxDiscount ? `${base} (tối đa ${formatVnd(v.maxDiscount)})` : base;
  }
  if (v.discountType === 'FREE_SHIP' || v.discountType === 'FREE_SHIPPING') {
    return 'Miễn phí vận chuyển';
  }
  return `Giảm ${formatVnd(v.discountValue)}`;
}

export function AccountVouchersPage() {
  const navigate = useNavigate();
  const toast = useToast();

  const [savedVouchers, setSavedVouchers] = useState([]);
  const [availableVouchers, setAvailableVouchers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [codeInput, setCodeInput] = useState('');
  const [savingCode, setSavingCode] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [savedRes, availRes] = await Promise.all([
        api.get('/vouchers/saved'),
        api.get('/vouchers/available'),
      ]);
      setSavedVouchers(savedRes?.data || []);
      setAvailableVouchers(availRes?.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveByCode = async (e) => {
    e.preventDefault();
    const trimmed = codeInput.trim().toUpperCase();
    if (!trimmed) {
      toast.error('Vui lòng nhập mã voucher cần lưu.');
      return;
    }
    setSavingCode(true);
    try {
      await api.post('/vouchers/saved', { code: trimmed });
      setCodeInput('');
      toast.success(`Đã lưu mã voucher ${trimmed} vào tài khoản.`);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSavingCode(false);
    }
  };

  const handleSaveById = async (voucher) => {
    setBusyId(String(voucher.voucherId));
    try {
      await api.post('/vouchers/saved', { voucherId: voucher.voucherId });
      toast.success(`Đã lưu mã ${voucher.code} vào ví voucher.`);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleRemove = async (voucher) => {
    setBusyId(String(voucher.voucherId));
    try {
      await api.delete(`/vouchers/saved/${voucher.voucherId}`);
      toast.success(`Đã bỏ lưu mã ${voucher.code}.`);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusyId(null);
    }
  };

  const unsavedAvailable = availableVouchers.filter((v) => !v.isSaved);

  return (
    <div className="space-y-8">
      {/* Header + Save by code */}
      <section className="border border-border bg-canvas p-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
          <div>
            <h2 className="font-serif text-2xl font-semibold text-ink">Ví Voucher của bạn</h2>
            <p className="mt-1 text-sm text-muted-strong">
              Lưu các mã ưu đãi để chọn nhanh từ danh sách khi thanh toán đơn hàng COD.
            </p>
          </div>
          <ButtonLink to="/checkout" variant="secondary" size="sm">
            Đi tới thanh toán
          </ButtonLink>
        </div>

        <form onSubmit={handleSaveByCode} className="mt-5 flex flex-wrap gap-2.5">
          <div className="min-w-[220px] flex-1">
            <Input
              aria-label="Nhập mã voucher để lưu"
              placeholder="Nhập mã ưu đãi cần lưu (VD: LUCID10, WELCOME50K, LUCID15)"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
            />
          </div>
          <Button type="submit" loading={savingCode}>
            Lưu voucher
          </Button>
        </form>
      </section>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        <>
          {/* Saved vouchers */}
          <section>
            <div className="flex items-center justify-between border-b border-border pb-3">
              <h3 className="font-serif text-2xl font-semibold text-ink">
                Voucher đã lưu ({savedVouchers.length})
              </h3>
            </div>

            <div className="mt-5">
              {savedVouchers.length === 0 ? (
                <EmptyState
                  title="Bạn chưa lưu voucher nào"
                  description="Lưu voucher từ danh sách ưu đãi bên dưới hoặc nhập mã ưu đãi để dùng nhanh lúc thanh toán."
                />
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {savedVouchers.map((v) => (
                    <article
                      key={v.voucherId}
                      className={`flex flex-col justify-between border bg-canvas p-5 ${
                        v.isUsable ? 'border-border border-l-4 border-l-bronze' : 'border-border/70 opacity-75'
                      }`}
                    >
                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-base font-bold tracking-wider text-ink">{v.code}</span>
                          {v.isUsable ? (
                            <span className="inline-flex items-center gap-1 border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800">
                              <BookmarkCheck className="h-3.5 w-3.5" />
                              Sẵn sàng dùng
                            </span>
                          ) : (
                            <span className="border border-neutral-200 bg-neutral-100 px-2 py-0.5 text-[11px] font-medium text-neutral-600">
                              {SAVED_VOUCHER_REASON_LABELS[v.unavailableReason] || 'Không khả dụng'}
                            </span>
                          )}
                        </div>
                        <p className="mt-2 text-sm font-semibold text-bronze-text">{formatVoucherBenefit(v)}</p>
                        <p className="mt-1 text-sm font-medium text-ink">{v.promotionName}</p>
                        {v.description && <p className="mt-1 text-xs text-muted-strong">{v.description}</p>}
                        <div className="mt-3 space-y-1 text-xs text-muted-strong">
                          <p>
                            Điều kiện:{' '}
                            {Number(v.minOrderValue) > 0
                              ? `Đơn tối thiểu ${formatVnd(v.minOrderValue)}`
                              : 'Không yêu cầu đơn tối thiểu'}
                          </p>
                          <p>Hạn sử dụng: {formatDateTime(v.endAt)}</p>
                          {v.perUserLimit != null && (
                            <p>
                              Lượt của bạn: {v.myUsedCount}/{v.perUserLimit} lượt đã dùng
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                        <Button
                          size="xs"
                          disabled={!v.isUsable}
                          onClick={() => navigate(`/checkout?voucher=${encodeURIComponent(v.code)}`)}
                        >
                          Dùng khi thanh toán
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          loading={busyId === String(v.voucherId)}
                          onClick={() => handleRemove(v)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-red-700" />
                          Bỏ lưu
                        </Button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Available vouchers to save */}
          <section>
            <div className="border-b border-border pb-3">
              <h3 className="font-serif text-2xl font-semibold text-ink">
                Ưu đãi hiện có có thể lưu ({unsavedAvailable.length})
              </h3>
            </div>

            <div className="mt-5">
              {unsavedAvailable.length === 0 ? (
                <p className="border border-border bg-cream/40 p-5 text-sm text-muted-strong">
                  Bạn đã lưu toàn bộ các mã voucher đang mở trên hệ thống LUCID.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {unsavedAvailable.map((v) => (
                    <article
                      key={v.voucherId}
                      className="flex flex-col justify-between border border-border bg-cream/30 p-5"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-base font-bold tracking-wider text-ink">{v.code}</span>
                          <span className="text-xs font-semibold text-bronze-text">{formatVoucherBenefit(v)}</span>
                        </div>
                        <p className="mt-1.5 text-sm font-medium text-ink">{v.promotionName}</p>
                        {v.description && <p className="mt-1 text-xs text-muted-strong">{v.description}</p>}
                        <p className="mt-2 text-xs text-muted-strong">
                          {Number(v.minOrderValue) > 0
                            ? `Đơn tối thiểu ${formatVnd(v.minOrderValue)}`
                            : 'Áp dụng cho mọi đơn hàng'}{' '}
                          • HSD: {formatDateTime(v.endAt)}
                        </p>
                      </div>
                      <div className="mt-4 flex justify-end border-t border-border pt-3">
                        <Button
                          variant="secondary"
                          size="xs"
                          loading={busyId === String(v.voucherId)}
                          onClick={() => handleSaveById(v)}
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Lưu vào ví voucher
                        </Button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
