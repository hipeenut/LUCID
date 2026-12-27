import { LifecycleDelete } from '../../components/admin/LifecycleDelete.jsx';
import { ReferenceManager } from '../../components/admin/ReferenceManager.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus, CheckCircle2, Trash2 } from 'lucide-react';
import { api } from '../../services/apiClient.js';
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
} from '../../components/ui/UIKit.jsx';
import { formatDateTime, formatVnd } from '../../utils/format.js';

const MOVEMENT_TYPE_LABELS = {
  RECEIPT: 'Nhập kho',
  RECEIPT_IN: 'Nhập kho',
  ORDER_RESERVE: 'Giữ hàng cho đơn',
  ORDER_ISSUE: 'Xuất bán đơn hàng',
  ORDER_RELEASE: 'Giải phóng giữ hàng',
  ORDER_CANCEL_RELEASE: 'Giải phóng giữ hàng',
  MANUAL_ISSUE: 'Xuất kho ngoài đơn',
  MANUAL_OUT: 'Xuất kho ngoài đơn',
  STOCK_ADJUST: 'Điều chỉnh kiểm kê',
  CHECK_ADJUST: 'Điều chỉnh kiểm kê',
  RETURN_RESTOCK: 'Nhập lại hàng trả',
  DELIVERY_FAILED_RESTOCK: 'Nhập hàng giao thất bại',
  FAILED_DELIVERY_RECONCILE: 'Nhập hàng giao thất bại',
  LIFECYCLE_PURGE: 'Xuất hủy khi xóa vĩnh viễn',
};

const ISSUE_TYPE_LABELS = {
  ORDER_FULFILLMENT: 'Xuất theo đơn hàng',
  MANUAL_OUT: 'Xuất ngoài đơn',
};

