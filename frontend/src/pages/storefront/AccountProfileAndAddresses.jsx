import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Plus, Trash2, Edit3 } from 'lucide-react';
import { api } from '../../services/apiClient.js';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { useToast } from '../../contexts/ToastContext.jsx';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  Modal,
} from '../../components/ui/UIKit.jsx';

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
          <p className="text-[11px] font-medium tracking-[0.22em] text-bronze-text uppercase">
            Tài khoản nội bộ
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-ink">
            Hồ sơ &amp; Đổi mật khẩu
          </h1>
        </div>
      )}
      <section className="border border-border bg-canvas p-6">
        <h2 className="font-serif text-2xl font-semibold text-ink">Thông tin cá nhân</h2>
        <form onSubmit={handleSaveProfile} className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input label="Email đăng nhập" value={user?.email || ''} disabled />
          <Input
            label="Họ và tên"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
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
        <form
          onSubmit={handleChangePassword}
          className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3"
        >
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
              <div
                key={a.addressId}
                className="flex flex-col justify-between border border-border bg-canvas p-5"
              >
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
