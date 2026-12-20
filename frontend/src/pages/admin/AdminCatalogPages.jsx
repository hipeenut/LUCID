import { ReferenceManager } from '../../components/admin/ReferenceManager.jsx';
import { LifecycleDelete } from '../../components/admin/LifecycleDelete.jsx';
import { BrandBannerCropper } from '../../components/admin/BrandBannerCropper.jsx';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Upload, Trash2, Layers, Eye, EyeOff, Edit3, Star, ArrowUp, ArrowDown, X } from 'lucide-react';
import { api } from '../../services/apiClient.js';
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
import { formatDateTime, formatVnd, GENDER_LABELS } from '../../utils/format.js';
import { prepareImageFileForUpload } from '../../utils/imageUpload.js';

function slugify(str) {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// ==================== AD-02: ADMIN PRODUCTS ====================
const MAX_RECOMMENDED_SLOTS = 15;

export function AdminProductsPage() {
  const { hasRole } = useAuth();
  const isAdmin = hasRole('ADMIN');
  const toast = useToast();
  const [products, setProducts] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [categories, setCategories] = useState([]);
  const [brands, setBrands] = useState([]);
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.get('search') || '';
  const status = searchParams.get('status') || '';
  const page = Math.max(1, Number(searchParams.get('page')) || 1);
  const updateFilters = (patch) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([k, v]) => {
      if (v && !(k === 'page' && Number(v) <= 1)) next.set(k, String(v));
      else next.delete(k);
    });
    setSearchParams(next, { replace: true });
  };
  const setSearch = (val) => updateFilters({ search: val, page: 1 });
  const setStatus = (val) => updateFilters({ status: val, page: 1 });
  const setPage = (val) => updateFilters({ page: val });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [recommended, setRecommended] = useState([]);
  const [recModalOpen, setRecModalOpen] = useState(false);
  const [recDraft, setRecDraft] = useState([]);
  const [recSearch, setRecSearch] = useState('');
  const [recCandidates, setRecCandidates] = useState([]);
  const [recSearchLoading, setRecSearchLoading] = useState(false);
  const [recSaving, setRecSaving] = useState(false);
  const [form, setForm] = useState({
    name: '',
    slug: '',
    categoryId: '',
    brandId: '',
    gender: 'UNISEX',
    status: 'ACTIVE',
    description: '',
  });

  const loadRecommended = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const rRes = await api.get('/admin/recommended-products');
      setRecommended(rRes?.data || []);
    } catch {
      // Keep UI responsive even if recommended list fails to preload
    }
  }, [isAdmin]);

  useEffect(() => {
    Promise.all([api.get('/admin/categories'), api.get('/admin/brands')])
      .then(([cRes, bRes]) => {
        setCategories(cRes?.data || []);
        setBrands(bRes?.data || []);
      })
      .catch(() => {});
    loadRecommended();
  }, [loadRecommended]);

  useEffect(() => {
    if (!recModalOpen || !isAdmin) return undefined;
    let cancelled = false;
    setRecSearchLoading(true);
    api
      .get('/admin/products', { query: { search: recSearch.trim(), status: 'ACTIVE', page: 1, limit: 12 } })
      .then((res) => {
        if (!cancelled) setRecCandidates(res?.data || []);
      })
      .catch(() => {
        if (!cancelled) setRecCandidates([]);
      })
      .finally(() => {
        if (!cancelled) setRecSearchLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [recModalOpen, recSearch, isAdmin]);

  const openRecModal = () => {
    setRecDraft(recommended);
    setRecSearch('');
    setRecModalOpen(true);
  };

  const handleAddToDraft = (p) => {
    if (recDraft.some((item) => String(item.productId) === String(p.productId))) return;
    if (recDraft.length >= MAX_RECOMMENDED_SLOTS) {
      toast.info(`Chỉ được chọn tối đa ${MAX_RECOMMENDED_SLOTS} sản phẩm đề xuất.`);
      return;
    }
    setRecDraft((prev) => [
      ...prev,
      {
        slot: prev.length + 1,
        productId: p.productId,
        name: p.name,
        slug: p.slug,
        brandName: p.brandName,
        categoryName: p.categoryName,
        primaryImageUrl: p.primaryImageUrl,
        status: p.status,
      },
    ]);
  };

  const handleMoveDraft = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= recDraft.length) return;
    setRecDraft((prev) => {
      const next = [...prev];
      [next[idx], next[target]] = [next[target], next[idx]];
      return next.map((item, i) => ({ ...item, slot: i + 1 }));
    });
  };

  const handleRemoveDraft = (productId) => {
    setRecDraft((prev) =>
      prev
        .filter((item) => String(item.productId) !== String(productId))
        .map((item, i) => ({ ...item, slot: i + 1 }))
    );
  };

  const handleSaveRecommended = async () => {
    setRecSaving(true);
    try {
      const res = await api.put('/admin/recommended-products', {
        productIds: recDraft.map((item) => String(item.productId)),
      });
      setRecommended(res?.data || []);
      setRecModalOpen(false);
      toast.success(`Đã lưu ${(res?.data || []).length}/${MAX_RECOMMENDED_SLOTS} sản phẩm đề xuất trang chủ.`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setRecSaving(false);
    }
  };

  const handleQuickToggleRecommended = async (p) => {
    if (!isAdmin || recSaving) return;
    const exists = recommended.some((item) => String(item.productId) === String(p.productId));
    if (!exists && recommended.length >= MAX_RECOMMENDED_SLOTS) {
      toast.info(`Đã đủ ${MAX_RECOMMENDED_SLOTS}/${MAX_RECOMMENDED_SLOTS} sản phẩm đề xuất. Mở bảng Quản lý đề xuất để thay thế.`);
      openRecModal();
      return;
    }
    const nextIds = exists
      ? recommended.filter((item) => String(item.productId) !== String(p.productId)).map((i) => String(i.productId))
      : [...recommended.map((i) => String(i.productId)), String(p.productId)];
    setRecSaving(true);
    try {
      const res = await api.put('/admin/recommended-products', { productIds: nextIds });
      setRecommended(res?.data || []);
      toast.success(
        exists
          ? `Đã bỏ "${p.name}" khỏi Sản phẩm đề xuất.`
          : `Đã thêm "${p.name}" vào vị trí #${(res?.data || []).length} Sản phẩm đề xuất.`
      );
    } catch (err) {
      toast.error(err.message);
    } finally {
      setRecSaving(false);
    }
  };

  const load = useCallback(async ({ signal } = {}) => {
    setLoading(true);
    setLoadError(null);
    try {
      const pRes = await api.get('/admin/products', { signal, query: { search, status, page, limit: 15 } });
      if (signal?.aborted) return;
      setProducts(pRes?.data || []);
      setPagination(pRes?.pagination || null);
    } catch (err) {
      if (signal?.aborted) return;
      setLoadError(err.message || 'Không thể tải danh sách sản phẩm.');
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [search, status, page]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => load({ signal: controller.signal }), search ? 250 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [load, search]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      name: '',
      slug: '',
      categoryId: categories[0]?.categoryId || '',
      brandId: brands[0]?.brandId || '',
      gender: 'UNISEX',
      status: 'ACTIVE',
      description: '',
    });
    setModalOpen(true);
  };

  const openEdit = (p) => {
    setEditing(p);
    setForm({
      name: p.name,
      slug: p.slug,
      categoryId: String(p.categoryId),
      brandId: String(p.brandId),
      gender: p.gender,
      status: p.status,
      description: p.description || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editing) {
        await api.patch(`/admin/products/${editing.productId}`, form);
        toast.success('Đã cập nhật sản phẩm.');
      } else {
        await api.post('/admin/products', form);
        toast.success('Đã tạo sản phẩm mới.');
      }
      setModalOpen(false);
      await Promise.all([load(), loadRecommended()]);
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
          <p className="text-[11px] font-medium tracking-[0.2em] text-bronze-text uppercase">Danh mục sản phẩm</p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-ink">Quản lý Sản phẩm</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {isAdmin && (
            <Button variant="secondary" size="sm" onClick={openRecModal}>
              <Star className="h-4 w-4 text-bronze-text" aria-hidden="true" />
              Gợi ý cho bạn ({recommended.length}/{MAX_RECOMMENDED_SLOTS})
            </Button>
          )}
          <Button size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Thêm sản phẩm
          </Button>
        </div>
      </div>

      <div className="admin-toolbar">
        <Input
          label="Tìm sản phẩm"
          placeholder="Tìm tên sản phẩm..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select
          label="Lọc trạng thái"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">Tất cả trạng thái</option>
          <option value="ACTIVE">Đang bán</option>
          <option value="INACTIVE">Ngừng bán</option>
        </Select>
        {isAdmin && <LifecycleDelete kind="products" records={products.map(p => ({ id: p.productId, name: p.name }))} onDone={load} />}
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={load} />
      ) : products.length === 0 ? (
        <EmptyState title="Không tìm thấy sản phẩm phù hợp" />
      ) : (
        <div className="overflow-x-auto border border-border bg-canvas">
          <table className="w-full min-w-[940px] text-left text-xs">
            <thead className="border-b border-border bg-cream/60 uppercase">
              <tr>
                <th className="px-4 py-3">Sản phẩm</th>
                <th className="px-4 py-3">Danh mục</th>
                <th className="px-4 py-3">Thương hiệu</th>
                <th className="px-4 py-3">Giới tính</th>
                <th className="px-4 py-3 text-right">Số SKU</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {products.map((p) => {
                const recSlot = recommended.find((item) => String(item.productId) === String(p.productId))?.slot;
                return (
                <tr key={p.productId}>
                  <td data-label="Sản phẩm" className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <p className="font-medium text-ink">{p.name}</p>
                      {recSlot && (
                        <span className="inline-flex items-center gap-1 border border-bronze/40 bg-cream px-1.5 py-0.5 text-[10px] font-semibold text-bronze-text">
                          <Star className="h-3 w-3 fill-current" aria-hidden="true" />
                          Gợi ý #{recSlot}
                        </span>
                      )}
                    </div>
                    <p className="font-mono text-[11px] text-muted-strong">{p.slug}</p>
                  </td>
                  <td data-label="Danh mục" className="px-4 py-3">{p.categoryName}</td>
                  <td data-label="Thương hiệu" className="px-4 py-3">{p.brandName}</td>
                  <td data-label="Giới tính" className="px-4 py-3">{GENDER_LABELS[p.gender] || p.gender}</td>
                  <td data-label="Số SKU" className="px-4 py-3 text-right tabular-nums">{p.variantCount ?? '—'}</td>
                  <td data-label="Trạng thái" className="px-4 py-3">
                    <StatusBadge status={p.status} />
                  </td>
                  <td data-label="Thao tác" className="px-4 py-3 text-right">
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      {isAdmin && p.status === 'ACTIVE' && (
                        <Button
                          variant={recSlot ? 'primary' : 'subtle'}
                          size="xs"
                          disabled={recSaving}
                          onClick={() => handleQuickToggleRecommended(p)}
                          aria-label={recSlot ? `Bỏ đề xuất ${p.name}` : `Chọn đề xuất ${p.name}`}
                        >
                          <Star className={`h-3.5 w-3.5 ${recSlot ? 'fill-current' : ''}`} aria-hidden="true" />
                          {recSlot ? `#${recSlot}` : 'Đề xuất'}
                        </Button>
                      )}
                      <ButtonLink to={`/admin/variants?productId=${p.productId}`} variant="subtle" size="xs">
                        <Layers className="h-3.5 w-3.5" aria-hidden="true" />
                        SKU &amp; Ảnh
                      </ButtonLink>
                      {isAdmin && <LifecycleDelete kind="products" id={p.productId} name={p.name} onDone={load} />}
                      <Button variant="secondary" size="xs" onClick={() => openEdit(p)}>
                        <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                        Sửa
                      </Button>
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
        onClose={() => setModalOpen(false)}
        title={editing ? 'Chỉnh sửa sản phẩm' : 'Thêm sản phẩm mới'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <Input
            label="Tên sản phẩm"
            required
            value={form.name}
            onChange={(e) =>
              setForm({
                ...form,
                name: e.target.value,
                slug: editing ? form.slug : slugify(e.target.value),
              })
            }
          />
          <Input
            label="Slug URL"
            required
            value={form.slug}
            onChange={(e) => setForm({ ...form, slug: e.target.value })}
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Danh mục"
              required
              value={form.categoryId}
              onChange={(e) => setForm({ ...form, categoryId: e.target.value })}
            >
              {categories.map((c) => (
                <option key={c.categoryId} value={c.categoryId}>
                  {c.name}
                </option>
              ))}
            </Select>
            <Select
              label="Thương hiệu"
              required
              value={form.brandId}
              onChange={(e) => setForm({ ...form, brandId: e.target.value })}
            >
              {brands.map((b) => (
                <option key={b.brandId} value={b.brandId}>
                  {b.name}
                </option>
              ))}
            </Select>
            <Select label="Giới tính" value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })}>
              <option value="WOMEN">Nữ</option>
              <option value="MEN">Nam</option>
              <option value="UNISEX">Unisex</option>
              <option value="UNKNOWN">Chưa xác định</option>
            </Select>
            <Select label="Trạng thái" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="ACTIVE">Đang bán</option>
              <option value="INACTIVE">Ngừng bán</option>
            </Select>
          </div>
          <Textarea
            label="Mô tả chi tiết"
            rows={3}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" loading={saving}>
              Lưu sản phẩm
            </Button>
          </div>
        </form>
      </Modal>

      {isAdmin && (
        <Modal
          open={recModalOpen}
          onClose={() => setRecModalOpen(false)}
          title={`Chọn tối đa ${MAX_RECOMMENDED_SLOTS} sản phẩm "Gợi ý cho bạn"`}
          subtitle={`Đã chọn ${recDraft.length}/${MAX_RECOMMENDED_SLOTS} vị trí băng chuyền trang chủ (#1 đến #${MAX_RECOMMENDED_SLOTS}). Chỉ áp dụng sản phẩm đang bán (ACTIVE).`}
          size="lg"
        >
          <div className="space-y-4">
            <div>
              <h3 className="text-xs font-semibold tracking-wider text-ink uppercase">
                Danh sách đang chọn ({recDraft.length}/{MAX_RECOMMENDED_SLOTS})
              </h3>
              {recDraft.length === 0 ? (
                <p className="mt-2 border border-dashed border-border p-4 text-xs text-muted-strong">
                  Chưa chọn sản phẩm đề xuất nào. Tìm và chọn tối đa {MAX_RECOMMENDED_SLOTS} sản phẩm ở bên dưới.
                </p>
              ) : (
                <ul className="mt-2 max-h-52 divide-y divide-border overflow-y-auto border border-border">
                  {recDraft.map((item, idx) => (
                    <li key={item.productId} className="flex items-center justify-between gap-3 p-2 text-xs">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center bg-ink font-mono text-[11px] font-semibold text-canvas">
                          {idx + 1}
                        </span>
                        {item.primaryImageUrl ? (
                          <img
                            src={item.primaryImageUrl}
                            alt={item.name}
                            className="h-9 w-7 shrink-0 border border-border object-cover"
                          />
                        ) : (
                          <div className="h-9 w-7 shrink-0 border border-border bg-cream" />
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
                          variant="subtle"
                          size="xs"
                          disabled={idx === 0}
                          onClick={() => handleMoveDraft(idx, -1)}
                          aria-label={`Đưa ${item.name} lên vị trí ${idx}`}
                        >
                          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          variant="subtle"
                          size="xs"
                          disabled={idx === recDraft.length - 1}
                          onClick={() => handleMoveDraft(idx, 1)}
                          aria-label={`Đưa ${item.name} xuống vị trí ${idx + 2}`}
                        >
                          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                        <Button
                          variant="subtle"
                          size="xs"
                          onClick={() => handleRemoveDraft(item.productId)}
                          aria-label={`Xóa ${item.name} khỏi sản phẩm đề xuất`}
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-2 border-t border-border pt-3">
              <Input
                label="Tìm sản phẩm đang bán (ACTIVE) để thêm vào đề xuất"
                placeholder="Nhập tên sản phẩm hoặc thương hiệu..."
                value={recSearch}
                onChange={(e) => setRecSearch(e.target.value)}
              />
              {recSearchLoading ? (
                <LoadingSkeleton rows={3} />
              ) : recCandidates.length === 0 ? (
                <p className="py-3 text-xs text-muted-strong">Không tìm thấy sản phẩm ACTIVE phù hợp.</p>
              ) : (
                <div className="max-h-40 divide-y divide-border overflow-y-auto border border-border">
                  {recCandidates.map((cand) => {
                    const alreadyPicked = recDraft.some((item) => String(item.productId) === String(cand.productId));
                    const isFull = recDraft.length >= MAX_RECOMMENDED_SLOTS;
                    return (
                      <div key={cand.productId} className="flex items-center justify-between gap-3 p-2 text-xs">
                        <div className="flex min-w-0 items-center gap-2.5">
                          {cand.primaryImageUrl ? (
                            <img
                              src={cand.primaryImageUrl}
                              alt={cand.name}
                              className="h-9 w-7 shrink-0 border border-border object-cover"
                            />
                          ) : (
                            <div className="h-9 w-7 shrink-0 border border-border bg-cream" />
                          )}
                          <div className="min-w-0">
                            <p className="truncate font-medium text-ink">{cand.name}</p>
                            <p className="truncate text-[11px] text-muted-strong">
                              {cand.brandName} • {cand.categoryName}
                            </p>
                          </div>
                        </div>
                        <Button
                          variant={alreadyPicked ? 'secondary' : 'primary'}
                          size="xs"
                          disabled={alreadyPicked || isFull}
                          onClick={() => handleAddToDraft(cand)}
                        >
                          {alreadyPicked ? 'Đã chọn' : '+ Chọn'}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="sticky bottom-0 -mx-6 -mb-6 flex justify-end gap-2 border-t border-border bg-canvas px-6 py-3">
              <Button variant="secondary" onClick={() => setRecModalOpen(false)}>
                Hủy
              </Button>
              <Button onClick={handleSaveRecommended} loading={recSaving}>
                Lưu sản phẩm đề xuất
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ==================== AD-05: VARIANTS (SKU) & IMAGE UPLOAD ====================
export function AdminVariantsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();
  const [products, setProducts] = useState([]);
  const [colors, setColors] = useState([]);
  const [sizes, setSizes] = useState([]);
  const [selectedProductId, setSelectedProductId] = useState(searchParams.get('productId') || '');
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);

  const [newVar, setNewVar] = useState({ colorId: '', sizeId: '', sku: '', sellingPrice: '590000.00', lowStockThreshold: 5 });
  const [creatingVar, setCreatingVar] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [gallerySaving, setGallerySaving] = useState(false);
  const [priceDraft, setPriceDraft] = useState(null);
  const [savingPrice, setSavingPrice] = useState(false);
  const [colorModalOpen, setColorModalOpen] = useState(false);
  const [colorForm, setColorForm] = useState({ name: '', hexCode: '#111111' });
  const [savingColor, setSavingColor] = useState(false);
  const [sizeModalOpen, setSizeModalOpen] = useState(false);
  const [sizeForm, setSizeForm] = useState({ sizeCode: '', sizeType: 'CLOTHING', sortOrder: '0' });
  const [savingSize, setSavingSize] = useState(false);
  const [prodSearch, setProdSearch] = useState('');
  const [deleteImageId, setDeleteImageId] = useState(null);
  const [deletingImage, setDeletingImage] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        const response = await api.get('/admin/products', { signal, query: { search: prodSearch, limit: 100 } });
        if (signal.aborted) return;
        const list = response.data || [];
        setProducts(list);
        if (list.length) setSelectedProductId(current => current || String(list[0].productId));
        else setLoading(false);
      } catch (err) {
        if (!signal.aborted) {
          toast.error(err.message);
          setLoading(false);
        }
      }
    }, prodSearch ? 250 : 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [prodSearch, toast]);

  useEffect(() => {
    Promise.all([api.get('/admin/colors'), api.get('/admin/sizes')])
      .then(([cRes, sRes]) => {
        setColors(cRes?.data || []);
        setSizes(sRes?.data || []);
        setNewVar((prev) => ({
          ...prev,
          colorId: prev.colorId || String(cRes?.data?.[0]?.colorId || ''),
          sizeId: prev.sizeId || String(sRes?.data?.[0]?.sizeId || ''),
        }));
      })
      .catch((err) => {
        toast.error(err.message);
        setLoading(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadDetail = useCallback(async ({ signal } = {}) => {
    if (!selectedProductId) return;
    setLoading(true);
    try {
      const res = await api.get(`/admin/products/${selectedProductId}`, { signal });
      if (!signal?.aborted) setDetail(res);
    } catch (err) {
      if (!signal?.aborted) {
        setDetail(null);
        toast.error(err.message);
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [selectedProductId, toast]);

  useEffect(() => {
    const controller = new AbortController();
    loadDetail({ signal: controller.signal });
    return () => controller.abort();
  }, [loadDetail]);

  const handleAddVariant = async (e) => {
    e.preventDefault();
    setCreatingVar(true);
    try {
      await api.post(`/admin/products/${selectedProductId}/variants`, {
        colorId: newVar.colorId,
        sizeId: newVar.sizeId,
        sku: newVar.sku.trim(),
        sellingPrice: newVar.sellingPrice,
        lowStockThreshold: Number(newVar.lowStockThreshold || 5),
      });
      toast.success('Đã thêm biến thể SKU mới.');
      setNewVar((prev) => ({ ...prev, sku: '' }));
      await loadDetail();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setCreatingVar(false);
    }
  };

  const handleToggleVariant = async (v) => {
    try {
      await api.patch(`/admin/variants/${v.variantId}`, {
        status: v.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
      });
      toast.success('Đã cập nhật trạng thái SKU.');
      await loadDetail();
    } catch (err) {
      toast.error(err.message);
    }
  };

  const savePrice = async (e) => {
    e.preventDefault(); if (savingPrice) return;
    setSavingPrice(true);
    try {
      await api.patch(`/admin/variants/${priceDraft.variantId}`, { sellingPrice: priceDraft.sellingPrice });
      toast.success('Đã cập nhật giá bán SKU. Giá đơn cũ được giữ nguyên.');
      setPriceDraft(null); await loadDetail();
    } catch (err) { toast.error(err.message); }
    finally { setSavingPrice(false); }
  };

  const saveGallery = async (images, primaryImageId) => {
    if (gallerySaving) return;
    setGallerySaving(true);
    try {
      await api.patch(`/admin/products/${selectedProductId}/images`, {imageIds:images.map(i=>i.imageId),primaryImageId});
      toast.success('Đã lưu thứ tự và ảnh chính.');await loadDetail();
    } catch(err){toast.error(err.message);} finally{setGallerySaving(false);}
  };
  const moveImage = (index, delta) => {
    const images=[...detail.images];[images[index],images[index+delta]]=[images[index+delta],images[index]];
    return saveGallery(images,images.find(i=>i.isPrimary)?.imageId || images[0].imageId);
  };
  const handleUploadImage = async (e) => {
    const files=Array.from(e.target.files || []);if(!files.length || !selectedProductId || uploading)return;
    setUploading(true);
    try {
      for(let index=0;index<files.length;index++){
        const optimizedFile = await prepareImageFileForUpload(files[index]);
        const formData=new FormData();formData.append('file',optimizedFile);
        formData.append('isPrimary',String((detail?.images?.length || 0)===0 && index===0));
        formData.append('sortOrder',String((detail?.images?.length || 0)+index));
        await api.post(`/admin/products/${selectedProductId}/images`,formData);
      }
      toast.success('Đã tải hình ảnh lên.');
    }catch(err){toast.error(err.message);}finally{await loadDetail();setUploading(false);e.target.value='';}
  };

  const handleReplaceImage = async (e, imageId) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    if (!file || uploading || gallerySaving) return;
    setUploading(true);
    try {
      const optimizedFile = await prepareImageFileForUpload(file);
      const body = new FormData();
      body.append('file', optimizedFile);
      await api.patch(`/admin/images/${imageId}`, body);
      await loadDetail();
      toast.success('Đã thay ảnh sản phẩm.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      input.value = '';
      setUploading(false);
    }
  };

  const handleCreateColor = async (e) => {
    e.preventDefault();
    if (savingColor) return;
    setSavingColor(true);
    try {
      const created = await api.post('/admin/colors', {
        name: colorForm.name.trim(),
        hexCode: colorForm.hexCode.trim() || null,
      });
      const cRes = await api.get('/admin/colors');
      setColors(cRes?.data || []);
      setNewVar((prev) => ({ ...prev, colorId: String(created.colorId) }));
      setColorForm({ name: '', hexCode: '#111111' });
      setColorModalOpen(false);
      toast.success('Đã thêm màu sắc mới.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSavingColor(false);
    }
  };

  const handleCreateSize = async (e) => {
    e.preventDefault();
    if (savingSize) return;
    setSavingSize(true);
    try {
      const created = await api.post('/admin/sizes', {
        sizeCode: sizeForm.sizeCode.trim(),
        sizeType: sizeForm.sizeType,
        sortOrder: Number(sizeForm.sortOrder || 0),
      });
      const sRes = await api.get('/admin/sizes');
      setSizes(sRes?.data || []);
      setNewVar((prev) => ({ ...prev, sizeId: String(created.sizeId) }));
      setSizeForm({ sizeCode: '', sizeType: 'CLOTHING', sortOrder: '0' });
      setSizeModalOpen(false);
      toast.success('Đã thêm kích cỡ mới.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSavingSize(false);
    }
  };

  const confirmDeleteImage = async () => {
    if (!deleteImageId) return;
    setDeletingImage(true);
    try {
      await api.delete(`/admin/images/${deleteImageId}`);
      toast.success('Đã xóa ảnh sản phẩm.');
      setDeleteImageId(null);
      await loadDetail();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setDeletingImage(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="text-[11px] font-medium tracking-[0.2em] text-bronze-text uppercase">Biến thể &amp; Hình ảnh</p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-ink">Quản lý Biến thể SKU &amp; Hình ảnh</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => setColorModalOpen(true)}>
            <Plus className="h-4 w-4" />
            Thêm màu sắc
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setSizeModalOpen(true)}>
            <Plus className="h-4 w-4" />
            Thêm kích cỡ
          </Button>
        </div>
      </div>

      <div className="grid max-w-2xl grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label="Tìm nhanh sản phẩm"
          placeholder="Nhập tên sản phẩm hoặc thương hiệu…"
          value={prodSearch}
          onChange={(e) => setProdSearch(e.target.value)}
        />
        <Select
          label="Chọn sản phẩm"
          value={selectedProductId}
          onChange={(e) => {
            if (e.target.value !== selectedProductId) setLoading(true);
            setSelectedProductId(e.target.value);
            setSearchParams({ productId: e.target.value });
          }}
        >
          {detail && !products.some((p) => String(p.productId) === String(selectedProductId)) && (
            <option value={selectedProductId}>
              {detail.name} ({detail.brandName || ''})
            </option>
          )}
          {products.map((p) => (
            <option key={p.productId} value={p.productId}>
              {p.name} ({p.brandName})
            </option>
          ))}
        </Select>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <details className="w-full border border-border p-3 sm:flex-1">
          <summary className="cursor-pointer text-sm font-medium">Quản lý màu sắc</summary>
          <div className="mt-2 space-y-2">
            <LifecycleDelete kind="colors" records={colors.map(c => ({ id: c.colorId, name: c.name }))} onDone={async () => { setColors((await api.get('/admin/colors')).data || []); await loadDetail(); }} />
            <ul className="max-h-64 overflow-auto divide-y divide-border">{colors.map(c => <li key={c.colorId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><span>{c.name} <StatusBadge status={c.status} /></span><LifecycleDelete kind="colors" id={c.colorId} name={c.name} onDone={async () => { setColors((await api.get('/admin/colors')).data || []); await loadDetail(); }} /></li>)}</ul>
          </div>
        </details>
        <details className="w-full border border-border p-3 sm:flex-1">
          <summary className="cursor-pointer text-sm font-medium">Quản lý kích cỡ</summary>
          <div className="mt-2 space-y-2">
            <LifecycleDelete kind="sizes" records={sizes.map(s => ({ id: s.sizeId, name: s.sizeCode }))} onDone={async () => { setSizes((await api.get('/admin/sizes')).data || []); await loadDetail(); }} />
            <ul className="max-h-64 overflow-auto divide-y divide-border">{sizes.map(s => <li key={s.sizeId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm"><span>{s.sizeCode} <StatusBadge status={s.status} /></span><LifecycleDelete kind="sizes" id={s.sizeId} name={s.sizeCode} onDone={async () => { setSizes((await api.get('/admin/sizes')).data || []); await loadDetail(); }} /></li>)}</ul>
          </div>
        </details>
      </div>
      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : detail ? (
        <div className="space-y-8">
          {/* Add Variant Form */}
          <form onSubmit={handleAddVariant} className="grid grid-cols-1 gap-3 border border-border bg-canvas p-5 sm:grid-cols-6">
            <Select label="Màu sắc" value={newVar.colorId} onChange={(e) => setNewVar({ ...newVar, colorId: e.target.value })}>
              {colors.filter(c => c.status !== 'INACTIVE').map((c) => (
                <option key={c.colorId} value={c.colorId}>
                  {c.name}
                </option>
              ))}
            </Select>
            <Select label="Kích cỡ" value={newVar.sizeId} onChange={(e) => setNewVar({ ...newVar, sizeId: e.target.value })}>
              {sizes.filter(s => s.status !== 'INACTIVE').map((s) => (
                <option key={s.sizeId} value={s.sizeId}>
                  {s.sizeCode}
                </option>
              ))}
            </Select>
            <Input
              label="Mã SKU"
              required
              placeholder="LCD-NEW-M"
              value={newVar.sku}
              onChange={(e) => setNewVar({ ...newVar, sku: e.target.value })}
            />
            <Input
              label="Giá bán (VND)"
              required
              value={newVar.sellingPrice}
              onChange={(e) => setNewVar({ ...newVar, sellingPrice: e.target.value })}
            />
            <Input
              label="Ngưỡng cảnh báo"
              type="number"
              min="0"
              value={newVar.lowStockThreshold}
              onChange={(e) => setNewVar({ ...newVar, lowStockThreshold: e.target.value })}
            />
            <div className="flex items-end">
              <Button type="submit" className="w-full" loading={creatingVar}>
                Thêm SKU
              </Button>
            </div>
          </form>

          <LifecycleDelete kind="variants" records={(detail.variants || []).map(v => ({id:v.variantId,name:v.sku}))} onDone={loadDetail} />
          {/* Variants Table */}
          <div className="overflow-x-auto border border-border bg-canvas">
            <table className="w-full min-w-[720px] text-left text-xs">
              <thead className="border-b border-border bg-cream/60 uppercase">
                <tr>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Màu / Size</th>
                  <th className="px-4 py-3 text-right">Giá bán</th>
                  <th className="px-4 py-3 text-right">Giá vốn BQ</th>
                  <th className="px-4 py-3 text-right">Tồn khả dụng</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {(detail.variants || []).map((v) => (
                  <tr key={v.variantId}>
                    <td data-label="SKU" className="px-4 py-3 font-mono font-medium">{v.sku}</td>
                    <td data-label="Màu / Size" className="px-4 py-3">
                      {v.colorName} / {v.sizeCode}
                    </td>
                    <td data-label="Giá bán" className="px-4 py-3 text-right font-medium">{formatVnd(v.sellingPrice)} <Button size="xs" variant="subtle" onClick={() => setPriceDraft({variantId:v.variantId,sellingPrice:v.sellingPrice})}>Sửa giá</Button></td>
                    <td data-label="Giá vốn BQ" className="px-4 py-3 text-right text-muted-strong">{formatVnd(v.averageCost || 0)}</td>
                    <td data-label="Tồn khả dụng" className="px-4 py-3 text-right font-semibold">{v.quantityAvailable}</td>
                    <td data-label="Trạng thái" className="px-4 py-3">
                      <StatusBadge status={v.status} />
                    </td>
                    <td data-label="Thao tác" className="px-4 py-3 text-right">
                      <LifecycleDelete kind="variants" id={v.variantId} name={v.sku} onDone={loadDetail} />
                      <Button variant="subtle" size="xs" onClick={() => handleToggleVariant(v)}>
                        {v.status === 'ACTIVE' ? 'Ngừng bán' : 'Kích hoạt'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Product Images */}
          <section className="border border-border bg-canvas p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-serif text-2xl font-semibold text-ink">Hình ảnh sản phẩm</h2>
              <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-2 border border-ink bg-ink px-4 text-xs font-medium tracking-wider text-canvas uppercase hover:bg-neutral-800">
                <Upload className="h-3.5 w-3.5" />
                {uploading ? 'Đang tải...' : 'Tải ảnh lên'}
                <input
                  type="file"
                  multiple
                  aria-label="Tải ảnh sản phẩm"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleUploadImage}
                  disabled={uploading || gallerySaving}
                  className="sr-only"
                />
              </label>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
              {(detail.images || []).map((img,index) => (
                <div key={img.imageId} className="border border-border bg-cream">
                  <img src={img.imageUrl} alt={img.altText || detail.name} loading="lazy" decoding="async" className="aspect-[3/4] w-full object-cover" />
                  <div className="flex flex-wrap gap-1 p-2">
                    <label className={`relative cursor-pointer border border-border px-2 py-1 text-xs focus-within:outline ${uploading || gallerySaving ? 'pointer-events-none opacity-50' : ''}`}>
                      Thay ảnh
                      <input type="file" accept="image/jpeg,image/png,image/webp" aria-label={`Thay ảnh ${index + 1}`}
                        disabled={uploading || gallerySaving} onChange={(e) => handleReplaceImage(e, img.imageId)} className="sr-only" />
                    </label>
                    <Button size="xs" variant="subtle" disabled={uploading || gallerySaving || img.isPrimary} onClick={()=>saveGallery(detail.images,img.imageId)}>{img.isPrimary?'Ảnh chính':'Đặt ảnh chính'}</Button>
                    <Button size="xs" variant="ghost" aria-label={`Chuyển ảnh ${index+1} lên`} disabled={uploading || gallerySaving || index===0} onClick={()=>moveImage(index,-1)}>↑</Button>
                    <Button size="xs" variant="ghost" aria-label={`Chuyển ảnh ${index+1} xuống`} disabled={uploading || gallerySaving || index===detail.images.length-1} onClick={()=>moveImage(index,1)}>↓</Button>
                    <Button size="xs" variant="ghost" aria-label={`Xóa ảnh ${index+1}`} disabled={uploading || gallerySaving} onClick={()=>setDeleteImageId(img.imageId)}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      ) : null}
      <Modal open={Boolean(priceDraft)} onClose={() => !savingPrice && setPriceDraft(null)} title="Chỉnh sửa giá SKU">
        {priceDraft && <form onSubmit={savePrice} className="space-y-4">
          <Input label="Giá bán (VND)" type="number" min="0" step="0.01" required value={priceDraft.sellingPrice} onChange={e => setPriceDraft({...priceDraft,sellingPrice:e.target.value})} />
          <Button type="submit" loading={savingPrice}>Lưu giá bán</Button>
        </form>}
      </Modal>

      <Modal open={colorModalOpen} onClose={() => !savingColor && setColorModalOpen(false)} title="Thêm màu sắc mới" size="sm">
        <form onSubmit={handleCreateColor} className="space-y-4">
          <Input
            label="Tên màu sắc"
            required
            maxLength={60}
            placeholder="Ví dụ: Xanh Rêu"
            value={colorForm.name}
            onChange={(e) => setColorForm({ ...colorForm, name: e.target.value })}
          />
          <Input
            label="Mã màu HEX"
            placeholder="#1F3A2C"
            pattern="^#[0-9A-Fa-f]{6}$"
            hint="Định dạng #RRGGBB (tùy chọn)"
            value={colorForm.hexCode}
            onChange={(e) => setColorForm({ ...colorForm, hexCode: e.target.value })}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setColorModalOpen(false)} disabled={savingColor}>
              Hủy
            </Button>
            <Button type="submit" loading={savingColor}>
              Lưu màu sắc
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={sizeModalOpen} onClose={() => !savingSize && setSizeModalOpen(false)} title="Thêm kích cỡ mới" size="sm">
        <form onSubmit={handleCreateSize} className="space-y-4">
          <Input
            label="Mã kích cỡ"
            required
            maxLength={20}
            placeholder="Ví dụ: XXL, 46, ONE_SIZE"
            value={sizeForm.sizeCode}
            onChange={(e) => setSizeForm({ ...sizeForm, sizeCode: e.target.value })}
          />
          <Select
            label="Nhóm kích cỡ"
            value={sizeForm.sizeType}
            onChange={(e) => setSizeForm({ ...sizeForm, sizeType: e.target.value })}
          >
            <option value="CLOTHING">Quần áo (CLOTHING)</option>
            <option value="SHOE">Giày dép (SHOE)</option>
            <option value="ONE_SIZE">Một kích cỡ (ONE_SIZE)</option>
          </Select>
          <Input
            label="Thứ tự sắp xếp"
            type="number"
            min="0"
            value={sizeForm.sortOrder}
            onChange={(e) => setSizeForm({ ...sizeForm, sortOrder: e.target.value })}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setSizeModalOpen(false)} disabled={savingSize}>
              Hủy
            </Button>
            <Button type="submit" loading={savingSize}>
              Lưu kích cỡ
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteImageId)}
        onClose={() => setDeleteImageId(null)}
        onConfirm={confirmDeleteImage}
        title="Xác nhận xóa ảnh sản phẩm"
        description="Hình ảnh sẽ bị gỡ khỏi thư viện sản phẩm và không thể khôi phục."
        confirmLabel="Xóa ảnh"
        danger
        loading={deletingImage}
      />
    </div>
  );
}

// ==================== AD-03: CATEGORIES ====================
const categoryFields = [
  { key: 'name', label: 'Tên danh mục', required: true, maxLength: 120 },
  { key: 'slug', label: 'Slug', required: true, maxLength: 140 },
  {
    key: 'parentId',
    label: 'Danh mục cha',
    type: 'select',
    emptyOptionLabel: '— Danh mục gốc —',
    options: (items, editing) =>
      items
        .filter((c) => !editing || String(c.categoryId) !== String(editing.categoryId))
        .map((c) => ({ value: String(c.categoryId), label: c.name })),
    renderCell: (item, items) => {
      if (!item.parentId) return 'Danh mục gốc';
      const parent = items.find((c) => String(c.categoryId) === String(item.parentId));
      return parent ? parent.name : `#${item.parentId}`;
    },
  },
  { key: 'sortOrder', label: 'Thứ tự', type: 'number' },
];
export function AdminCategoriesPage() { return <ReferenceManager allowDelete title="Quản lý Danh mục" endpoint="/admin/categories" idKey="categoryId" fields={categoryFields} />; }

export function AdminBrandsPage() {
  const toast = useToast();
  const [items, setItems] = useState([]);
  const [search, setSearch] = useState('');
  const [brandStatusFilter, setBrandStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [slugTouched, setSlugTouched] = useState(false);
  const [form, setForm] = useState({ name: '', slug: '', description: '', status: 'ACTIVE' });
  const [bannerFile, setBannerFile] = useState(null);
  const [bannerPreviewUrl, setBannerPreviewUrl] = useState(null);
  const [bannerCrop, setBannerCrop] = useState(null);
  const [cropDirty, setCropDirty] = useState(false);
  const [removeBannerFlag, setRemoveBannerFlag] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/admin/brands');
      setItems(res?.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Clean up local object URL when preview file changes or unmounts
  useEffect(() => {
    if (!bannerFile) return undefined;
    const url = URL.createObjectURL(bannerFile);
    setBannerPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [bannerFile]);

  const closeModal = () => {
    if (saving) return;
    setModalOpen(false);
    setEditing(null);
    setBannerFile(null);
    setBannerPreviewUrl(null);
    setBannerCrop(null);
    setCropDirty(false);
    setRemoveBannerFlag(false);
  };

  const openModal = (brand = null) => {
    setEditing(brand);
    setSlugTouched(Boolean(brand));
    setForm({
      name: brand?.name || '',
      slug: brand?.slug || '',
      description: brand?.description || '',
      status: brand?.status || 'ACTIVE',
    });
    setBannerFile(null);
    setBannerPreviewUrl(brand?.bannerOriginalImageUrl || brand?.bannerImageUrl || null);
    setBannerCrop(brand?.bannerCropConfig || null);
    setCropDirty(false);
    setRemoveBannerFlag(false);
    setModalOpen(true);
  };

  const handleSelectFile = (file) => {
    setBannerFile(file);
    setBannerCrop(null);
    setCropDirty(true);
    setRemoveBannerFlag(false);
  };

  const handleRemoveBanner = () => {
    setBannerFile(null);
    setBannerPreviewUrl(null);
    setBannerCrop(null);
    setCropDirty(false);
    setRemoveBannerFlag(true);
  };

  const handleCropChange = (nextCrop) => {
    setBannerCrop(nextCrop);
    setCropDirty(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim(),
        slug: form.slug.trim().toLowerCase(),
        description: form.description.trim() || null,
      };
      let brandId;
      if (editing) {
        await api.patch(`/admin/brands/${editing.brandId}`, { ...payload, status: form.status });
        brandId = editing.brandId;
      } else {
        const created = await api.post('/admin/brands', payload);
        brandId = created.brandId;
      }

      if (removeBannerFlag && editing?.bannerImageUrl) {
        await api.delete(`/admin/brands/${brandId}/banner`);
      } else if (bannerFile) {
        const optimizedBanner = await prepareImageFileForUpload(bannerFile);
        const fd = new FormData();
        fd.append('image', optimizedBanner);
        if (bannerCrop) fd.append('crop', JSON.stringify(bannerCrop));
        await api.post(`/admin/brands/${brandId}/banner`, fd);
      } else if (editing?.bannerOriginalImageUrl && cropDirty && bannerCrop) {
        await api.patch(`/admin/brands/${brandId}/banner/crop`, { crop: bannerCrop });
      }

      toast.success(editing ? 'Đã cập nhật thương hiệu và banner.' : 'Đã thêm thương hiệu mới.');
      setModalOpen(false);
      setEditing(null);
      setBannerFile(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const q = search.toLocaleLowerCase('vi');
  const filtered = items.filter(
    (b) =>
      (!brandStatusFilter || b.status === brandStatusFilter) && (String(b.name || '').toLocaleLowerCase('vi').includes(q) ||
      String(b.slug || '').toLocaleLowerCase('vi').includes(q) ||
      String(b.description || '').toLocaleLowerCase('vi').includes(q))
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="font-serif text-3xl font-semibold text-ink">Quản lý Thương hiệu</h1>
          <p className="mt-1 text-xs text-muted-strong">
            Ảnh bìa hiển thị theo tỉ lệ 16:9. Bạn có thể căn chỉnh lại từ ảnh gốc.
          </p>
        </div>
        <Button onClick={() => openModal()}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Thêm mới
        </Button>
      </div>

      <div className="admin-toolbar"><Input label="Tìm kiếm thương hiệu" value={search} onChange={(e) => setSearch(e.target.value)} />
      <Select label="Trạng thái thương hiệu" value={brandStatusFilter} onChange={e => setBrandStatusFilter(e.target.value)}><option value="">Tất cả</option><option value="ACTIVE">Hoạt động</option><option value="INACTIVE">Ngừng hoạt động</option></Select>
      <LifecycleDelete kind="brands" records={filtered.map(item => ({ id: item.brandId, name: item.name }))} onDone={load} /></div>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtered.length === 0 ? (
        <EmptyState title="Không có thương hiệu phù hợp" />
      ) : (
        <>
          <p className="text-xs text-muted-strong">
            {filtered.length} / {items.length} thương hiệu
          </p>
          <div className="overflow-x-auto border border-border bg-canvas">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="border-b border-border bg-cream uppercase">
                <tr>
                  <th className="px-4 py-3">Banner</th>
                  <th className="px-4 py-3">Tên thương hiệu</th>
                  <th className="px-4 py-3">Slug</th>
                  <th className="px-4 py-3">Mô tả</th>
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((item) => (
                  <tr key={item.brandId}>
                    <td data-label="Banner" className="px-4 py-2.5">
                      {item.bannerImageUrl ? (
                        <div className="aspect-video w-20 overflow-hidden border border-border bg-[#0A0A0A]">
                          <img
                            src={item.bannerImageUrl}
                            alt={`Banner ${item.name}`}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        </div>
                      ) : (
                        <div className="flex aspect-video w-20 items-center justify-center border border-border bg-[#0A0A0A] text-[10px] tracking-wider text-neutral-300 uppercase">
                          Nền đen
                        </div>
                      )}
                    </td>
                    <td data-label="Tên thương hiệu" className="px-4 py-3 font-medium text-ink">{item.name}</td>
                    <td data-label="Slug" className="px-4 py-3 font-mono text-[11px] text-muted-strong">{item.slug}</td>
                    <td data-label="Mô tả" className="max-w-xs px-4 py-3 text-muted-strong break-words">{item.description || '—'}</td>
                    <td data-label="Trạng thái" className="px-4 py-3">
                      <StatusBadge status={item.status} />
                    </td>
                    <td data-label="Thao tác" className="px-4 py-3 text-right">
                      <LifecycleDelete kind="brands" id={item.brandId} name={item.name} onDone={load} />
                      <Button size="sm" variant="subtle" onClick={() => openModal(item)}>
                        Chỉnh sửa
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <Modal
        open={modalOpen}
        onClose={closeModal}
        title={editing ? `Chỉnh sửa thương hiệu: ${editing.name}` : 'Thêm thương hiệu mới'}
        size="lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Tên thương hiệu"
              required
              minLength={2}
              maxLength={120}
              value={form.name}
              onChange={(e) => {
                const name = e.target.value;
                setForm((prev) => ({
                  ...prev,
                  name,
                  slug: !editing && !slugTouched ? slugify(name) : prev.slug,
                }));
              }}
            />
            <Input
              label="Slug"
              required
              minLength={2}
              maxLength={140}
              value={form.slug}
              onChange={(e) => {
                setSlugTouched(true);
                setForm((prev) => ({ ...prev, slug: e.target.value }));
              }}
            />
          </div>

          <Input
            label="Mô tả"
            value={form.description}
            onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
          />

          {editing && (
            <Select
              label="Trạng thái"
              value={form.status}
              onChange={(e) => setForm((prev) => ({ ...prev, status: e.target.value }))}
            >
              <option value="ACTIVE">Hoạt động</option>
              <option value="INACTIVE">Ngừng hoạt động</option>
            </Select>
          )}

          <BrandBannerCropper
            imageUrl={bannerPreviewUrl}
            brandName={form.name}
            crop={bannerCrop}
            onCropChange={handleCropChange}
            onFileSelect={handleSelectFile}
            onRemove={handleRemoveBanner}
            disabled={saving}
          />

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={closeModal} disabled={saving}>
              Hủy
            </Button>
            <Button type="submit" loading={saving}>
              Lưu thương hiệu
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

// ==================== REVIEW MODERATION (ADMIN) ====================
export function AdminReviewsPage() {
  const toast = useToast();
  const [reviews, setReviews] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [moderateTarget, setModerateTarget] = useState(null);
  const [moderating, setModerating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/admin/reviews', { query: { status, page, limit: 15 } });
      setReviews(res?.data || []);
      setPagination(res?.pagination || null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [status, page]);

  useEffect(() => {
    load();
  }, [load]);

  const confirmModerate = async (reason = '') => {
    if (!moderateTarget) return;
    const nextStatus = moderateTarget.status === 'VISIBLE' ? 'HIDDEN' : 'VISIBLE';
    setModerating(true);
    try {
      await api.patch(`/admin/reviews/${moderateTarget.review_id}/status`, {
        status: nextStatus,
        hiddenReason: nextStatus === 'HIDDEN' ? reason || 'Ẩn do vi phạm chuẩn mực nội dung' : null,
      });
      toast.success(nextStatus === 'HIDDEN' ? 'Đã ẩn đánh giá.' : 'Đã hiển thị lại đánh giá.');
      setModerateTarget(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setModerating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
        <h1 className="font-serif text-3xl font-semibold text-ink">Kiểm duyệt Đánh giá Khách hàng</h1>
        <div className="w-44">
          <Select
            aria-label="Lọc trạng thái đánh giá"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả</option>
            <option value="VISIBLE">Đang hiển thị</option>
            <option value="HIDDEN">Đã ẩn</option>
          </Select>
        </div>
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : reviews.length === 0 ? (
        <EmptyState title="Chưa có đánh giá nào cần kiểm duyệt" />
      ) : (
        <div className="overflow-x-auto border border-border bg-canvas">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="border-b border-border bg-cream/60 uppercase">
              <tr>
                <th className="px-4 py-3">Sản phẩm</th>
                <th className="px-4 py-3">Khách hàng</th>
                <th className="px-4 py-3">Sao</th>
                <th className="px-4 py-3">Nội dung</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Kiểm duyệt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {reviews.map((rv) => (
                <tr key={rv.review_id}>
                  <td data-label="Sản phẩm" className="px-4 py-3 font-medium">{rv.product_name}</td>
                  <td data-label="Khách hàng" className="px-4 py-3">
                    {rv.author_name}
                    <p className="text-[11px] text-muted-strong">{formatDateTime(rv.created_at)}</p>
                  </td>
                  <td data-label="Sao" className="px-4 py-3 font-semibold text-bronze-text">{rv.rating} ★</td>
                  <td data-label="Nội dung" className="px-4 py-3 max-w-xs text-muted-strong">{rv.content || '—'}</td>
                  <td data-label="Trạng thái" className="px-4 py-3">
                    <StatusBadge status={rv.status} />
                  </td>
                  <td data-label="Kiểm duyệt" className="px-4 py-3 text-right">
                    <Button variant="subtle" size="xs" onClick={() => setModerateTarget(rv)}>
                      {rv.status === 'VISIBLE' ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
                      {rv.status === 'VISIBLE' ? 'Ẩn' : 'Hiện lại'}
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
        open={Boolean(moderateTarget)}
        onClose={() => setModerateTarget(null)}
        onConfirm={confirmModerate}
        title={moderateTarget?.status === 'VISIBLE' ? 'Xác nhận ẩn đánh giá khách hàng' : 'Xác nhận hiển thị lại đánh giá'}
        description={
          moderateTarget?.status === 'VISIBLE'
            ? 'Đánh giá này sẽ không còn hiển thị trên trang chi tiết sản phẩm.'
            : 'Đánh giá sẽ được hiển thị lại công khai trên trang chi tiết sản phẩm.'
        }
        confirmLabel={moderateTarget?.status === 'VISIBLE' ? 'Ẩn đánh giá' : 'Hiển thị lại'}
        danger={moderateTarget?.status === 'VISIBLE'}
        requireReason={moderateTarget?.status === 'VISIBLE'}
        reasonLabel="Lý do ẩn đánh giá"
        loading={moderating}
      />
    </div>
  );
}
