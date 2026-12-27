import { PromotionEditor } from '../../components/admin/PromotionEditor.jsx';
import { LifecycleDelete } from '../../components/admin/LifecycleDelete.jsx';
import { useCallback, useEffect, useState } from 'react';
import { Plus, Shield, Lock, Unlock } from 'lucide-react';
import { api } from '../../services/apiClient.js';
import { useToast } from '../../contexts/ToastContext.jsx';
import {
  Button,
  ConfirmDialog,
  Input,
  LoadingSkeleton,
  EmptyState,
  ErrorState,
  Modal,
  Pagination,
  Select,
  StatusBadge,
} from '../../components/ui/UIKit.jsx';
import {
  formatDateTime,
  formatVnd,
  getStatusMeta,
  PROMO_TYPE_LABELS,
  ROLE_LABELS,
} from '../../utils/format.js';

const ALL_ROLES = ['CUSTOMER', 'ADMIN', 'WAREHOUSE_STAFF', 'ORDER_STAFF', 'PROMOTION_STAFF'];

export function AdminPromotionsPage() {
  const toast = useToast();
  const [promos, setPromos] = useState([]);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState(null);
  const [type, setType] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [editor, setEditor] = useState(null);
  const load = useCallback(
    async ({ signal } = {}) => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.get('/admin/promotions', {
          signal,
          query: { page, limit: 20, type, status: statusFilter, search },
        });
        if (signal?.aborted) return;
        setPromos(res.data);
        setPagination(res.pagination);
      } catch (err) {
        if (!signal?.aborted) setError(err.message);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [page, type, statusFilter, search]
  );
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => load({ signal: controller.signal }), search ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [load, search]);
  const status = async (p) => {
    try {
      await api.patch(`/admin/promotions/${p.promotionId}/status`, {
        status: p.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE',
      });
      await load();
      toast.success('Đã cập nhật trạng thái.');
    } catch (err) {
      toast.error(err.message);
    }
  };
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <h1 className="font-serif text-3xl font-semibold">Quản lý Chương trình Khuyến mãi</h1>
        <Button onClick={() => setEditor({ id: null })}>Tạo chương trình KM</Button>
      </div>
      <div className="admin-toolbar admin-toolbar-4">
        <Input
          label="Tìm chương trình"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <Select
          label="Loại khuyến mãi"
          value={type}
          onChange={(e) => {
            setType(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Tất cả</option>
          {Object.entries(PROMO_TYPE_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
        <Select
          label="Trạng thái chương trình"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Tất cả trạng thái</option>
          <option value="DRAFT">Nháp</option>
          <option value="ACTIVE">Đang hoạt động</option>
          <option value="PAUSED">Tạm dừng</option>
          <option value="ENDED">Đã kết thúc</option>
        </Select>
        <LifecycleDelete
          kind="promotions"
          records={promos.map((p) => ({ id: p.promotionId, name: p.name }))}
          onDone={load}
        />
      </div>
      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !promos.length ? (
        <EmptyState title="Không có chương trình phù hợp" />
      ) : (
        <div className="overflow-x-auto border border-border bg-canvas">
          <table className="w-full min-w-[800px] text-left text-xs">
            <thead className="bg-cream">
              <tr>
                {[
                  'Chương trình',
                  'Loại',
                  'Mức giảm',
                  'Thời gian',
                  'Đã dùng',
                  'Trạng thái',
                  'Thao tác',
                ].map((v) => (
                  <th key={v} className="px-4 py-3">
                    {v}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {promos.map((p) => (
                <tr key={p.promotionId}>
                  <td data-label="Chương trình" className="px-4 py-3 font-medium">
                    {p.name}
                  </td>
                  <td data-label="Loại" className="px-4 py-3">
                    {PROMO_TYPE_LABELS[p.type]}
                  </td>
                  <td data-label="Mức giảm" className="px-4 py-3">
                    {p.discountType === 'PERCENT'
                      ? `${p.discountValue}%`
                      : formatVnd(p.discountValue)}
                  </td>
                  <td data-label="Thời gian" className="px-4 py-3">
                    {formatDateTime(p.startAt)} → {formatDateTime(p.endAt)}
                  </td>
                  <td data-label="Đã dùng" className="px-4 py-3">
                    {p.usageCount} / {p.usageLimit ?? '∞'}
                  </td>
                  <td data-label="Trạng thái" className="px-4 py-3">
                    <StatusBadge status={p.status} />
                  </td>
                  <td data-label="Thao tác" className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        size="xs"
                        variant="subtle"
                        onClick={() => setEditor({ id: p.promotionId })}
                      >
                        Chỉnh sửa
                      </Button>
                      {p.status !== 'ENDED' && (
                        <Button size="xs" variant="ghost" onClick={() => status(p)}>
                          {p.status === 'ACTIVE' ? 'Tạm dừng' : 'Kích hoạt'}
                        </Button>
                      )}
                      <LifecycleDelete
                        kind="promotions"
                        id={p.promotionId}
                        name={p.name}
                        onDone={load}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination pagination={pagination} onPageChange={setPage} />
      {editor && (
        <PromotionEditor promotionId={editor.id} onClose={() => setEditor(null)} onSaved={load} />
      )}
    </div>
  );
}

// ==================== AD-14: VOUCHERS ====================
export function AdminVouchersPage() {
  const toast = useToast();
  const [vouchers, setVouchers] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [voucherPromos, setVoucherPromos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [promotionId, setPromotionId] = useState('');
  const [code, setCode] = useState('');
  const [usageLimit, setUsageLimit] = useState('100');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .get('/admin/promotions', { query: { type: 'VOUCHER', limit: 50 } })
      .then((pRes) => {
        const list = pRes?.data || [];
        setVoucherPromos(list);
        setPromotionId((prev) => prev || String(list[0]?.promotionId || ''));
      })
      .catch(() => {});
  }, []);

  const load = useCallback(
    async ({ signal } = {}) => {
      setLoading(true);
      setLoadError(null);
      try {
        const vRes = await api.get('/admin/vouchers', {
          signal,
          query: { page, limit: 20, search, status: statusFilter },
        });
        if (signal?.aborted) return;
        setVouchers(vRes?.data || []);
        setPagination(vRes?.pagination || null);
      } catch (err) {
        if (!signal?.aborted) setLoadError(err.message);
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [page, search, statusFilter]
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => load({ signal: controller.signal }), search ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [load, search]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/admin/vouchers', {
        promotionId,
        code: code.trim().toUpperCase(),
        usageLimit: usageLimit ? Number(usageLimit) : null,
      });
      setCode('');
      toast.success('Đã phát hành mã voucher mới.');
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (v) => {
    const next = v.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    try {
      await api.patch(`/admin/vouchers/${v.voucherId}`, { status: next });
      toast.success(`Đã chuyển trạng thái voucher sang "${getStatusMeta(next).label}".`);
      await load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-border pb-4">
        <h1 className="font-serif text-3xl font-semibold text-ink">Quản lý Mã Voucher</h1>
      </div>

      <form
        onSubmit={handleCreate}
        className="grid grid-cols-1 gap-3 border border-border bg-canvas p-5 sm:grid-cols-4"
      >
        <Select
          label="Chương trình Voucher"
          value={promotionId}
          onChange={(e) => setPromotionId(e.target.value)}
        >
          {voucherPromos.map((p) => (
            <option key={p.promotionId} value={p.promotionId}>
              {p.name}
            </option>
          ))}
        </Select>
        <Input
          label="Mã code"
          required
          placeholder="LUCID20"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
        />
        <Input
          label="Giới hạn lượt dùng"
          type="number"
          min={1}
          value={usageLimit}
          onChange={(e) => setUsageLimit(e.target.value)}
        />
        <div className="flex items-end">
          <Button type="submit" loading={saving}>
            Phát hành mã
          </Button>
        </div>
      </form>

      <div className="admin-toolbar">
        <Input
          label="Tìm mã voucher"
          placeholder="Nhập mã hoặc tên chương trình..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <Select
          label="Lọc trạng thái voucher"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Tất cả trạng thái</option>
          <option value="ACTIVE">Đang hoạt động</option>
          <option value="PAUSED">Tạm dừng</option>
          <option value="EXPIRED">Đã hết hạn</option>
        </Select>
        <LifecycleDelete
          kind="vouchers"
          records={vouchers.map((v) => ({ id: v.voucherId, name: v.code }))}
          onDone={load}
        />
      </div>

      {loadError && <ErrorState message={loadError} onRetry={load} />}
      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : vouchers.length === 0 ? (
        <EmptyState title="Không có mã voucher phù hợp" />
      ) : (
        <div className="overflow-x-auto border border-border bg-canvas">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="border-b border-border bg-cream/60 uppercase">
              <tr>
                <th className="px-4 py-3">Mã Voucher</th>
                <th className="px-4 py-3">Chương trình</th>
                <th className="px-4 py-3 text-right">Đã sử dụng</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border tabular-nums">
              {vouchers.map((v) => (
                <tr key={v.voucherId}>
                  <td
                    data-label="Mã Voucher"
                    className="px-4 py-3 font-mono font-semibold text-ink"
                  >
                    {v.code}
                  </td>
                  <td data-label="Chương trình" className="px-4 py-3">
                    {v.promotionName}
                  </td>
                  <td data-label="Đã sử dụng" className="px-4 py-3 text-right">
                    {v.usageCount}
                    {v.usageLimit ? ` / ${v.usageLimit}` : ''}
                  </td>
                  <td data-label="Trạng thái" className="px-4 py-3">
                    <StatusBadge status={v.status} />
                  </td>
                  <td data-label="Thao tác" className="px-4 py-3 text-right">
                    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                      {v.status !== 'EXPIRED' ? (
                        <Button variant="subtle" size="xs" onClick={() => toggleStatus(v)}>
                          {v.status === 'ACTIVE' ? 'Tạm dừng' : 'Kích hoạt'}
                        </Button>
                      ) : (
                        <span className="text-[11px] text-muted">Đã hết hạn</span>
                      )}
                      <LifecycleDelete
                        kind="vouchers"
                        id={v.voucherId}
                        name={v.code}
                        onDone={load}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination pagination={pagination} onPageChange={setPage} />
    </div>
  );
}

// ==================== AD-15: CUSTOMERS ====================
export function AdminCustomersPage() {
  const toast = useToast();
  const [customers, setCustomers] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [lockTarget, setLockTarget] = useState(null);
  const [locking, setLocking] = useState(false);

  const load = useCallback(
    async ({ signal } = {}) => {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await api.get('/admin/customers', {
          signal,
          query: { search, page, limit: 15 },
        });
        if (signal?.aborted) return;
        setCustomers(res?.data || []);
        setPagination(res?.pagination || null);
      } catch (err) {
        if (!signal?.aborted) setLoadError(err.message || 'Không thể tải danh sách khách hàng.');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [search, page]
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => load({ signal: controller.signal }), search ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [load, search]);

  const confirmToggleLock = async () => {
    if (!lockTarget) return;
    const next = lockTarget.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE';
    setLocking(true);
    try {
      await api.patch(`/admin/users/${lockTarget.userId}/status`, { status: next });
      toast.success(
        next === 'LOCKED'
          ? 'Đã khóa tài khoản và đăng xuất các phiên hiện tại.'
          : 'Đã mở khóa tài khoản.'
      );
      setLockTarget(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLocking(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <h1 className="font-serif text-3xl font-semibold text-ink">Quản lý Khách hàng</h1>
        <div className="w-64">
          <Input
            aria-label="Tìm khách hàng"
            placeholder="Tên hoặc email khách..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={load} />
      ) : customers.length === 0 ? (
        <EmptyState title="Không tìm thấy khách hàng phù hợp" />
      ) : (
        <div className="overflow-x-auto border border-border bg-canvas">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-border bg-cream/60 uppercase">
              <tr>
                <th className="px-4 py-3">Khách hàng</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Điện thoại</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {customers.map((u) => (
                <tr key={u.userId}>
                  <td data-label="Khách hàng" className="px-4 py-3 font-medium">
                    {u.fullName}
                  </td>
                  <td data-label="Email" className="px-4 py-3">
                    {u.email}
                  </td>
                  <td data-label="Điện thoại" className="px-4 py-3 text-muted-strong">
                    {u.phone || '—'}
                  </td>
                  <td data-label="Trạng thái" className="px-4 py-3">
                    <StatusBadge status={u.status} />
                  </td>
                  <td data-label="Thao tác" className="px-4 py-3 text-right">
                    {u.status === 'ACTIVE' && (
                      <LifecycleDelete
                        kind="users"
                        id={u.userId}
                        label="Vô hiệu hóa"
                        name={u.fullName}
                        onDone={load}
                      />
                    )}
                    <Button variant="subtle" size="xs" onClick={() => setLockTarget(u)}>
                      {u.status === 'ACTIVE' ? (
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Unlock className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {u.status === 'ACTIVE' ? 'Khóa' : 'Mở khóa'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination pagination={pagination} onPageChange={setPage} />

      <ConfirmDialog
        open={Boolean(lockTarget)}
        onClose={() => setLockTarget(null)}
        onConfirm={confirmToggleLock}
        title={
          lockTarget?.status === 'ACTIVE'
            ? 'Xác nhận khóa tài khoản khách hàng'
            : 'Xác nhận mở khóa tài khoản'
        }
        description={
          lockTarget?.status === 'ACTIVE'
            ? `Khóa tài khoản ${lockTarget?.email} sẽ lập tức thu hồi toàn bộ phiên đăng nhập hiện tại.`
            : `Cho phép khách hàng ${lockTarget?.email} đăng nhập lại vào hệ thống.`
        }
        confirmLabel={lockTarget?.status === 'ACTIVE' ? 'Khóa tài khoản' : 'Mở khóa'}
        danger={lockTarget?.status === 'ACTIVE'}
        loading={locking}
      />
    </div>
  );
}

// ==================== AD-16: STAFF & 5-ROLE RBAC ====================
export function AdminStaffPage() {
  const toast = useToast();
  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [roleModalUser, setRoleModalUser] = useState(null);
  const [selectedRoles, setSelectedRoles] = useState([]);
  const [saving, setSaving] = useState(false);
  const [lockTarget, setLockTarget] = useState(null);
  const [locking, setLocking] = useState(false);

  const [newUser, setNewUser] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    roles: ['ORDER_STAFF'],
  });

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.get('/admin/users', { query: { page, limit: 20 } });
      setUsers(res?.data || []);
      setPagination(res?.pagination || null);
    } catch (err) {
      setLoadError(err.message || 'Không thể tải danh sách nhân sự.');
    } finally {
      setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreateStaff = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/admin/users', {
        fullName: newUser.fullName.trim(),
        email: newUser.email.trim(),
        phone: newUser.phone.trim() || null,
        password: newUser.password,
        roles: newUser.roles,
      });
      toast.success('Đã tạo tài khoản nhân sự mới.');
      setCreateOpen(false);
      setNewUser({ fullName: '', email: '', phone: '', password: '', roles: ['ORDER_STAFF'] });
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRoles = async (e) => {
    e.preventDefault();
    if (!roleModalUser || selectedRoles.length === 0) {
      toast.error('Cần chọn ít nhất 1 vai trò.');
      return;
    }
    setSaving(true);
    try {
      await api.patch(`/admin/users/${roleModalUser.userId}/roles`, { roles: selectedRoles });
      toast.success('Đã cập nhật phân quyền thành công.');
      setRoleModalUser(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const confirmToggleLock = async () => {
    if (!lockTarget) return;
    const next = lockTarget.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE';
    setLocking(true);
    try {
      await api.patch(`/admin/users/${lockTarget.userId}/status`, { status: next });
      toast.success(next === 'LOCKED' ? 'Đã khóa tài khoản.' : 'Đã mở khóa tài khoản.');
      setLockTarget(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setLocking(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="text-[11px] font-medium tracking-[0.2em] text-bronze-text uppercase">
            Nhân sự &amp; Phân quyền
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-ink">
            Quản lý Nhân sự &amp; Phân quyền
          </h1>
        </div>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Tạo tài khoản nhân viên
        </Button>
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={load} />
      ) : users.length === 0 ? (
        <EmptyState title="Chưa có tài khoản nhân sự nào" />
      ) : (
        <div className="overflow-x-auto border border-border bg-canvas">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b border-border bg-cream/60 uppercase">
              <tr>
                <th className="px-4 py-3">Tài khoản</th>
                <th className="px-4 py-3">Vai trò hiện tại</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {users.map((u) => (
                <tr key={u.userId}>
                  <td data-label="Tài khoản" className="px-4 py-3">
                    <p className="font-medium text-ink">{u.fullName}</p>
                    <p className="text-[11px] text-muted-strong">{u.email}</p>
                  </td>
                  <td data-label="Vai trò hiện tại" className="px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {(u.roles || []).map((r) => (
                        <span
                          key={r}
                          className="border border-border bg-cream px-2 py-0.5 text-[10px] font-medium uppercase"
                        >
                          {ROLE_LABELS[r] || r}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td data-label="Trạng thái" className="px-4 py-3">
                    <StatusBadge status={u.status} />
                  </td>
                  <td data-label="Thao tác" className="px-4 py-3 text-right">
                    <div className="inline-flex gap-1.5">
                      <Button
                        variant="subtle"
                        size="xs"
                        onClick={() => {
                          setRoleModalUser(u);
                          setSelectedRoles(u.roles || []);
                        }}
                      >
                        <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                        Phân quyền
                      </Button>
                      <Button variant="ghost" size="xs" onClick={() => setLockTarget(u)}>
                        {u.status === 'ACTIVE' ? 'Khóa' : 'Mở'}
                      </Button>
                      {u.status === 'ACTIVE' && (
                        <LifecycleDelete
                          kind="users"
                          id={u.userId}
                          label="Vô hiệu hóa"
                          name={u.fullName}
                          onDone={load}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination pagination={pagination} onPageChange={setPage} />

      <ConfirmDialog
        open={Boolean(lockTarget)}
        onClose={() => setLockTarget(null)}
        onConfirm={confirmToggleLock}
        title={
          lockTarget?.status === 'ACTIVE'
            ? 'Xác nhận khóa tài khoản nhân sự'
            : 'Xác nhận mở khóa tài khoản nhân sự'
        }
        description={
          lockTarget?.status === 'ACTIVE'
            ? `Khóa tài khoản ${lockTarget?.email} sẽ lập tức vô hiệu hóa toàn bộ phiên đang hoạt động.`
            : `Mở khóa lại tài khoản ${lockTarget?.email}.`
        }
        confirmLabel={lockTarget?.status === 'ACTIVE' ? 'Khóa tài khoản' : 'Mở khóa'}
        danger={lockTarget?.status === 'ACTIVE'}
        loading={locking}
      />

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Tạo tài khoản nhân sự">
        <form onSubmit={handleCreateStaff} className="space-y-4">
          <Input
            label="Họ tên"
            required
            value={newUser.fullName}
            onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })}
          />
          <Input
            label="Email"
            type="email"
            required
            value={newUser.email}
            onChange={(e) => setNewUser({ ...newUser, email: e.target.value })}
          />
          <Input
            label="Số điện thoại"
            value={newUser.phone}
            onChange={(e) => setNewUser({ ...newUser, phone: e.target.value })}
          />
          <Input
            label="Mật khẩu khởi tạo"
            type="password"
            required
            value={newUser.password}
            onChange={(e) => setNewUser({ ...newUser, password: e.target.value })}
          />
          <div className="space-y-2">
            <p className="text-xs font-medium uppercase">Gán vai trò</p>
            <div className="grid grid-cols-2 gap-2">
              {ALL_ROLES.map((r) => (
                <label
                  key={r}
                  className="flex items-center gap-2 border border-border p-2.5 text-xs"
                >
                  <input
                    type="checkbox"
                    checked={newUser.roles.includes(r)}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...newUser.roles, r]
                        : newUser.roles.filter((x) => x !== r);
                      setNewUser({ ...newUser, roles: next });
                    }}
                    className="accent-ink"
                  />
                  {ROLE_LABELS[r]}
                </label>
              ))}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" loading={saving}>
              Tạo tài khoản
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(roleModalUser)}
        onClose={() => setRoleModalUser(null)}
        title={`Phân quyền: ${roleModalUser?.fullName || ''}`}
      >
        <form onSubmit={handleSaveRoles} className="space-y-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {ALL_ROLES.map((r) => (
              <label key={r} className="flex items-center gap-2 border border-border p-3 text-xs">
                <input
                  type="checkbox"
                  checked={selectedRoles.includes(r)}
                  onChange={(e) =>
                    setSelectedRoles(
                      e.target.checked
                        ? [...selectedRoles, r]
                        : selectedRoles.filter((x) => x !== r)
                    )
                  }
                  className="accent-ink"
                />
                {ROLE_LABELS[r]}
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRoleModalUser(null)}>
              Hủy
            </Button>
            <Button type="submit" loading={saving}>
              Lưu phân quyền
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