// ==================== AD-06: INVENTORY & MOVEMENTS ====================
export function AdminInventoryPage() {
  const toast = useToast();
  const [tab, setTab] = useState('stock');
  const [items, setItems] = useState([]);
  const [movements, setMovements] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [thresholdDrafts, setThresholdDrafts] = useState({});

  const load = useCallback(
    async ({ signal } = {}) => {
      setLoading(true);
      setLoadError(null);
      try {
        if (tab === 'stock') {
          const res = await api.get('/admin/inventory', {
            signal,
            query: { search, lowStockOnly: lowStockOnly ? 'true' : '', page, limit: 20 },
          });
          if (signal?.aborted) return;
          setItems(res?.data || []);
          setPagination(res?.pagination || null);
        } else {
          const res = await api.get('/admin/inventory/movements', {
            signal,
            query: { page, limit: 25 },
          });
          if (signal?.aborted) return;
          setMovements(res?.data || []);
          setPagination(res?.pagination || null);
        }
      } catch (err) {
        if (!signal?.aborted) setLoadError(err.message || 'Không thể tải dữ liệu tồn kho.');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [tab, search, lowStockOnly, page]
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(
      () => load({ signal: controller.signal }),
      tab === 'stock' && search ? 250 : 0
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [load, tab, search]);

  const saveThreshold = async (variantId, currentVal) => {
    const val = Number(thresholdDrafts[variantId] ?? currentVal);
    try {
      await api.patch(`/admin/inventory/${variantId}/threshold`, { lowStockThreshold: val });
      toast.success('Đã cập nhật ngưỡng cảnh báo tồn kho.');
      await load();
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="text-[11px] font-medium tracking-[0.2em] text-bronze-text uppercase">
            Quản lý kho hàng
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-ink">
            Tồn kho SKU &amp; Lịch sử Biến động
          </h1>
        </div>
        <div className="flex gap-2">
          <Button
            variant={tab === 'stock' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => {
              setTab('stock');
              setPage(1);
            }}
          >
            Bảng tồn kho
          </Button>
          <Button
            variant={tab === 'movements' ? 'primary' : 'secondary'}
            size="sm"
            onClick={() => {
              setTab('movements');
              setPage(1);
            }}
          >
            Lịch sử biến động
          </Button>
        </div>
      </div>

      {tab === 'stock' && (
        <div className="flex flex-wrap items-center gap-4">
          <div className="w-64">
            <Input
              aria-label="Tìm SKU hoặc tên sản phẩm"
              placeholder="Tìm SKU hoặc tên SP..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-ink">
            <input
              type="checkbox"
              checked={lowStockOnly}
              onChange={(e) => {
                setLowStockOnly(e.target.checked);
                setPage(1);
              }}
              className="accent-ink"
            />
            Chỉ hiển thị SKU sắp hết hàng
          </label>
        </div>
      )}

      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={load} />
      ) : tab === 'stock' ? (
        items.length === 0 ? (
          <EmptyState title="Không tìm thấy SKU phù hợp" />
        ) : (
          <div className="overflow-x-auto border border-border bg-canvas">
            <table className="w-full min-w-[840px] text-left text-xs">
              <thead className="border-b border-border bg-cream/60 uppercase">
                <tr>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Sản phẩm</th>
                  <th className="px-4 py-3 text-right">Tồn thực</th>
                  <th className="px-4 py-3 text-right">Đang giữ</th>
                  <th className="px-4 py-3 text-right">Khả dụng</th>
                  <th className="px-4 py-3 text-right">Giá vốn BQ</th>
                  <th className="px-4 py-3">Ngưỡng cảnh báo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {items.map((it) => (
                  <tr key={it.variantId} className={it.isLowStock ? 'bg-amber-50/40' : ''}>
                    <td data-label="SKU" className="px-4 py-3 font-mono font-medium">
                      {it.sku}
                    </td>
                    <td data-label="Sản phẩm" className="px-4 py-3">
                      <p className="font-medium text-ink">{it.productName}</p>
                      <p className="text-[11px] text-muted-strong">
                        {it.colorName} / {it.sizeCode}
                      </p>
                    </td>
                    <td data-label="Tồn thực" className="px-4 py-3 text-right">
                      {it.quantityOnHand}
                    </td>
                    <td data-label="Đang giữ" className="px-4 py-3 text-right text-amber-800">
                      {it.quantityReserved}
                    </td>
                    <td
                      data-label="Khả dụng"
                      className={`px-4 py-3 text-right font-semibold ${it.isLowStock ? 'text-red-700' : 'text-emerald-800'}`}
                    >
                      {it.quantityAvailable}
                    </td>
                    <td data-label="Giá vốn BQ" className="px-4 py-3 text-right">
                      {formatVnd(it.averageCost)}
                    </td>
                    <td data-label="Ngưỡng cảnh báo" className="px-4 py-3">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          aria-label={`Ngưỡng cảnh báo ${it.sku}`}
                          value={thresholdDrafts[it.variantId] ?? it.lowStockThreshold}
                          onChange={(e) =>
                            setThresholdDrafts({
                              ...thresholdDrafts,
                              [it.variantId]: e.target.value,
                            })
                          }
                          className="w-16 border border-border px-2 py-1 text-center text-xs"
                        />
                        <Button
                          variant="subtle"
                          size="xs"
                          onClick={() => saveThreshold(it.variantId, it.lowStockThreshold)}
                        >
                          Lưu
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : movements.length === 0 ? (
        <EmptyState title="Chưa có lịch sử biến động tồn kho" />
      ) : (
        <div className="overflow-x-auto border border-border bg-canvas">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead className="border-b border-border bg-cream/60 uppercase">
              <tr>
                <th className="px-4 py-3">Thời gian</th>
                <th className="px-4 py-3">SKU</th>
                <th className="px-4 py-3">Loại biến động</th>
                <th className="px-4 py-3 text-right">Δ Tồn thực</th>
                <th className="px-4 py-3 text-right">Δ Đang giữ</th>
                <th className="px-4 py-3 text-right">Sau GD (Thực/Giữ)</th>
                <th className="px-4 py-3 text-right">Giá vốn</th>
                <th className="px-4 py-3">Ghi chú</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border tabular-nums">
              {movements.map((m) => (
                <tr key={m.movementId}>
                  <td data-label="Thời gian" className="px-4 py-3 text-muted-strong">
                    {formatDateTime(m.createdAt)}
                  </td>
                  <td data-label="SKU" className="px-4 py-3 font-mono font-medium">
                    {m.sku}
                  </td>
                  <td data-label="Loại biến động" className="px-4 py-3 text-[11px] font-medium">
                    {MOVEMENT_TYPE_LABELS[m.movementType] || m.movementType}
                  </td>
                  <td
                    data-label="Δ Tồn thực"
                    className={`px-4 py-3 text-right font-semibold ${m.deltaOnHand > 0 ? 'text-emerald-700' : m.deltaOnHand < 0 ? 'text-red-700' : ''}`}
                  >
                    {m.deltaOnHand > 0 ? `+${m.deltaOnHand}` : m.deltaOnHand}
                  </td>
                  <td data-label="Δ Đang giữ" className="px-4 py-3 text-right">
                    {m.deltaReserved > 0 ? `+${m.deltaReserved}` : m.deltaReserved}
                  </td>
                  <td data-label="Sau GD (Thực/Giữ)" className="px-4 py-3 text-right">
                    {m.balanceOnHandAfter} / {m.balanceReservedAfter}
                  </td>
                  <td data-label="Giá vốn" className="px-4 py-3 text-right">
                    {m.unitCost != null ? formatVnd(m.unitCost) : '—'}
                  </td>
                  <td data-label="Ghi chú" className="px-4 py-3 text-muted-strong">
                    {m.note || '—'}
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

function useStockDocumentFilters() {
  const [initialParams, setParams] = useSearchParams();
  // React Router can defer URL renders. Update the controlled fields and
  // detail links together, even when filtering and opening a row immediately.
  const [params, setFilters] = useState(initialParams);
  const latest = useRef(initialParams);
  const update = (change) => {
    const next = new URLSearchParams(latest.current);
    Object.entries(change).forEach(([key, value]) => {
      if (value) next.set(key, String(value));
      else next.delete(key);
    });
    latest.current = next;
    setFilters(next);
    setParams(next, { replace: true });
  };
  return {
    page: Math.max(1, Number(params.get('page')) || 1),
    search: params.get('search') || '',
    statusFilter: params.get('status') || '',
    setPage: (page) => update({ page }),
    setSearch: (search) => update({ search, page: 1 }),
    setStatusFilter: (status) => update({ status, page: 1 }),
    detailUrl: (id) => `${id}?${params.toString()}`,
  };
}

function DeleteStockDocumentButton({ endpoint, id, code, onDeleted }) {
  const toast = useToast();
  const [impact, setImpact] = useState(null);
  const [busy, setBusy] = useState(false);
  const path = `${endpoint}/${id}`;
  async function preview() {
    setBusy(true);
    try {
      setImpact(await api.get(`${path}/delete-impact`));
    } catch (error) {
      toast.error(error.message);
    } finally {
      setBusy(false);
    }
  }
  async function confirm(reason) {
    setBusy(true);
    try {
      await api.delete(path, { body: { reason } });
      toast.success('Đã xóa phiếu nháp.');
      setImpact(null);
      await onDeleted();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button size="xs" variant="danger" disabled={busy} onClick={preview}>
        Xóa
      </Button>
      {impact?.action === 'BLOCKED' ? (
        <Modal open onClose={() => setImpact(null)} title={`Không thể xóa ${code}`}>
          <p>{impact.reason}</p>
          <Button className="mt-4" onClick={() => setImpact(null)}>
            Đóng
          </Button>
        </Modal>
      ) : (
        <ConfirmDialog
          open={Boolean(impact)}
          onClose={() => setImpact(null)}
          onConfirm={confirm}
          title={`Xóa phiếu ${code}`}
          danger
          requireReason
          loading={busy}
          confirmLabel="Xóa phiếu"
          description={
            impact &&
            `${impact.reason} Số dòng chi tiết: ${impact.itemCount}. Biến động kho: ${impact.movementCount}.`
          }
        />
      )}
    </>
  );
}

// ==================== AD-07: STOCK RECEIPTS ====================
export function AdminStockReceiptsPage() {
  const toast = useToast();
  const { page, setPage, statusFilter, setStatusFilter, search, setSearch, detailUrl } =
    useStockDocumentFilters();
  const [pagination, setPagination] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [receipts, setReceipts] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [skus, setSkus] = useState([]);
  const [skuCache, setSkuCache] = useState(() => new Map());
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [postingId, setPostingId] = useState(null);
  const [confirmPostId, setConfirmPostId] = useState(null);

  const [skuSearch, setSkuSearch] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [note, setNote] = useState('');
  const [lines, setLines] = useState([{ variantId: '', quantity: 10, unitCost: '250000.0000' }]);
  const [saving, setSaving] = useState(false);

  const mergeSkuCache = (list) => {
    setSkuCache((prev) => {
      const next = new Map(prev);
      for (const s of list || []) next.set(String(s.variantId), s);
      return next;
    });
  };

  useEffect(() => {
    if (!createOpen) return undefined;
    const controller = new AbortController();
    let active = true;
    const timer = window.setTimeout(
      async () => {
        try {
          const res = await api.get('/admin/variants/search', {
            signal: controller.signal,
            query: { q: skuSearch.trim() || undefined, limit: 80 },
          });
          if (!active) return;
          const list = res?.data || [];
          setSkus(list);
          mergeSkuCache(list);
        } catch {
          // ignore transient / abort
        }
      },
      skuSearch.trim() ? 250 : 0
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [createOpen, skuSearch]);

  useEffect(() => {
    Promise.all([
      api.get('/admin/suppliers'),
      api.get('/admin/variants/search', { query: { limit: 80 } }),
    ])
      .then(([sRes, invRes]) => {
        const supList = (sRes?.data || []).filter((s) => s.status === 'ACTIVE');
        const skuList = invRes?.data || [];
        setSuppliers(supList);
        setSkus(skuList);
        mergeSkuCache(skuList);
        if (supList[0]) setSupplierId((prev) => prev || String(supList[0].supplierId));
        if (skuList[0]) {
          setLines((prev) =>
            prev.length === 1 && !prev[0].variantId
              ? [{ variantId: String(skuList[0].variantId), quantity: 10, unitCost: '250000.0000' }]
              : prev
          );
        }
      })
      .catch(() => {});
  }, []);

  const load = async ({ signal } = {}) => {
    setLoading(true);
    setLoadError(null);
    try {
      const rRes = await api.get('/admin/stock-receipts', {
        signal,
        query: { page, limit: 20, status: statusFilter, search },
      });
      if (signal?.aborted) return;
      setReceipts(rRes?.data || []);
      setPagination(rRes?.pagination || null);
    } catch (err) {
      if (signal?.aborted) return;
      setLoadError(err.message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  };

  const openCreateModal = () => {
    setCreateOpen(true);
    if (skuSearch) setSkuSearch('');
  };

  const closeCreateModal = () => {
    if (saving) return;
    setCreateOpen(false);
    if (skuSearch) setSkuSearch('');
  };

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => load({ signal: controller.signal }), search ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, statusFilter, search]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/admin/stock-receipts', {
        supplierId,
        note: note.trim() || null,
        items: lines.map((l) => ({
          variantId: l.variantId,
          quantity: Number(l.quantity),
          unitCost: l.unitCost,
        })),
      });
      toast.success('Đã tạo phiếu nhập kho ở trạng thái nháp.');
      setCreateOpen(false);
      setNote('');
      if (skuSearch) setSkuSearch('');
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handlePost = async () => {
    if (!confirmPostId) return;
    setPostingId(confirmPostId);
    try {
      await api.post(`/admin/stock-receipts/${confirmPostId}/post`, {});
      toast.success('Đã chốt phiếu nhập kho và cập nhật tồn kho, giá vốn bình quân.');
      setConfirmPostId(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setPostingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <h1 className="font-serif text-3xl font-semibold text-ink">Phiếu nhập kho</h1>
        <Button size="sm" onClick={openCreateModal}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Tạo phiếu nhập kho
        </Button>
      </div>

      <div className="admin-toolbar">
        <Input
          label="Tìm mã phiếu"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
          }}
        />
        <Select
          label="Lọc trạng thái phiếu"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
          }}
        >
          <option value="">Tất cả</option>
          <option value="DRAFT">Nháp</option>
          <option value="POSTED">Đã chốt</option>
          <option value="CANCELLED">Đã hủy</option>
        </Select>
        <LifecycleDelete
          kind="stock-receipts"
          records={receipts.map((row) => ({ id: row.receiptId, name: row.receiptCode }))}
          onDone={load}
        />
      </div>
      {loadError && <ErrorState message={loadError} onRetry={load} />}
      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : receipts.length === 0 ? (
        <EmptyState title="Chưa có phiếu nhập kho nào" />
      ) : (
        <div className="overflow-x-auto border border-border bg-canvas">
          <table className="w-full min-w-[720px] text-left text-xs">
            <thead className="border-b border-border bg-cream/60 uppercase">
              <tr>
                <th className="px-4 py-3">Mã phiếu</th>
                <th className="px-4 py-3">Nhà cung cấp</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3">Ghi chú</th>
                <th className="px-4 py-3">Ngày chốt</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {receipts.map((r) => (
                <tr key={r.receiptId}>
                  <td data-label="Mã phiếu" className="px-4 py-3 font-mono font-semibold">
                    <Link className="underline underline-offset-4" to={detailUrl(r.receiptId)}>
                      {r.receiptCode}
                    </Link>
                  </td>
                  <td data-label="Nhà cung cấp" className="px-4 py-3">
                    {r.supplierName}
                  </td>
                  <td data-label="Trạng thái" className="px-4 py-3">
                    <StatusBadge status={r.status} />
                  </td>
                  <td data-label="Ghi chú" className="px-4 py-3 text-muted-strong">
                    {r.note || '—'}
                  </td>
                  <td data-label="Ngày chốt" className="px-4 py-3 text-muted-strong">
                    {formatDateTime(r.postedAt || r.createdAt)}
                  </td>
                  <td data-label="Thao tác" className="px-4 py-3 text-right">
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <ButtonLink size="xs" variant="secondary" to={detailUrl(r.receiptId)}>
                        Xem chi tiết
                      </ButtonLink>
                      <DeleteStockDocumentButton
                        endpoint="/admin/stock-receipts"
                        id={r.receiptId}
                        code={r.receiptCode}
                        onDeleted={load}
                      />
                      {r.status === 'DRAFT' ? (
                        <Button size="xs" onClick={() => setConfirmPostId(r.receiptId)}>
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Chốt phiếu
                        </Button>
                      ) : (
                        <span className="text-[11px] text-muted">
                          {r.status === 'CANCELLED' ? 'Đã hủy' : 'Đã chốt'}
                        </span>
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

      <Modal open={createOpen} onClose={closeCreateModal} title="Tạo phiếu nhập kho" size="lg">
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Select
              label="Nhà cung cấp"
              required
              value={supplierId}
              onChange={(e) => setSupplierId(e.target.value)}
            >
              {suppliers.map((s) => (
                <option key={s.supplierId} value={s.supplierId}>
                  {s.name}
                </option>
              ))}
            </Select>
            <Input
              label="Ghi chú"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Lô nhập mới..."
            />
          </div>

          <div className="space-y-3 border border-border bg-cream/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase">Danh sách SKU nhập</p>
              <div className="flex items-center gap-2">
                <Input
                  aria-label="Tìm SKU nhập kho"
                  placeholder="Tìm mã SKU / tên SP..."
                  value={skuSearch}
                  onChange={(e) => setSkuSearch(e.target.value)}
                />
                <Button
                  variant="subtle"
                  size="xs"
                  onClick={() =>
                    setLines((prev) => [
                      ...prev,
                      {
                        variantId: String(skus[0]?.variantId || ''),
                        quantity: 5,
                        unitCost: '200000.0000',
                      },
                    ])
                  }
                >
                  + Thêm dòng
                </Button>
              </div>
            </div>
            {lines.map((line, idx) => {
              const selectedCached = line.variantId ? skuCache.get(String(line.variantId)) : null;
              const missingInCurrent =
                line.variantId && !skus.some((s) => String(s.variantId) === String(line.variantId));
              return (
                <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                  <div className="sm:col-span-6">
                    <Select
                      aria-label={`SKU dòng ${idx + 1}`}
                      value={line.variantId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLines((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, variantId: val } : row))
                        );
                      }}
                    >
                      {missingInCurrent && (
                        <option value={line.variantId}>
                          {selectedCached
                            ? `${selectedCached.sku} — ${selectedCached.productName} (${selectedCached.colorName}/${selectedCached.sizeCode})`
                            : `SKU #${line.variantId}`}
                        </option>
                      )}
                      {skus.map((s) => (
                        <option key={s.variantId} value={s.variantId}>
                          {s.sku} — {s.productName} ({s.colorName}/{s.sizeCode})
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="sm:col-span-2">
                    <Input
                      aria-label={`Số lượng dòng ${idx + 1}`}
                      type="number"
                      min={1}
                      value={line.quantity}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLines((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, quantity: val } : row))
                        );
                      }}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <Input
                      aria-label={`Đơn giá nhập dòng ${idx + 1}`}
                      value={line.unitCost}
                      onChange={(e) => {
                        const val = e.target.value;
                        setLines((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, unitCost: val } : row))
                        );
                      }}
                    />
                  </div>
                  <div className="sm:col-span-1 flex items-center justify-end">
                    {lines.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label="Xóa dòng"
                        className="text-red-700"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end gap-2">
            <Button variant="secondary" disabled={saving} onClick={closeCreateModal}>
              Hủy
            </Button>
            <Button type="submit" loading={saving}>
              Lưu phiếu nháp
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmPostId)}
        onClose={() => setConfirmPostId(null)}
        onConfirm={handlePost}
        title="Xác nhận chốt phiếu nhập kho"
        description="Sau khi chốt, hệ thống sẽ cộng tồn thực tế và tính lại giá vốn bình quân gia quyền di động. Phiếu đã chốt không thể chỉnh sửa."
        confirmLabel="Chốt phiếu nhập"
        loading={Boolean(postingId)}
      />
    </div>
  );
}

// ==================== AD-08: STOCK ISSUES (MANUAL_OUT + ORDER_FULFILLMENT LIST) ====================
export function AdminStockIssuesPage() {
  const toast = useToast();
  const { page, setPage, statusFilter, setStatusFilter, search, setSearch, detailUrl } =
    useStockDocumentFilters();
  const [pagination, setPagination] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [issues, setIssues] = useState([]);
  const [skus, setSkus] = useState([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [skuSearch, setSkuSearch] = useState('');
  const [reason, setReason] = useState('');
  const [variantId, setVariantId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [saving, setSaving] = useState(false);
  const [postingId, setPostingId] = useState(null);
  const [confirmPostId, setConfirmPostId] = useState(null);

  useEffect(() => {
    if (!createOpen) return undefined;
    const controller = new AbortController();
    let active = true;
    const timer = window.setTimeout(
      async () => {
        try {
          const res = await api.get('/admin/variants/search', {
            signal: controller.signal,
            query: { q: skuSearch.trim() || undefined, limit: 80 },
          });
          if (!active) return;
          const list = res?.data || [];
          setSkus(list);
          if (list[0])
            setVariantId((prev) =>
              skuSearch.trim() ? String(list[0].variantId) : prev || String(list[0].variantId)
            );
        } catch {
          // ignore transient / abort
        }
      },
      skuSearch.trim() ? 250 : 0
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [createOpen, skuSearch]);

  useEffect(() => {
    api
      .get('/admin/variants/search', { query: { limit: 80 } })
      .then((invRes) => {
        const list = invRes?.data || [];
        setSkus(list);
        if (list[0]) setVariantId((prev) => prev || String(list[0].variantId));
      })
      .catch(() => {});
  }, []);

  const load = async ({ signal } = {}) => {
    setLoading(true);
    setLoadError(null);
    try {
      const iRes = await api.get('/admin/stock-issues', {
        signal,
        query: { page, limit: 20, status: statusFilter, search },
      });
      if (signal?.aborted) return;
      setIssues(iRes?.data || []);
      setPagination(iRes?.pagination || null);
    } catch (err) {
      if (signal?.aborted) return;
      setLoadError(err.message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  };

  const openIssueModal = () => {
    setCreateOpen(true);
    if (skuSearch) setSkuSearch('');
  };

  const closeIssueModal = () => {
    if (saving) return;
    setCreateOpen(false);
    if (skuSearch) setSkuSearch('');
  };

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => load({ signal: controller.signal }), search ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, statusFilter, search]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/admin/stock-issues', {
        reason: reason.trim(),
        items: [{ variantId, quantity: Number(quantity) }],
      });
      toast.success('Đã tạo phiếu xuất kho ở trạng thái nháp.');
      setCreateOpen(false);
      setReason('');
      if (skuSearch) setSkuSearch('');
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handlePost = async () => {
    if (!confirmPostId) return;
    setPostingId(confirmPostId);
    try {
      await api.post(`/admin/stock-issues/${confirmPostId}/post`, {});
      toast.success('Đã chốt phiếu xuất kho.');
      setConfirmPostId(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setPostingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <h1 className="font-serif text-3xl font-semibold text-ink">Phiếu xuất kho</h1>
        <Button size="sm" onClick={openIssueModal}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Tạo phiếu xuất ngoài đơn
        </Button>
      </div>

      <div className="admin-toolbar">
        <Input
          label="Tìm mã phiếu"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
          }}
        />
        <Select
          label="Lọc trạng thái phiếu"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
          }}
        >
          <option value="">Tất cả</option>
          <option value="DRAFT">Nháp</option>
          <option value="POSTED">Đã chốt</option>
          <option value="CANCELLED">Đã hủy</option>
        </Select>
        <LifecycleDelete
          kind="stock-issues"
          records={issues.map((row) => ({ id: row.issueId, name: row.issueCode }))}
          onDone={load}
        />
      </div>
      {loadError && <ErrorState message={loadError} onRetry={load} />}
      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : issues.length === 0 ? (
        <EmptyState title="Chưa có phiếu xuất kho nào" />
      ) : (
        <div className="overflow-x-auto border border-border bg-canvas">
          <table className="w-full min-w-[700px] text-left text-xs">
            <thead className="border-b border-border bg-cream/60 uppercase">
              <tr>
                <th className="px-4 py-3">Mã phiếu</th>
                <th className="px-4 py-3">Loại xuất</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3">Lý do</th>
                <th className="px-4 py-3">Thời gian</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {issues.map((iss) => (
                <tr key={iss.issueId}>
                  <td data-label="Mã phiếu" className="px-4 py-3 font-mono font-semibold">
                    <Link className="underline underline-offset-4" to={detailUrl(iss.issueId)}>
                      {iss.issueCode}
                    </Link>
                  </td>
                  <td data-label="Loại xuất" className="px-4 py-3">
                    {ISSUE_TYPE_LABELS[iss.issueType] || iss.issueType}
                  </td>
                  <td data-label="Trạng thái" className="px-4 py-3">
                    <StatusBadge status={iss.status} />
                  </td>
                  <td data-label="Lý do" className="px-4 py-3 text-muted-strong">
                    {iss.reason || '—'}
                  </td>
                  <td data-label="Thời gian" className="px-4 py-3 text-muted-strong">
                    {formatDateTime(iss.postedAt || iss.createdAt)}
                  </td>
                  <td data-label="Thao tác" className="px-4 py-3 text-right">
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <ButtonLink size="xs" variant="secondary" to={detailUrl(iss.issueId)}>
                        Xem chi tiết
                      </ButtonLink>
                      <DeleteStockDocumentButton
                        endpoint="/admin/stock-issues"
                        id={iss.issueId}
                        code={iss.issueCode}
                        onDeleted={load}
                      />
                      {iss.status === 'DRAFT' && (
                        <Button size="xs" onClick={() => setConfirmPostId(iss.issueId)}>
                          Chốt phiếu
                        </Button>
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

      <Modal open={createOpen} onClose={closeIssueModal} title="Tạo phiếu xuất kho ngoài đơn">
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label="Tìm nhanh SKU / Sản phẩm"
            placeholder="Nhập mã SKU hoặc tên sản phẩm..."
            value={skuSearch}
            onChange={(e) => setSkuSearch(e.target.value)}
          />
          <Select label="Chọn SKU" value={variantId} onChange={(e) => setVariantId(e.target.value)}>
            {skus.map((s) => (
              <option key={s.variantId} value={s.variantId}>
                {s.sku} — Khả dụng: {s.quantityAvailable} ({s.productName})
              </option>
            ))}
          </Select>
          <Input
            label="Số lượng xuất"
            type="number"
            min={1}
            required
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
          <Input
            label="Lý do xuất kho"
            required
            placeholder="Hàng mẫu showroom / hỏng hủy..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" disabled={saving} onClick={closeIssueModal}>
              Hủy
            </Button>
            <Button type="submit" loading={saving}>
              Lưu phiếu nháp
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmPostId)}
        onClose={() => setConfirmPostId(null)}
        onConfirm={handlePost}
        title="Xác nhận chốt phiếu xuất kho"
        description="Xuất kho ngoài đơn chỉ trừ tồn khả dụng và không ảnh hưởng số lượng đang giữ cho đơn hàng."
        confirmLabel="Chốt xuất kho"
        loading={Boolean(postingId)}
      />
    </div>
  );
}

// ==================== AD-09: STOCK CHECKS ====================
export function AdminStockChecksPage() {
  const toast = useToast();
  const { page, setPage, statusFilter, setStatusFilter, search, setSearch, detailUrl } =
    useStockDocumentFilters();
  const [pagination, setPagination] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [checks, setChecks] = useState([]);
  const [skus, setSkus] = useState([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [skuSearch, setSkuSearch] = useState('');
  const [reason, setReason] = useState('');
  const [variantId, setVariantId] = useState('');
  const [countedQty, setCountedQty] = useState(0);
  const [saving, setSaving] = useState(false);
  const [approvingId, setApprovingId] = useState(null);
  const [confirmApproveId, setConfirmApproveId] = useState(null);

  useEffect(() => {
    if (!createOpen) return undefined;
    const controller = new AbortController();
    let active = true;
    const timer = window.setTimeout(
      async () => {
        try {
          const res = await api.get('/admin/variants/search', {
            signal: controller.signal,
            query: { q: skuSearch.trim() || undefined, limit: 80 },
          });
          if (!active) return;
          const list = res?.data || [];
          setSkus(list);
          if (list[0] && skuSearch.trim()) {
            setVariantId(String(list[0].variantId));
            setCountedQty(list[0].quantityOnHand);
          }
        } catch {
          // ignore transient / abort
        }
      },
      skuSearch.trim() ? 250 : 0
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [createOpen, skuSearch]);

  useEffect(() => {
    api
      .get('/admin/variants/search', { query: { limit: 80 } })
      .then((invRes) => {
        const list = invRes?.data || [];
        setSkus(list);
        if (list[0]) {
          setVariantId((prev) => {
            if (prev) return prev;
            setCountedQty(list[0].quantityOnHand);
            return String(list[0].variantId);
          });
        }
      })
      .catch(() => {});
  }, []);

  const load = async ({ signal } = {}) => {
    setLoading(true);
    setLoadError(null);
    try {
      const cRes = await api.get('/admin/stock-checks', {
        signal,
        query: { page, limit: 20, status: statusFilter, search },
      });
      if (signal?.aborted) return;
      setChecks(cRes?.data || []);
      setPagination(cRes?.pagination || null);
    } catch (err) {
      if (signal?.aborted) return;
      setLoadError(err.message);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  };

  const openCheckModal = () => {
    setCreateOpen(true);
    if (skuSearch) setSkuSearch('');
  };

  const closeCheckModal = () => {
    if (saving) return;
    setCreateOpen(false);
    if (skuSearch) setSkuSearch('');
  };

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => load({ signal: controller.signal }), search ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, statusFilter, search]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/admin/stock-checks', {
        reason: reason.trim(),
        items: [{ variantId, countedQty: Number(countedQty) }],
      });
      toast.success('Đã tạo phiếu kiểm kê ở trạng thái nháp.');
      setCreateOpen(false);
      setReason('');
      if (skuSearch) setSkuSearch('');
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleApprove = async () => {
    if (!confirmApproveId) return;
    setApprovingId(confirmApproveId);
    try {
      await api.post(`/admin/stock-checks/${confirmApproveId}/approve`, {});
      toast.success('Đã duyệt phiếu kiểm kê và điều chỉnh tồn kho an toàn.');
      setConfirmApproveId(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setApprovingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <h1 className="font-serif text-3xl font-semibold text-ink">
          Kiểm kê &amp; Điều chỉnh tồn kho
        </h1>
        <Button size="sm" onClick={openCheckModal}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          Tạo phiếu kiểm kê
        </Button>
      </div>

      <div className="admin-toolbar">
        <Input
          label="Tìm mã phiếu"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
          }}
        />
        <Select
          label="Lọc trạng thái phiếu"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
          }}
        >
          <option value="">Tất cả</option>
          <option value="DRAFT">Nháp</option>
          <option value="APPROVED">Đã duyệt</option>
          <option value="CANCELLED">Đã hủy</option>
        </Select>
        <LifecycleDelete
          kind="stock-checks"
          records={checks.map((row) => ({ id: row.checkId, name: row.checkCode }))}
          onDone={load}
        />
      </div>
      {loadError && <ErrorState message={loadError} onRetry={load} />}
      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : checks.length === 0 ? (
        <EmptyState title="Chưa có phiếu kiểm kê kho nào" />
      ) : (
        <div className="overflow-x-auto border border-border bg-canvas">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-b border-border bg-cream/60 uppercase">
              <tr>
                <th className="px-4 py-3">Mã phiếu</th>
                <th className="px-4 py-3">Lý do kiểm kê</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3">Thời gian</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {checks.map((c) => (
                <tr key={c.checkId}>
                  <td data-label="Mã phiếu" className="px-4 py-3 font-mono font-semibold">
                    <Link className="underline underline-offset-4" to={detailUrl(c.checkId)}>
                      {c.checkCode}
                    </Link>
                  </td>
                  <td data-label="Lý do kiểm kê" className="px-4 py-3">
                    {c.reason}
                  </td>
                  <td data-label="Trạng thái" className="px-4 py-3">
                    <StatusBadge status={c.status} />
                  </td>
                  <td data-label="Thời gian" className="px-4 py-3 text-muted-strong">
                    {formatDateTime(c.approvedAt || c.checkedAt)}
                  </td>
                  <td data-label="Thao tác" className="px-4 py-3 text-right">
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <ButtonLink size="xs" variant="secondary" to={detailUrl(c.checkId)}>
                        Xem chi tiết
                      </ButtonLink>
                      <DeleteStockDocumentButton
                        endpoint="/admin/stock-checks"
                        id={c.checkId}
                        code={c.checkCode}
                        onDeleted={load}
                      />
                      {c.status === 'DRAFT' && (
                        <Button size="xs" onClick={() => setConfirmApproveId(c.checkId)}>
                          Duyệt kiểm kê
                        </Button>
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

      <Modal open={createOpen} onClose={closeCheckModal} title="Tạo phiếu kiểm kê kho">
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label="Tìm nhanh SKU / Sản phẩm"
            placeholder="Nhập mã SKU hoặc tên sản phẩm..."
            value={skuSearch}
            onChange={(e) => setSkuSearch(e.target.value)}
          />
          <Select
            label="Chọn SKU kiểm đếm"
            value={variantId}
            onChange={(e) => {
              setVariantId(e.target.value);
              const found = skus.find((s) => String(s.variantId) === e.target.value);
              if (found) setCountedQty(found.quantityOnHand);
            }}
          >
            {skus.map((s) => (
              <option key={s.variantId} value={s.variantId}>
                {s.sku} — Hệ thống: {s.quantityOnHand} (Đang giữ: {s.quantityReserved})
              </option>
            ))}
          </Select>
          <Input
            label="Số lượng thực đếm"
            type="number"
            min={0}
            required
            value={countedQty}
            onChange={(e) => setCountedQty(e.target.value)}
          />
          <Input
            label="Lý do kiểm kê"
            required
            placeholder="Kiểm kê định kỳ cuối tháng..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" disabled={saving} onClick={closeCheckModal}>
              Hủy
            </Button>
            <Button type="submit" loading={saving}>
              Lưu phiếu nháp
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmApproveId)}
        onClose={() => setConfirmApproveId(null)}
        onConfirm={handleApprove}
        title="Xác nhận duyệt kiểm kê tồn kho"
        description="Hệ thống tự động đối chiếu tồn kho mới nhất và không cho phép điều chỉnh thấp hơn số lượng đang giữ cho đơn hàng."
        confirmLabel="Duyệt kiểm kê"
        loading={Boolean(approvingId)}
      />
    </div>
  );
}

// ==================== AD-10: SUPPLIERS ====================
const supplierFields = [
  { key: 'name', label: 'Tên nhà cung cấp', required: true, maxLength: 180 },
  { key: 'phone', label: 'Điện thoại', maxLength: 20 },
  { key: 'email', label: 'Email', type: 'email' },
  { key: 'address', label: 'Địa chỉ' },
];
export function AdminSuppliersPage() {
  return (
    <ReferenceManager
      title="Quản lý Nhà cung cấp"
      endpoint="/admin/suppliers"
      idKey="supplierId"
      fields={supplierFields}
      allowDelete
    />
  );
}
