import { useCallback, useEffect, useState } from 'react';
import {
  Image as ImageIcon,
  Upload,
  Trash2,
  Zap,
  Sparkles,
  ArrowUp,
  ArrowDown,
  X,
  Plus,
  Eye,
  EyeOff,
  Crop,
} from 'lucide-react';
import { BrandBannerCropper } from '../../components/admin/BrandBannerCropper.jsx';
import { api } from '../../services/apiClient.js';
import { useToast } from '../../contexts/ToastContext.jsx';
import {
  Button,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  Modal,
  Pagination,
  Select,
  StatusBadge,
} from '../../components/ui/UIKit.jsx';
import { formatDateTime, formatVnd } from '../../utils/format.js';
import { formatFileSize, prepareImageFileForUpload } from '../../utils/imageUpload.js';

const MAX_BANNERS = 10;
const MAX_SUGGESTIONS = 15;

const toLocalDatetime = (value) => {
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

// ==================== AD-18: HERO COVER BANNERS (MAX 10 LANDSCAPE) ====================
export function AdminBannersPage() {
  const toast = useToast();
  const [banners, setBanners] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [uploading, setUploading] = useState(false);

  const [file, setFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [previewMeta, setPreviewMeta] = useState(null);
  const [uploadCrop, setUploadCrop] = useState(null);
  const [form, setForm] = useState({ title: '', subtitle: '', linkUrl: '', sortOrder: '' });
  const [editing, setEditing] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleteId, setDeleteId] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      return undefined;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/admin/banners');
      setBanners(res?.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleFileChange = (e) => {
    const picked = e.target.files?.[0] || null;
    if (!picked) {
      setFile(null);
      setPreviewMeta(null);
      setUploadCrop(null);
      return;
    }
    const objectUrl = URL.createObjectURL(picked);
    const img = new window.Image();
    img.onload = () => {
      const width = img.naturalWidth;
      const height = img.naturalHeight;
      URL.revokeObjectURL(objectUrl);
      if (!(width > height)) {
        setFile(null);
        setPreviewMeta(null);
        setUploadCrop(null);
        e.target.value = '';
        toast.error(
          `Ảnh bìa bắt buộc phải có định dạng ngang (chiều rộng > chiều cao). Ảnh vừa chọn có kích thước ${width}×${height}px.`
        );
        return;
      }
      setFile(picked);
      setUploadCrop(null);
      setPreviewMeta({ width, height, name: picked.name, size: picked.size });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      setFile(null);
      setPreviewMeta(null);
      setUploadCrop(null);
      e.target.value = '';
      toast.error('Không thể đọc kích thước ảnh. Vui lòng chọn tệp JPEG, PNG hoặc WebP hợp lệ.');
    };
    img.src = objectUrl;
  };

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!file || uploading) return;
    if (banners.length >= MAX_BANNERS) {
      toast.error(`Chỉ được lưu tối đa ${MAX_BANNERS} ảnh bìa trang chủ. Vui lòng xóa bớt ảnh cũ trước.`);
      return;
    }
    setUploading(true);
    try {
      const optimizedFile = await prepareImageFileForUpload(file);
      const body = new FormData();
      body.append('file', optimizedFile);
      if (form.title.trim()) body.append('title', form.title.trim());
      if (form.subtitle.trim()) body.append('subtitle', form.subtitle.trim());
      if (form.linkUrl.trim()) body.append('linkUrl', form.linkUrl.trim());
      if (form.sortOrder) body.append('sortOrder', String(form.sortOrder));
      if (uploadCrop) body.append('crop', JSON.stringify(uploadCrop));
      await api.post('/admin/banners', body);
      setFile(null);
      setPreviewMeta(null);
      setUploadCrop(null);
      setForm({ title: '', subtitle: '', linkUrl: '', sortOrder: '' });
      const inputEl = document.getElementById('hero-banner-file-input');
      if (inputEl) inputEl.value = '';
      toast.success('Đã tải ảnh bìa trang chủ lên thành công.');
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setUploading(false);
    }
  };

  const handleToggleActive = async (banner) => {
    try {
      await api.patch(`/admin/banners/${banner.bannerId}`, { isActive: !banner.isActive });
      toast.success(banner.isActive ? 'Đã ẩn ảnh bìa khỏi trang chủ.' : 'Đã hiển thị ảnh bìa trên trang chủ.');
      await load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editing || savingEdit) return;
    setSavingEdit(true);
    try {
      await api.patch(`/admin/banners/${editing.bannerId}`, {
        title: editing.title.trim() || null,
        subtitle: editing.subtitle.trim() || null,
        linkUrl: editing.linkUrl.trim() || null,
        sortOrder: Number(editing.sortOrder || 1),
        isActive: Boolean(editing.isActive),
      });
      if (editing.cropDirty && editing.cropConfig) {
        await api.patch(`/admin/banners/${editing.bannerId}/crop`, {
          crop: editing.cropConfig,
        });
      }
      toast.success(
        editing.cropDirty ? 'Đã cập nhật thông tin và căn chỉnh lại ảnh bìa.' : 'Đã cập nhật thông tin ảnh bìa.'
      );
      setEditing(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSavingEdit(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteId || deleting) return;
    setDeleting(true);
    try {
      await api.delete(`/admin/banners/${deleteId}`);
      toast.success('Đã xóa ảnh bìa.');
      setDeleteId(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  const atLimit = banners.length >= MAX_BANNERS;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="text-[11px] font-medium tracking-[0.2em] text-bronze-text uppercase">
            Hiển thị trang chủ
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-ink">
            Quản lý Ảnh bìa Đầu trang ({banners.length}/{MAX_BANNERS})
          </h1>
          <p className="mt-1 text-xs text-muted-strong">
            Lưu tối đa {MAX_BANNERS} ảnh bìa trong bảng <code className="font-mono">hero_banners</code>. Chỉ chấp nhận ảnh định dạng ngang (chiều rộng &gt; chiều cao, ví dụ 16:9).
          </p>
        </div>
      </div>

      {/* Upload Form */}
      <form onSubmit={handleUpload} className="space-y-4 border border-border bg-canvas p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-serif text-lg font-semibold text-ink">Tải lên ảnh bìa mới</h2>
          {atLimit && (
            <span className="text-xs font-medium text-red-700">
              Đã đạt giới hạn {MAX_BANNERS}/{MAX_BANNERS} ảnh bìa — hãy xóa bớt trước khi tải thêm.
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="sm:col-span-2">
            <label htmlFor="hero-banner-file-input" className="block text-xs font-medium text-ink">
              Tệp ảnh ngang (JPEG / PNG / WebP, tối đa 5 MB) *
            </label>
            <input
              id="hero-banner-file-input"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={atLimit || uploading}
              onChange={handleFileChange}
              className="mt-1.5 block w-full border border-border bg-cream/40 px-3 py-2 text-xs text-ink file:mr-3 file:border-0 file:bg-ink file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-canvas hover:file:bg-bronze-text disabled:opacity-50"
            />
            {previewMeta && (
              <p className="mt-1 text-[11px] font-medium text-emerald-800">
                Hợp lệ (ảnh ngang): {previewMeta.name} — {previewMeta.width} × {previewMeta.height} px (
                {formatFileSize(previewMeta.size)}
                {previewMeta.size > 3.5 * 1024 * 1024 ? ' → tự động tối ưu WebP khi tải lên' : ''})
              </p>
            )}
          </div>
          <Input
            label="Tiêu đề hiển thị (tùy chọn)"
            placeholder="Bộ sưu tập Thu Đông 2026"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
          <Input
            label="Thứ tự (1–10)"
            type="number"
            min={1}
            max={10}
            placeholder={String(Math.min(10, banners.length + 1))}
            value={form.sortOrder}
            onChange={(e) => setForm({ ...form, sortOrder: e.target.value })}
          />
          <div className="sm:col-span-2">
            <Input
              label="Mô tả ngắn (tùy chọn)"
              placeholder="Khám phá các thiết kế giới hạn chính hãng..."
              value={form.subtitle}
              onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
            />
          </div>
          <Input
            label="Đường dẫn nút CTA (tùy chọn)"
            placeholder="/products hoặc /flash-sale"
            value={form.linkUrl}
            onChange={(e) => setForm({ ...form, linkUrl: e.target.value })}
          />
          <div className="flex items-end">
            <Button type="submit" disabled={!file || atLimit} loading={uploading} className="w-full">
              <Upload className="h-4 w-4" aria-hidden="true" />
              Tải ảnh bìa lên
            </Button>
          </div>
        </div>

        {previewUrl && (
          <BrandBannerCropper
            hideHeaderControls
            imageUrl={previewUrl}
            crop={uploadCrop}
            onCropChange={(nextCrop) => setUploadCrop(nextCrop)}
            disabled={uploading}
            title="Căn chỉnh & cắt xén khung hiển thị ảnh bìa (16:9)"
            subtitle="Kéo khung sáng hoặc điều chỉnh thu phóng, dịch ngang/dọc để chọn vùng hiển thị tối ưu cho đầu trang chủ. Ảnh gốc luôn được giữ nguyên để căn chỉnh lại bất cứ lúc nào."
            previewLabel="Xem trước ảnh bìa đầu trang chủ (tỉ lệ 16:9):"
            previewEyebrow="LUCID Fashion Boutique • Đa thương hiệu"
            previewTitle={form.title.trim() || 'Tối giản tinh tế, chuẩn mực đương đại.'}
            previewSubtitle={form.subtitle.trim()}
            ariaLabel="Khung cắt ảnh bìa trang chủ"
          />
        )}
      </form>

      {/* Banner List */}
      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : banners.length === 0 ? (
        <EmptyState
          icon={ImageIcon}
          title="Chưa có ảnh bìa tùy chỉnh nào"
          description="Tải lên tối đa 10 ảnh định dạng ngang để hiển thị băng chuyền ảnh bìa ở đầu trang chủ."
        />
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {banners.map((b) => (
            <div key={b.bannerId} className="overflow-hidden border border-border bg-canvas">
              <div className="relative aspect-[16/9] w-full overflow-hidden bg-ink">
                <img
                  src={b.imageUrl}
                  alt={b.title || `Ảnh bìa #${b.bannerId}`}
                  className="h-full w-full object-cover object-top"
                />
                <div className="absolute top-3 left-3 flex items-center gap-2">
                  <span className="bg-ink/85 px-2.5 py-1 font-mono text-[11px] font-semibold text-canvas">
                    Thứ tự #{b.sortOrder}
                  </span>
                  <span className="bg-black/75 px-2 py-1 font-mono text-[11px] text-neutral-200">
                    {b.width}×{b.height}px
                  </span>
                </div>
                <div className="absolute top-3 right-3">
                  <StatusBadge status={b.isActive ? 'ACTIVE' : 'INACTIVE'} />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-serif text-base font-semibold text-ink">
                    {b.title || '(Dùng tiêu đề mặc định trang chủ)'}
                  </p>
                  {b.subtitle && <p className="mt-0.5 truncate text-xs text-muted-strong">{b.subtitle}</p>}
                  {b.linkUrl && (
                    <p className="mt-0.5 truncate font-mono text-[11px] text-bronze-text">CTA: {b.linkUrl}</p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Button
                    size="xs"
                    variant="subtle"
                    onClick={() =>
                      setEditing({
                        bannerId: b.bannerId,
                        title: b.title || '',
                        subtitle: b.subtitle || '',
                        linkUrl: b.linkUrl || '',
                        sortOrder: String(b.sortOrder),
                        isActive: b.isActive,
                        originalImageUrl: b.originalImageUrl || b.imageUrl,
                        cropConfig: b.cropConfig || null,
                        cropDirty: false,
                      })
                    }
                  >
                    <Crop className="h-3.5 w-3.5" aria-hidden="true" />
                    Căn chỉnh / Sửa
                  </Button>
                  <Button size="xs" variant="subtle" onClick={() => handleToggleActive(b)}>
                    {b.isActive ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    {b.isActive ? 'Ẩn' : 'Hiện'}
                  </Button>
                  <Button size="xs" variant="danger" onClick={() => setDeleteId(b.bannerId)}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Xóa
                  </Button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {editing && (
        <Modal
          open
          onClose={() => !savingEdit && setEditing(null)}
          title="Căn chỉnh & Chỉnh sửa ảnh bìa trang chủ"
          size="lg"
        >
          <form onSubmit={handleSaveEdit} className="space-y-4">
            {editing.originalImageUrl && (
              <BrandBannerCropper
                hideHeaderControls
                imageUrl={editing.originalImageUrl}
                crop={editing.cropConfig}
                onCropChange={(nextCrop, meta) =>
                  setEditing((prev) =>
                    prev
                      ? {
                          ...prev,
                          cropConfig: nextCrop,
                          cropDirty: prev.cropDirty || !meta?.isInitial,
                        }
                      : prev
                  )
                }
                disabled={savingEdit}
                title="Căn chỉnh lại khung hiển thị từ ảnh gốc (16:9)"
                subtitle="Kéo khung sáng hoặc dùng thanh trượt thu phóng / dịch chuyển để lấy góc hiển thị đẹp nhất — ảnh gốc luôn được giữ nguyên không giảm chất lượng."
                previewLabel="Xem trước ảnh bìa đầu trang chủ sau căn chỉnh (tỉ lệ 16:9):"
                previewEyebrow="LUCID Fashion Boutique • Đa thương hiệu"
                previewTitle={editing.title.trim() || 'Tối giản tinh tế, chuẩn mực đương đại.'}
                previewSubtitle={editing.subtitle.trim()}
                ariaLabel="Khung căn chỉnh lại ảnh bìa trang chủ"
              />
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label="Tiêu đề"
                value={editing.title}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
              />
              <Input
                label="Đường dẫn CTA"
                placeholder="/products"
                value={editing.linkUrl}
                onChange={(e) => setEditing({ ...editing, linkUrl: e.target.value })}
              />
            </div>
            <Input
              label="Mô tả ngắn"
              value={editing.subtitle}
              onChange={(e) => setEditing({ ...editing, subtitle: e.target.value })}
            />
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Thứ tự (1–10)"
                type="number"
                min={1}
                max={10}
                required
                value={editing.sortOrder}
                onChange={(e) => setEditing({ ...editing, sortOrder: e.target.value })}
              />
              <Select
                label="Trạng thái"
                value={editing.isActive ? 'true' : 'false'}
                onChange={(e) => setEditing({ ...editing, isActive: e.target.value === 'true' })}
              >
                <option value="true">Hiển thị</option>
                <option value="false">Ẩn</option>
              </Select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setEditing(null)} disabled={savingEdit}>
                Hủy
              </Button>
              <Button type="submit" loading={savingEdit}>
                {editing.cropDirty ? 'Lưu thông tin & Căn chỉnh' : 'Lưu thay đổi'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      <ConfirmDialog
        open={Boolean(deleteId)}
        onClose={() => !deleting && setDeleteId(null)}
        onConfirm={confirmDelete}
        title="Xóa ảnh bìa trang chủ?"
        description="Ảnh bìa sẽ bị xóa khỏi CSDL và hàng đợi dọn dẹp Cloudflare R2."
        confirmLabel="Xóa ảnh bìa"
        danger
        loading={deleting}
      />
    </div>
  );
}

// ==================== AD-19: DEDICATED FLASH SALES TABLE MANAGEMENT ====================
export function AdminFlashSalesPage() {
  const toast = useToast();
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [prodSearch, setProdSearch] = useState('');
  const [products, setProducts] = useState([]);
  const [form, setForm] = useState({
    productId: '',
    title: 'Flash Sale Giới Hạn',
    discountPercent: '20',
    quantityLimit: '15',
    startAt: '',
    endAt: '',
    status: 'ACTIVE',
  });
  const [deleteId, setDeleteId] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/admin/flash-sales', {
        query: { page, limit: 20, status: statusFilter, search },
      });
      setItems(res?.data || []);
      setPagination(res?.pagination || null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [page, statusFilter, search]);

  useEffect(() => {
    load();
  }, [load]);

  const loadCandidateProducts = useCallback(async (keyword = '') => {
    try {
      const res = await api.get('/admin/products', { query: { status: 'ACTIVE', search: keyword, limit: 50 } });
      setProducts(res?.data || []);
    } catch {
      // ignore transient
    }
  }, []);

  const openCreate = () => {
    setEditingId(null);
    setForm({
      productId: '',
      title: 'Flash Sale Giới Hạn',
      discountPercent: '20',
      quantityLimit: '15',
      startAt: toLocalDatetime(Date.now()),
      endAt: toLocalDatetime(Date.now() + 7 * 86400000),
      status: 'ACTIVE',
    });
    setProdSearch('');
    loadCandidateProducts('');
    setModalOpen(true);
  };

  const openEdit = (fs) => {
    setEditingId(fs.flashSaleId);
    setForm({
      productId: String(fs.productId),
      title: fs.title,
      discountPercent: String(Number(fs.discountPercent)),
      quantityLimit: String(fs.quantityLimit),
      startAt: toLocalDatetime(fs.startAt),
      endAt: toLocalDatetime(fs.endAt),
      status: fs.status,
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (saving) return;
    if (new Date(form.startAt) >= new Date(form.endAt)) {
      toast.error('Thời điểm kết thúc phải sau thời điểm bắt đầu.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        title: form.title.trim() || 'Flash Sale',
        discountPercent: Number(form.discountPercent),
        quantityLimit: Number(form.quantityLimit),
        startAt: new Date(form.startAt).toISOString(),
        endAt: new Date(form.endAt).toISOString(),
        status: form.status,
      };
      if (editingId) {
        await api.patch(`/admin/flash-sales/${editingId}`, payload);
        toast.success('Đã cập nhật Flash Sale.');
      } else {
        await api.post('/admin/flash-sales', { ...payload, productId: form.productId });
        toast.success('Đã tạo Flash Sale cho sản phẩm.');
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (fs) => {
    const next = fs.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    try {
      await api.patch(`/admin/flash-sales/${fs.flashSaleId}`, { status: next });
      toast.success(next === 'ACTIVE' ? 'Đã kích hoạt Flash Sale.' : 'Đã tạm dừng Flash Sale.');
      await load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const confirmDelete = async () => {
    if (!deleteId || deleting) return;
    setDeleting(true);
    try {
      await api.delete(`/admin/flash-sales/${deleteId}`);
      toast.success('Đã xóa Flash Sale.');
      setDeleteId(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[11px] font-medium tracking-[0.2em] text-bronze-text uppercase">
            <Zap className="h-3.5 w-3.5" />
            Bảng Flash Sale độc lập
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-ink">Quản lý Flash Sale theo Sản phẩm</h1>
          <p className="mt-1 text-xs text-muted-strong">
            Lưu tại bảng riêng <code className="font-mono">flash_sales</code> (% giảm giá và số suất áp dụng cho từng sản phẩm). Hoàn toàn tách biệt khỏi Voucher — khách hàng có thể cộng dồn thêm mã Voucher khi thanh toán.
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Tạo Flash Sale sản phẩm
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Tìm sản phẩm hoặc tên Flash Sale"
          placeholder="Nhập tên sản phẩm, thương hiệu..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <Select
          label="Lọc trạng thái"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">Tất cả trạng thái</option>
          <option value="ACTIVE">Đang hoạt động</option>
          <option value="DRAFT">Nháp</option>
          <option value="PAUSED">Tạm dừng</option>
          <option value="ENDED">Đã kết thúc</option>
        </Select>
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : items.length === 0 ? (
        <EmptyState
          title="Chưa có sản phẩm Flash Sale nào"
          description="Tạo Flash Sale theo từng sản phẩm với mức % giảm giá và số suất riêng."
        />
      ) : (
        <div className="overflow-x-auto border border-border bg-canvas">
          <table className="w-full min-w-[860px] text-left text-xs">
            <thead className="border-b border-border bg-cream/60 uppercase">
              <tr>
                <th className="px-4 py-3">Sản phẩm</th>
                <th className="px-4 py-3">Chương trình</th>
                <th className="px-4 py-3 text-right">Giảm (%)</th>
                <th className="px-4 py-3 text-right">Giá gốc → Flash Sale</th>
                <th className="px-4 py-3 text-right">Suất áp dụng</th>
                <th className="px-4 py-3">Thời gian</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border tabular-nums">
              {items.map((fs) => {
                const orig = Number(fs.minPrice || 0);
                const pct = Number(fs.discountPercent || 0);
                const salePrice = Math.max(0, orig - Math.round((orig * pct) / 100));
                return (
                  <tr key={fs.flashSaleId}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        {fs.primaryImageUrl ? (
                          <img
                            src={fs.primaryImageUrl}
                            alt={fs.productName}
                            className="h-10 w-8 shrink-0 border border-border object-cover"
                          />
                        ) : (
                          <div className="h-10 w-8 shrink-0 border border-border bg-cream" />
                        )}
                        <div className="min-w-0">
                          <p className="max-w-[210px] truncate font-medium text-ink">{fs.productName}</p>
                          <p className="text-[11px] text-muted-strong">{fs.brandName}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-medium text-ink">{fs.title}</td>
                    <td className="px-4 py-3 text-right font-semibold text-red-700">-{pct}%</td>
                    <td className="px-4 py-3 text-right">
                      <span className="text-muted line-through">{formatVnd(orig)}</span>
                      <span className="ml-1.5 font-semibold text-ink">{formatVnd(salePrice)}</span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {fs.quantityUsed} / {fs.quantityLimit}
                      <span className="block text-[10px] text-muted-strong">Còn {fs.quotaRemaining}</span>
                    </td>
                    <td className="px-4 py-3 text-[11px]">
                      {formatDateTime(fs.startAt)}
                      <br />→ {formatDateTime(fs.endAt)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={fs.status} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button size="xs" variant="subtle" onClick={() => openEdit(fs)}>
                          Sửa
                        </Button>
                        {fs.status !== 'ENDED' && (
                          <Button size="xs" variant="ghost" onClick={() => toggleStatus(fs)}>
                            {fs.status === 'ACTIVE' ? 'Tạm dừng' : 'Kích hoạt'}
                          </Button>
                        )}
                        {fs.quantityUsed === 0 && (
                          <Button size="xs" variant="danger" onClick={() => setDeleteId(fs.flashSaleId)}>
                            Xóa
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pagination pagination={pagination} onPageChange={setPage} />

      <Modal
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={editingId ? 'Chỉnh sửa Flash Sale' : 'Tạo Flash Sale cho sản phẩm'}
        size="md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {!editingId && (
            <>
              <Input
                label="Tìm sản phẩm ACTIVE"
                placeholder="Nhập tên sản phẩm hoặc thương hiệu..."
                value={prodSearch}
                onChange={(e) => {
                  setProdSearch(e.target.value);
                  loadCandidateProducts(e.target.value);
                }}
              />
              <Select
                label="Chọn sản phẩm áp dụng Flash Sale *"
                required
                value={form.productId}
                onChange={(e) => setForm({ ...form, productId: e.target.value })}
              >
                <option value="">-- Chọn sản phẩm --</option>
                {products.map((p) => (
                  <option key={p.productId} value={p.productId}>
                    {p.name} ({p.brandName})
                  </option>
                ))}
              </Select>
            </>
          )}
          <Input
            label="Tên chương trình Flash Sale"
            required
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Phần trăm giảm (%) *"
              type="number"
              min={1}
              max={95}
              step="0.5"
              required
              value={form.discountPercent}
              onChange={(e) => setForm({ ...form, discountPercent: e.target.value })}
            />
            <Input
              label="Số lượng sản phẩm áp dụng *"
              type="number"
              min={1}
              required
              value={form.quantityLimit}
              onChange={(e) => setForm({ ...form, quantityLimit: e.target.value })}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Thời gian bắt đầu *"
              type="datetime-local"
              required
              value={form.startAt}
              onChange={(e) => setForm({ ...form, startAt: e.target.value })}
            />
            <Input
              label="Thời gian kết thúc *"
              type="datetime-local"
              required
              value={form.endAt}
              onChange={(e) => setForm({ ...form, endAt: e.target.value })}
            />
          </div>
          <Select
            label="Trạng thái"
            value={form.status}
            onChange={(e) => setForm({ ...form, status: e.target.value })}
          >
            <option value="ACTIVE">Đang hoạt động</option>
            <option value="DRAFT">Nháp</option>
            <option value="PAUSED">Tạm dừng</option>
            <option value="ENDED">Đã kết thúc</option>
          </Select>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" loading={saving}>
              Lưu Flash Sale
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteId)}
        onClose={() => !deleting && setDeleteId(null)}
        onConfirm={confirmDelete}
        title="Xóa chương trình Flash Sale?"
        description="Chương trình Flash Sale chưa phát sinh đơn hàng này sẽ bị xóa vĩnh viễn."
        confirmLabel="Xóa"
        danger
        loading={deleting}
      />
    </div>
  );
}

// ==================== AD-20: "GỢI Ý CHO BẠN" CAROUSEL CURATION (MAX 15 PRODUCTS) ====================
export function AdminSuggestionsPage() {
  const toast = useToast();
  const [draft, setDraft] = useState([]);
  const [candidates, setCandidates] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [searchLoading, setSearchLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const loadSelected = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/admin/recommended-products');
      setDraft(res?.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadCandidates = useCallback(async (keyword = '') => {
    setSearchLoading(true);
    try {
      const res = await api.get('/admin/products', { query: { status: 'ACTIVE', search: keyword, limit: 30 } });
      setCandidates(res?.data || []);
    } catch {
      // ignore transient
    } finally {
      setSearchLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSelected();
  }, [loadSelected]);

  useEffect(() => {
    const t = window.setTimeout(() => loadCandidates(search), 220);
    return () => window.clearTimeout(t);
  }, [search, loadCandidates]);

  const addProduct = (cand) => {
    if (draft.some((d) => String(d.productId) === String(cand.productId))) return;
    if (draft.length >= MAX_SUGGESTIONS) {
      toast.error(`Băng chuyền "Gợi ý cho bạn" chỉ chứa tối đa ${MAX_SUGGESTIONS} sản phẩm.`);
      return;
    }
    setDraft((prev) => [...prev, cand]);
  };

  const removeProduct = (productId) => {
    setDraft((prev) => prev.filter((d) => String(d.productId) !== String(productId)));
  };

  const moveProduct = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= draft.length) return;
    setDraft((prev) => {
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await api.put('/admin/recommended-products', {
        productIds: draft.map((d) => String(d.productId)),
      });
      setDraft(res?.data || []);
      toast.success(`Đã lưu ${draft.length} sản phẩm cho băng chuyền "Gợi ý cho bạn".`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[11px] font-medium tracking-[0.2em] text-bronze-text uppercase">
            <Sparkles className="h-3.5 w-3.5" />
            Băng chuyền Trang chủ
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-ink">
            Gợi ý cho bạn ({draft.length}/{MAX_SUGGESTIONS})
          </h1>
          <p className="mt-1 text-xs text-muted-strong">
            Quản trị viên hoặc Nhân viên khuyến mãi có thể chọn tối đa {MAX_SUGGESTIONS} sản phẩm đang bán để hiển thị trên băng chuyền điều hướng &lt; &gt; ở trang chủ.
          </p>
        </div>
        <Button onClick={handleSave} loading={saving}>
          Lưu danh sách Gợi ý ({draft.length}/{MAX_SUGGESTIONS})
        </Button>
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadSelected} />
      ) : (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-6">
            <h2 className="text-xs font-semibold tracking-wider text-ink uppercase">
              Đang trưng bày theo thứ tự ({draft.length}/{MAX_SUGGESTIONS})
            </h2>
            {draft.length === 0 ? (
              <p className="border border-dashed border-border bg-canvas p-6 text-xs text-muted-strong">
                Chưa chọn sản phẩm nào. Chọn sản phẩm ở cột bên phải để thêm vào băng chuyền.
              </p>
            ) : (
              <ul className="divide-y divide-border border border-border bg-canvas">
                {draft.map((item, idx) => (
                  <li key={item.productId} className="flex items-center justify-between gap-3 p-2.5 text-xs">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center bg-ink font-mono text-[11px] font-semibold text-canvas">
                        {idx + 1}
                      </span>
                      {item.primaryImageUrl ? (
                        <img
                          src={item.primaryImageUrl}
                          alt={item.name}
                          className="h-10 w-8 shrink-0 border border-border object-cover"
                        />
                      ) : (
                        <div className="h-10 w-8 shrink-0 border border-border bg-cream" />
                      )}
                      <div className="min-w-0">
                        <p className="truncate font-medium text-ink">{item.name}</p>
                        <p className="truncate text-[11px] text-muted-strong">
                          {item.brandName} • {item.categoryName}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        size="xs"
                        variant="subtle"
                        disabled={idx === 0}
                        onClick={() => moveProduct(idx, -1)}
                        aria-label={`Đưa ${item.name} lên`}
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="xs"
                        variant="subtle"
                        disabled={idx === draft.length - 1}
                        onClick={() => moveProduct(idx, 1)}
                        aria-label={`Đưa ${item.name} xuống`}
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        size="xs"
                        variant="subtle"
                        onClick={() => removeProduct(item.productId)}
                        aria-label={`Gỡ ${item.name}`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-3 lg:col-span-6">
            <h2 className="text-xs font-semibold tracking-wider text-ink uppercase">
              Tìm sản phẩm đang bán (ACTIVE) để thêm
            </h2>
            <Input
              placeholder="Nhập tên sản phẩm hoặc thương hiệu..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {searchLoading ? (
              <LoadingSkeleton rows={4} />
            ) : candidates.length === 0 ? (
              <p className="py-4 text-xs text-muted-strong">Không tìm thấy sản phẩm phù hợp.</p>
            ) : (
              <div className="max-h-[540px] divide-y divide-border overflow-y-auto border border-border bg-canvas">
                {candidates.map((cand) => {
                  const picked = draft.some((d) => String(d.productId) === String(cand.productId));
                  const full = draft.length >= MAX_SUGGESTIONS;
                  return (
                    <div key={cand.productId} className="flex items-center justify-between gap-3 p-2.5 text-xs">
                      <div className="flex min-w-0 items-center gap-2.5">
                        {cand.primaryImageUrl ? (
                          <img
                            src={cand.primaryImageUrl}
                            alt={cand.name}
                            className="h-10 w-8 shrink-0 border border-border object-cover"
                          />
                        ) : (
                          <div className="h-10 w-8 shrink-0 border border-border bg-cream" />
                        )}
                        <div className="min-w-0">
                          <p className="truncate font-medium text-ink">{cand.name}</p>
                          <p className="truncate text-[11px] text-muted-strong">
                            {cand.brandName} • {cand.categoryName}
                          </p>
                        </div>
                      </div>
                      <Button
                        size="xs"
                        variant={picked ? 'secondary' : 'primary'}
                        disabled={picked || full}
                        onClick={() => addProduct(cand)}
                      >
                        {picked ? 'Đã chọn' : '+ Thêm'}
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
