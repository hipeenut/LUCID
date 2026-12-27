import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Eye, Gift } from 'lucide-react';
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
  Pagination,
  Select,
  StatusBadge,
} from '../../components/ui/UIKit.jsx';
import { formatDateTime, formatVnd, formatVndExact, getStatusMeta } from '../../utils/format.js';
import { RETURN_CONDITION_ADMIN_LABELS as RETURN_CONDITION_LABELS } from '../../utils/constants.js';

// ==================== AD-11: ADMIN ORDERS LIFECYCLE ====================
export function AdminOrdersPage() {
  const { hasRole } = useAuth();
  const toast = useToast();
  const canOrder = hasRole('ADMIN', 'ORDER_STAFF');
  const canWarehouse = hasRole('ADMIN', 'WAREHOUSE_STAFF');

  const [orders, setOrders] = useState([]);
  const [pagination, setPagination] = useState(null);
  const [params, setParams] = useSearchParams();
  const status = params.get('status') || '';
  const search = params.get('search') || '';
  const page = Math.max(1, Number(params.get('page')) || 1);
  const updateFilters = (patch) => {
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        Object.entries(patch).forEach(([k, v]) => {
          if (v && !(k === 'page' && Number(v) <= 1)) next.set(k, String(v));
          else next.delete(k);
        });
        return next;
      },
      { replace: true }
    );
  };
  const setStatus = (val) => updateFilters({ status: val, page: 1 });
  const setSearch = (val) => updateFilters({ search: val, page: 1 });
  const setPage = (val) => updateFilters({ page: val });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const orderIdFromLink = params.get('orderId');
  const [detail, setDetail] = useState(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [confirmAction, setConfirmAction] = useState(null);
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [reconcileItems, setReconcileItems] = useState({});
  const [reconcileNote, setReconcileNote] = useState('');

  const load = useCallback(
    async ({ signal } = {}) => {
      setLoading(true);
      setLoadError(null);
      try {
        const res = await api.get('/admin/orders', {
          signal,
          query: { status, search, page, limit: 15 },
        });
        if (signal?.aborted) return;
        setOrders(res?.data || []);
        setPagination(res?.pagination || null);
      } catch (err) {
        if (signal?.aborted) return;
        setLoadError(err.message || 'Không thể tải danh sách đơn hàng.');
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [status, search, page]
  );

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => load({ signal: controller.signal }), search ? 250 : 0);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [load, search]);

  const openDetail = async (orderId) => {
    try {
      const data = await api.get(`/admin/orders/${orderId}`);
      setDetail(data);
    } catch (err) {
      toast.error(err.message);
    }
  };

  useEffect(() => {
    if (!orderIdFromLink) return;
    api
      .get(`/admin/orders/${orderIdFromLink}`)
      .then(setDetail)
      .catch((err) => toast.error(err.message));
    setParams(
      (previous) => {
        const updated = new URLSearchParams(previous);
        updated.delete('orderId');
        return updated;
      },
      { replace: true }
    );
  }, [orderIdFromLink, setParams, toast]);

  const runAction = async (type, reason = '') => {
    if (!detail) return;
    setActionBusy(true);
    try {
      let updated;
      if (type === 'ISSUE_STOCK') {
        updated = await api.post(`/admin/orders/${detail.order_id}/issue-stock`, {
          note: reason || null,
        });
        toast.success('Đã xuất kho đơn hàng thành công.');
      } else if (type === 'CONFIRM_COD') {
        updated = await api.post(`/admin/orders/${detail.order_id}/confirm-cod`, {});
        toast.success('Đã xác nhận thu tiền COD và hoàn thành đơn hàng!');
      } else if (type === 'RECONCILE_RETURN') {
        updated = await api.post(`/admin/orders/${detail.order_id}/reconcile-return`, {
          note: reason || null,
        });
        toast.success('Kho đã xác nhận nhận và đối soát hàng hoàn từ đơn giao thất bại.');
      } else if (type === 'CANCEL') {
        updated = await api.post(`/admin/orders/${detail.order_id}/cancel`, { reason });
        toast.success('Đã hủy đơn hàng.');
      } else {
        updated = await api.patch(`/admin/orders/${detail.order_id}/status`, {
          status: type,
          reason: reason || undefined,
        });
        toast.success(`Đã chuyển trạng thái đơn sang "${getStatusMeta(type).label}".`);
      }
      setDetail(updated);
      setConfirmAction(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setActionBusy(false);
    }
  };

  const openReconcileModal = () => {
    if (!detail) return;
    const init = {};
    for (const it of detail.items || []) {
      init[it.order_item_id] = {
        restockQty: Number(it.quantity),
        damagedQty: 0,
      };
    }
    setReconcileItems(init);
    setReconcileNote('');
    setReconcileOpen(true);
  };

  const submitReconcileReturn = async (e) => {
    e.preventDefault();
    if (!detail || actionBusy) return;
    setActionBusy(true);
    try {
      const items = (detail.items || []).map((it) => {
        const draft = reconcileItems[it.order_item_id] || {
          restockQty: Number(it.quantity),
          damagedQty: 0,
        };
        return {
          orderItemId: it.order_item_id,
          restockQty: Number(draft.restockQty),
          damagedQty: Number(draft.damagedQty),
        };
      });
      const updated = await api.post(`/admin/orders/${detail.order_id}/reconcile-return`, {
        note: reconcileNote.trim() || null,
        items,
      });
      toast.success('Kho đã xác nhận nhận và đối soát hàng hoàn từ đơn giao thất bại.');
      setDetail(updated);
      setReconcileOpen(false);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-border pb-4">
        <p className="text-[11px] font-medium tracking-[0.2em] text-bronze-text uppercase">
          Điều phối đơn hàng
        </p>
        <h1 className="mt-1 font-serif text-3xl font-semibold text-ink">Quản lý Đơn hàng</h1>
      </div>

      <div className="admin-toolbar admin-toolbar-2">
        <Input
          label="Tìm đơn hàng"
          placeholder="Mã đơn, tên hoặc email khách..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select
          label="Lọc trạng thái đơn"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          <option value="">Tất cả trạng thái</option>
          <option value="PENDING">Chờ xác nhận</option>
          <option value="CONFIRMED">Đã xác nhận</option>
          <option value="PACKING">Đang đóng gói</option>
          <option value="SHIPPING">Đang giao hàng</option>
          <option value="DELIVERY_FAILED">Giao thất bại</option>
          <option value="DELIVERED">Đã giao hàng</option>
          <option value="COMPLETED">Hoàn thành</option>
          <option value="CANCELLED">Đã hủy</option>
        </Select>
      </div>

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={load} />
      ) : orders.length === 0 ? (
        <EmptyState title="Không có đơn hàng nào khớp bộ lọc" />
      ) : (
        <div className="overflow-x-auto border border-border bg-canvas">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead className="border-b border-border bg-cream/60 uppercase">
              <tr>
                <th className="px-4 py-3">Mã đơn</th>
                <th className="px-4 py-3">Khách hàng</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3">COD</th>
                <th className="px-4 py-3">Xuất kho</th>
                <th className="px-4 py-3 text-right">Tổng tiền</th>
                <th className="px-4 py-3">Ngày đặt</th>
                <th className="px-4 py-3 text-right">Chi tiết</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border tabular-nums">
              {orders.map((o) => (
                <tr key={o.order_id}>
                  <td data-label="Mã đơn" className="px-4 py-3 font-mono font-semibold text-ink">
                    {o.order_code}
                  </td>
                  <td data-label="Khách hàng" className="px-4 py-3">
                    <p className="font-medium">{o.customer_name}</p>
                    <p className="text-[11px] text-muted-strong">{o.customer_email}</p>
                  </td>
                  <td data-label="Trạng thái" className="px-4 py-3">
                    <StatusBadge status={o.status} />
                    {o.lifecycleReviewRequired && (
                      <p className="mt-1 text-[11px] font-medium text-amber-800">
                        Cần đối soát hàng ngừng bán
                      </p>
                    )}
                  </td>
                  <td data-label="COD" className="px-4 py-3">
                    <StatusBadge status={o.payment_status} kind="payment" />
                  </td>
                  <td data-label="Xuất kho" className="px-4 py-3">
                    {o.is_stock_issued ? (
                      <span className="font-medium text-emerald-800">Đã xuất</span>
                    ) : (
                      <span className="text-muted">Chưa xuất</span>
                    )}
                  </td>
                  <td data-label="Tổng tiền" className="px-4 py-3 text-right font-semibold">
                    {formatVnd(o.total_amount)}
                  </td>
                  <td data-label="Ngày đặt" className="px-4 py-3 text-muted-strong">
                    {formatDateTime(o.created_at)}
                  </td>
                  <td data-label="Chi tiết" className="px-4 py-3 text-right">
                    <Button variant="subtle" size="xs" onClick={() => openDetail(o.order_id)}>
                      <Eye className="h-3.5 w-3.5" />
                      Xử lý
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination pagination={pagination} onPageChange={setPage} />

      {/* Order Detail & Role-Based Actions Modal */}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail ? `Đơn hàng ${detail.order_code}` : ''}
        subtitle={
          detail
            ? `${detail.customer_name} (${detail.customer_email}) • Đặt lúc ${formatDateTime(detail.created_at)}`
            : ''
        }
        size="xl"
      >
        {detail && (
          <div className="space-y-6">
            {detail.lifecycleReviewRequired && (
              <p
                role="alert"
                className="border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"
              >
                Đơn có sản phẩm ngừng bán. Nhân viên cần đối soát kho và xử lý.{' '}
                {detail.lifecycleReviewReason}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={detail.status} />
                <StatusBadge status={detail.payment_status} kind="payment" />
                <span className="border border-border bg-cream px-2 py-0.5 text-[11px]">
                  {detail.is_stock_issued ? 'Đã xuất kho' : 'Chưa xuất kho'}
                </span>
                {detail.delivery_attempt_count > 0 && (
                  <span className="border border-border px-2 py-0.5 text-[11px]">
                    Lần giao: {detail.delivery_attempt_count}/3
                  </span>
                )}
              </div>

              {/* Strict RBAC + State Machine Actions */}
              <div className="flex flex-wrap gap-2">
                {canOrder && detail.status === 'PENDING' && (
                  <Button size="xs" loading={actionBusy} onClick={() => runAction('CONFIRMED')}>
                    Xác nhận đơn
                  </Button>
                )}
                {canOrder && detail.status === 'CONFIRMED' && (
                  <Button size="xs" loading={actionBusy} onClick={() => runAction('PACKING')}>
                    Chuyển đóng gói
                  </Button>
                )}
                {canWarehouse && detail.status === 'PACKING' && !detail.is_stock_issued && (
                  <Button
                    size="xs"
                    variant="bronze"
                    onClick={() =>
                      setConfirmAction({
                        type: 'ISSUE_STOCK',
                        title: 'Xác nhận xuất kho đơn hàng',
                        desc: 'Thao tác này sẽ xuất hàng khỏi kho và ghi nhận giá vốn cho đơn hàng.',
                        requireReason: false,
                      })
                    }
                  >
                    Xuất kho đơn hàng
                  </Button>
                )}
                {canOrder && detail.status === 'PACKING' && detail.is_stock_issued && (
                  <Button size="xs" loading={actionBusy} onClick={() => runAction('SHIPPING')}>
                    Bắt đầu giao hàng
                  </Button>
                )}
                {canOrder && detail.status === 'SHIPPING' && (
                  <>
                    <Button size="xs" loading={actionBusy} onClick={() => runAction('DELIVERED')}>
                      Giao thành công
                    </Button>
                    <Button
                      size="xs"
                      variant="secondary"
                      onClick={() =>
                        setConfirmAction({
                          type: 'DELIVERY_FAILED',
                          title: 'Ghi nhận giao hàng thất bại',
                          desc: 'Không tự cộng kho. Kho chỉ nhập lại sau khi thực sự nhận lại hàng hoàn.',
                          requireReason: true,
                        })
                      }
                    >
                      Giao thất bại
                    </Button>
                  </>
                )}
                {canOrder &&
                  detail.status === 'DELIVERY_FAILED' &&
                  detail.delivery_attempt_count < 3 &&
                  !detail.return_reconciled_at && (
                    <Button size="xs" loading={actionBusy} onClick={() => runAction('SHIPPING')}>
                      Giao lại lần {detail.delivery_attempt_count + 1}
                    </Button>
                  )}
                {canWarehouse &&
                  detail.status === 'DELIVERY_FAILED' &&
                  !detail.return_reconciled_at && (
                    <Button size="xs" variant="bronze" onClick={openReconcileModal}>
                      Nhận &amp; đối soát hàng hoàn
                    </Button>
                  )}
                {canOrder &&
                  detail.status === 'DELIVERED' &&
                  detail.payment_status === 'PENDING' && (
                    <Button
                      size="xs"
                      variant="bronze"
                      onClick={() =>
                        setConfirmAction({
                          type: 'CONFIRM_COD',
                          title: 'Xác nhận đã thu tiền COD',
                          desc: `Xác nhận thu đủ ${formatVnd(detail.total_amount)} COD và chuyển đơn sang trạng thái Hoàn thành.`,
                          requireReason: false,
                        })
                      }
                    >
                      Xác nhận thu COD
                    </Button>
                  )}
                {canOrder &&
                  ((['PENDING', 'CONFIRMED', 'PACKING'].includes(detail.status) &&
                    !detail.is_stock_issued) ||
                    (detail.status === 'DELIVERY_FAILED' &&
                      Boolean(detail.return_reconciled_at))) && (
                    <Button
                      size="xs"
                      variant="danger"
                      onClick={() =>
                        setConfirmAction({
                          type: 'CANCEL',
                          title: 'Xác nhận hủy đơn hàng',
                          desc: 'Giải phóng tồn giữ (nếu chưa xuất) và hoàn lượt sử dụng khuyến mãi đúng 1 lần.',
                          requireReason: true,
                          danger: true,
                        })
                      }
                    >
                      Hủy đơn
                    </Button>
                  )}
              </div>
            </div>

            {/* Order Items */}
            <div className="overflow-x-auto border border-border">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-cream/60 uppercase">
                  <tr>
                    <th className="px-3 py-2.5">Sản phẩm / SKU</th>
                    <th className="px-3 py-2.5 text-right">SL</th>
                    <th className="px-3 py-2.5 text-right">Đơn giá</th>
                    {canWarehouse && <th className="px-3 py-2.5 text-right">Giá vốn xuất</th>}
                    <th className="px-3 py-2.5 text-right">Thành tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border tabular-nums">
                  {(detail.items || []).map((it) => (
                    <tr key={it.order_item_id}>
                      <td data-label="Sản phẩm / SKU" className="px-3 py-2.5">
                        <div className="flex items-start gap-2.5">
                          {it.image_url_snapshot && (
                            <img
                              src={it.image_url_snapshot}
                              alt={it.product_name_snapshot}
                              loading="lazy"
                              className="h-12 w-10 shrink-0 border border-border object-cover"
                            />
                          )}
                          <div className="min-w-0">
                            <p className="font-medium">
                              {it.is_gift && (
                                <Gift className="mr-1 inline h-3.5 w-3.5 text-bronze-text" />
                              )}
                              {(it.brand_name_snapshot || it.current_brand_name) && (
                                <span className="block text-xs text-bronze-text">
                                  {it.brand_name_snapshot ||
                                    `${it.current_brand_name} (tên hiện tại)`}
                                </span>
                              )}
                              {it.product_name_snapshot}
                              {it.is_available === false && (
                                <span className="ml-2 text-xs text-red-800">Ngừng bán</span>
                              )}
                            </p>
                            <p className="font-mono text-[11px] text-muted-strong">
                              {it.sku_snapshot} • {it.color_name_snapshot}/{it.size_code_snapshot}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td data-label="SL" className="px-3 py-2.5 text-right">
                        {it.quantity}
                      </td>
                      <td data-label="Đơn giá" className="px-3 py-2.5 text-right">
                        {formatVnd(it.unit_price)}
                      </td>
                      {canWarehouse && (
                        <td
                          data-label="Giá vốn xuất"
                          className="px-3 py-2.5 text-right text-muted-strong"
                        >
                          {it.unit_cost != null ? formatVnd(it.unit_cost) : 'Chưa xuất'}
                        </td>
                      )}
                      <td data-label="Thành tiền" className="px-3 py-2.5 text-right font-semibold">
                        {it.is_gift ? 'Quà tặng' : formatVnd(it.line_total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Totals & Address */}
            <div className="grid grid-cols-1 gap-4 text-xs sm:grid-cols-2">
              <div className="border border-border p-4">
                <p className="font-semibold uppercase text-muted">Địa chỉ giao hàng</p>
                <p className="mt-1.5 font-medium text-ink">
                  {detail.recipient_name} • {detail.recipient_phone}
                </p>
                <p className="mt-1 text-muted-strong">{detail.shipping_address_snapshot}</p>
              </div>
              <div className="border border-border bg-cream/40 p-4 tabular-nums space-y-1">
                <div className="flex justify-between">
                  <span>Tạm tính:</span>
                  <span>{formatVnd(detail.subtotal)}</span>
                </div>
                <div className="flex justify-between text-bronze-text">
                  <span>Giảm giá:</span>
                  <span>−{formatVnd(detail.discount_amount)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Ship ròng:</span>
                  <span>
                    {formatVnd(Number(detail.shipping_fee) - Number(detail.shipping_discount))}
                  </span>
                </div>
                {Number(detail.exchange_credit_amount || 0) > 0 && (
                  <div className="flex justify-between text-emerald-800">
                    <span>Khấu trừ đổi hàng:</span>
                    <span>−{formatVnd(detail.exchange_credit_amount)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-border pt-1.5 font-semibold text-sm">
                  <span>Tổng COD:</span>
                  <span>{formatVnd(detail.total_amount)}</span>
                </div>
              </div>
            </div>

            {/* History */}
            <div>
              <p className="text-xs font-semibold uppercase text-muted">Nhật ký trạng thái</p>
              <ul className="mt-2 space-y-2 border-l-2 border-border pl-4 text-xs">
                {(detail.statusHistory || []).map((h) => (
                  <li key={h.history_id}>
                    <StatusBadge status={h.new_status} />{' '}
                    <span className="ml-2 font-medium">{h.actor_name}</span>{' '}
                    <span className="text-muted-strong">({formatDateTime(h.created_at)})</span>
                    {h.reason && <p className="mt-0.5 text-muted-strong">{h.reason}</p>}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={reconcileOpen && Boolean(detail)}
        onClose={() => !actionBusy && setReconcileOpen(false)}
        title="Nhận & Đối soát hàng hoàn về kho"
        subtitle="Kiểm đếm số lượng nhập lại kho đạt chuẩn và số lượng hư hỏng không nhập kho."
        size="lg"
      >
        {detail && (
          <form onSubmit={submitReconcileReturn} className="space-y-4">
            <div className="space-y-3">
              {(detail.items || []).map((it) => {
                const totalQty = Number(it.quantity);
                const draft = reconcileItems[it.order_item_id] || {
                  restockQty: totalQty,
                  damagedQty: 0,
                };
                return (
                  <div
                    key={it.order_item_id}
                    className="grid grid-cols-1 gap-3 border border-border bg-cream/30 p-3 sm:grid-cols-4"
                  >
                    <div className="sm:col-span-2">
                      <p className="text-sm font-medium text-ink">{it.product_name_snapshot}</p>
                      <p className="font-mono text-xs text-muted-strong">
                        {it.sku_snapshot} • Đã xuất: {totalQty}
                      </p>
                    </div>
                    <Input
                      label="SL nhập kho đạt chuẩn"
                      type="number"
                      min={0}
                      max={totalQty}
                      required
                      value={draft.restockQty}
                      onChange={(e) => {
                        const restock = Math.max(
                          0,
                          Math.min(totalQty, Number(e.target.value) || 0)
                        );
                        setReconcileItems((prev) => ({
                          ...prev,
                          [it.order_item_id]: {
                            restockQty: restock,
                            damagedQty: totalQty - restock,
                          },
                        }));
                      }}
                    />
                    <Input
                      label="SL hư hỏng (không nhập)"
                      type="number"
                      min={0}
                      max={totalQty}
                      required
                      value={draft.damagedQty}
                      onChange={(e) => {
                        const damaged = Math.max(
                          0,
                          Math.min(totalQty, Number(e.target.value) || 0)
                        );
                        setReconcileItems((prev) => ({
                          ...prev,
                          [it.order_item_id]: {
                            restockQty: totalQty - damaged,
                            damagedQty: damaged,
                          },
                        }));
                      }}
                    />
                  </div>
                );
              })}
            </div>
            <Input
              label="Ghi chú đối soát kho"
              placeholder="Ví dụ: Hàng nguyên seal / rách bao bì khi vận chuyển hoàn..."
              value={reconcileNote}
              onChange={(e) => setReconcileNote(e.target.value)}
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="secondary"
                disabled={actionBusy}
                onClick={() => setReconcileOpen(false)}
              >
                Hủy bỏ
              </Button>
              <Button type="submit" loading={actionBusy}>
                Xác nhận
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        onConfirm={(reason) => runAction(confirmAction.type, reason)}
        title={confirmAction?.title || ''}
        description={confirmAction?.desc || ''}
        requireReason={Boolean(confirmAction?.requireReason)}
        danger={Boolean(confirmAction?.danger)}
        loading={actionBusy}
      />
    </div>
  );
}

// ==================== AD-12: ADMIN RETURNS WORKFLOW ====================
export function AdminReturnsPage() {
  const { hasRole } = useAuth();
  const toast = useToast();
  const canOrder = hasRole('ADMIN', 'ORDER_STAFF');
  const canWarehouse = hasRole('ADMIN', 'WAREHOUSE_STAFF');

  const [returns, setReturns] = useState([]);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState(null);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [detail, setDetail] = useState(null);
  const [busy, setBusy] = useState(false);

  const [isStoreFault, setIsStoreFault] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [resolveOpen, setResolveOpen] = useState(false);
  const [pendingExchangeError, setPendingExchangeError] = useState(null);
  const [inspectDrafts, setInspectDrafts] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await api.get('/admin/returns', { query: { status, page, limit: 20 } });
      setReturns(res?.data || []);
      setPagination(res?.pagination || null);
    } catch (err) {
      setLoadError(err.message || 'Không thể tải danh sách yêu cầu đổi trả.');
    } finally {
      setLoading(false);
    }
  }, [status, page]);

  useEffect(() => {
    load();
  }, [load]);

  const openDetail = async (returnId) => {
    try {
      const data = await api.get(`/admin/returns/${returnId}`);
      setDetail(data);
      setPendingExchangeError(null);
      setIsStoreFault(Boolean(data.is_store_fault));
      const drafts = {};
      for (const it of data.items || []) {
        drafts[it.return_item_id] = {
          condition: it.condition || 'GOOD',
          acceptedQty: it.accepted_qty || it.quantity,
          restockQty: it.condition === 'GOOD' || !it.condition ? it.restock_qty || it.quantity : 0,
          giftDeductionAmount: it.gift_deduction_amount || '0.00',
          inspectionNote: it.inspection_note || '',
        };
      }
      setInspectDrafts(drafts);
    } catch (err) {
      toast.error(err.message);
    }
  };

  const handleStep = async (endpoint, payload = {}, successMsg = 'Cập nhật thành công.') => {
    if (!detail) return false;
    setBusy(true);
    try {
      const updated = await api.post(`/admin/returns/${detail.return_id}/${endpoint}`, payload);
      setDetail(updated);
      setRejectOpen(false);
      setResolveOpen(false);
      setPendingExchangeError(null);
      toast.success(successMsg);
      await load();
      return true;
    } catch (err) {
      if (err.code === 'PENDING_ORDER_LIMIT_EXCEEDED') {
        setResolveOpen(false);
        setPendingExchangeError(err.message);
        return false;
      }
      if (err.code === 'ORDER_VALUE_LIMIT_EXCEEDED') {
        setResolveOpen(false);
        const detailNote =
          err.details?.totalAmount && err.details?.orderValueLimit
            ? ` (COD cần thu: ${formatVndExact(err.details.totalAmount)} / Hạn mức hạng: ${formatVndExact(err.details.orderValueLimit)})`
            : '';
        setPendingExchangeError(`${err.message}${detailNote}`);
        return false;
      }
      toast.error(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleInspectSubmit = async (e) => {
    e.preventDefault();
    const items = (detail.items || []).map((it) => {
      const d = inspectDrafts[it.return_item_id];
      return {
        returnItemId: it.return_item_id,
        condition: d.condition,
        acceptedQty: d.condition === 'DAMAGED_BY_CUSTOMER' ? 0 : Number(d.acceptedQty),
        restockQty: d.condition === 'GOOD' ? Number(d.restockQty) : 0,
        giftDeductionAmount: d.giftDeductionAmount || '0.00',
        inspectionNote: d.inspectionNote || null,
      };
    });
    await handleStep('inspect', { items }, 'Kho đã kiểm định & cập nhật nhập lại hàng đạt chuẩn.');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
        <h1 className="font-serif text-3xl font-semibold text-ink">
          Quản lý Đổi trả &amp; Hoàn tiền
        </h1>
        <div className="w-48">
          <Select
            aria-label="Lọc trạng thái đổi trả"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">Tất cả trạng thái</option>
            <option value="REQUESTED">Đã gửi yêu cầu</option>
            <option value="APPROVED">Đã duyệt</option>
            <option value="RECEIVED">Kho đã nhận</option>
            <option value="INSPECTED">Đã kiểm định</option>
            <option value="RESOLVED">Đã hoàn tất</option>
            <option value="REJECTED">Từ chối</option>
          </Select>
        </div>
      </div>

      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : loadError ? (
        <ErrorState message={loadError} onRetry={load} />
      ) : returns.length === 0 ? (
        <EmptyState title="Chưa có phiếu đổi trả nào" />
      ) : (
        <div className="overflow-x-auto border border-border bg-canvas">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b border-border bg-cream/60 uppercase">
              <tr>
                <th className="px-4 py-3">Mã phiếu</th>
                <th className="px-4 py-3">Đơn gốc</th>
                <th className="px-4 py-3">Khách hàng</th>
                <th className="px-4 py-3">Loại</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Đã hoàn</th>
                <th className="px-4 py-3 text-right">Xử lý</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border tabular-nums">
              {returns.map((r) => (
                <tr key={r.return_id}>
                  <td data-label="Mã phiếu" className="px-4 py-3 font-mono font-semibold">
                    {r.return_code}
                  </td>
                  <td data-label="Đơn gốc" className="px-4 py-3 font-mono">
                    {r.order_code}
                  </td>
                  <td data-label="Khách hàng" className="px-4 py-3">
                    {r.customer_name}
                  </td>
                  <td data-label="Loại" className="px-4 py-3">
                    {r.type === 'EXCHANGE' ? 'Đổi hàng' : 'Trả hàng'}
                  </td>
                  <td data-label="Trạng thái" className="px-4 py-3">
                    <StatusBadge status={r.status} />
                  </td>
                  <td data-label="Đã hoàn" className="px-4 py-3 text-right font-semibold">
                    {r.refunded_amount ? formatVnd(r.refunded_amount) : '—'}
                  </td>
                  <td data-label="Xử lý" className="px-4 py-3 text-right">
                    <Button variant="subtle" size="xs" onClick={() => openDetail(r.return_id)}>
                      Xem &amp; xử lý
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Return Workflow Modal */}
      <Pagination pagination={pagination} onPageChange={setPage} />
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={
          detail
            ? `Phiếu ${detail.return_code} (${detail.type === 'EXCHANGE' ? 'Đổi hàng' : 'Trả hàng'})`
            : ''
        }
        subtitle={detail ? `Đơn gốc ${detail.order_code} • ${detail.customer_name}` : ''}
        size="xl"
      >
        {detail && (
          <div className="space-y-6 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
              <div className="flex items-center gap-2">
                <StatusBadge status={detail.status} />
                {detail.is_store_fault && (
                  <span className="border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs text-amber-900">
                    Lỗi cửa hàng
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                {canOrder && detail.status === 'REQUESTED' && (
                  <>
                    <label className="flex items-center gap-1.5 border border-border px-2.5 py-1 text-xs">
                      <input
                        type="checkbox"
                        checked={isStoreFault}
                        onChange={(e) => setIsStoreFault(e.target.checked)}
                        className="accent-ink"
                      />
                      Lỗi cửa hàng
                    </label>
                    <Button
                      size="xs"
                      loading={busy}
                      onClick={() =>
                        handleStep('approve', { isStoreFault }, 'Đã duyệt yêu cầu đổi trả.')
                      }
                    >
                      Duyệt yêu cầu
                    </Button>
                    <Button size="xs" variant="danger" onClick={() => setRejectOpen(true)}>
                      Từ chối
                    </Button>
                  </>
                )}
                {canWarehouse && detail.status === 'APPROVED' && (
                  <Button
                    size="xs"
                    variant="bronze"
                    loading={busy}
                    onClick={() =>
                      handleStep('receive', {}, 'Kho đã xác nhận tiếp nhận hàng hoàn.')
                    }
                  >
                    Xác nhận kho đã nhận hàng
                  </Button>
                )}
                {canOrder && detail.status === 'INSPECTED' && (
                  <Button
                    size="xs"
                    variant="bronze"
                    loading={busy}
                    onClick={() => setResolveOpen(true)}
                  >
                    {detail.type === 'EXCHANGE'
                      ? 'Tạo đơn đổi thay thế & Hoàn tất'
                      : 'Hoàn tiền & Hoàn tất'}
                  </Button>
                )}
              </div>
            </div>

            {pendingExchangeError && (
              <p role="alert" className="border border-amber-300 bg-amber-50 p-3 text-amber-900">
                {pendingExchangeError}
              </p>
            )}
            <p className="text-xs text-muted-strong">
              <strong>Lý do khách gửi:</strong> {detail.reason}
            </p>

            {/* Inspection Form when RECEIVED and WAREHOUSE_STAFF/ADMIN */}
            {canWarehouse && detail.status === 'RECEIVED' ? (
              <form
                onSubmit={handleInspectSubmit}
                className="space-y-4 border border-ink bg-cream/40 p-4"
              >
                <p className="text-xs font-semibold tracking-wider uppercase">
                  Kiểm định chất lượng hàng hoàn (chỉ hàng đạt chuẩn được nhập lại kho)
                </p>
                {(detail.items || []).map((it) => {
                  const d = inspectDrafts[it.return_item_id] || {
                    condition: 'GOOD',
                    acceptedQty: it.quantity,
                    restockQty: it.quantity,
                    giftDeductionAmount: '0.00',
                    inspectionNote: '',
                  };
                  return (
                    <div
                      key={it.return_item_id}
                      className="grid grid-cols-1 gap-3 border border-border bg-canvas p-3 sm:grid-cols-5"
                    >
                      <div className="sm:col-span-2">
                        <p className="font-medium text-ink">{it.product_name_snapshot}</p>
                        <p className="text-xs text-muted-strong">
                          SKU {it.sku_snapshot} • SL trả: {it.quantity}
                        </p>
                      </div>
                      <Select
                        label="Tình trạng"
                        value={d.condition}
                        onChange={(e) => {
                          const cond = e.target.value;
                          setInspectDrafts({
                            ...inspectDrafts,
                            [it.return_item_id]: {
                              ...d,
                              condition: cond,
                              acceptedQty: cond === 'DAMAGED_BY_CUSTOMER' ? 0 : it.quantity,
                              restockQty: cond === 'GOOD' ? it.quantity : 0,
                            },
                          });
                        }}
                      >
                        <option value="GOOD">Đạt chuẩn — Nhập lại kho</option>
                        <option value="DEFECTIVE_STORE">Lỗi sản phẩm — Không nhập lại kho</option>
                        <option value="DAMAGED_BY_CUSTOMER">
                          Hư hại do khách — Không hỗ trợ hoàn
                        </option>
                      </Select>
                      <Input
                        label="SL chấp nhận"
                        type="number"
                        min={0}
                        max={it.quantity}
                        disabled={d.condition === 'DAMAGED_BY_CUSTOMER'}
                        value={d.acceptedQty}
                        onChange={(e) => {
                          const nextAccepted = Math.max(
                            0,
                            Math.min(Number(it.quantity), Number(e.target.value) || 0)
                          );
                          setInspectDrafts({
                            ...inspectDrafts,
                            [it.return_item_id]: {
                              ...d,
                              acceptedQty: nextAccepted,
                              restockQty:
                                d.condition === 'GOOD'
                                  ? Math.min(Number(d.restockQty || 0), nextAccepted)
                                  : 0,
                            },
                          });
                        }}
                      />
                      <Input
                        label="SL nhập lại kho"
                        type="number"
                        min={0}
                        max={d.acceptedQty}
                        disabled={d.condition !== 'GOOD'}
                        value={d.condition === 'GOOD' ? d.restockQty : 0}
                        onChange={(e) =>
                          setInspectDrafts({
                            ...inspectDrafts,
                            [it.return_item_id]: { ...d, restockQty: Number(e.target.value) },
                          })
                        }
                      />
                      <div className="sm:col-span-2">
                        <Input
                          label="Khấu trừ quà tặng không hoàn (đ)"
                          type="number"
                          min={0}
                          value={d.giftDeductionAmount}
                          onChange={(e) =>
                            setInspectDrafts({
                              ...inspectDrafts,
                              [it.return_item_id]: { ...d, giftDeductionAmount: e.target.value },
                            })
                          }
                        />
                      </div>
                      <div className="sm:col-span-3">
                        <Input
                          label="Ghi chú kiểm định"
                          placeholder="Tình trạng tem mác, bao bì..."
                          value={d.inspectionNote || ''}
                          onChange={(e) =>
                            setInspectDrafts({
                              ...inspectDrafts,
                              [it.return_item_id]: { ...d, inspectionNote: e.target.value },
                            })
                          }
                        />
                      </div>
                    </div>
                  );
                })}
                <div className="flex justify-end">
                  <Button type="submit" loading={busy}>
                    Xác nhận kết quả kiểm định
                  </Button>
                </div>
              </form>
            ) : (
              <div className="overflow-x-auto border border-border">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-cream/60 uppercase">
                    <tr>
                      <th className="px-3 py-2">Sản phẩm</th>
                      <th className="px-3 py-2 text-right">SL yêu cầu</th>
                      <th className="px-3 py-2">Tình trạng</th>
                      <th className="px-3 py-2 text-right">Chấp nhận / Nhập kho</th>
                      <th className="px-3 py-2 text-right">Dự tính hoàn</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular-nums">
                    {(detail.items || []).map((it) => (
                      <tr key={it.return_item_id}>
                        <td data-label="Sản phẩm" className="px-3 py-2">
                          {it.product_name_snapshot} ({it.sku_snapshot})
                          {it.exchange_sku && (
                            <p className="text-[11px] text-bronze-text">
                              Đổi sang: {it.exchange_sku}
                            </p>
                          )}
                        </td>
                        <td data-label="SL yêu cầu" className="px-3 py-2 text-right">
                          {it.quantity}
                        </td>
                        <td data-label="Tình trạng" className="px-3 py-2">
                          {RETURN_CONDITION_LABELS[it.condition] || 'Chờ kiểm định'}
                        </td>
                        <td data-label="Chấp nhận / Nhập kho" className="px-3 py-2 text-right">
                          {it.accepted_qty} / {it.restock_qty}
                        </td>
                        <td
                          data-label="Dự tính hoàn"
                          className="px-3 py-2 text-right font-semibold"
                        >
                          {formatVnd(it.refund_amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Refund Preview / Completed Refund / Replacement Order */}
            {detail.refund ? (
              <div className="grid grid-cols-1 gap-3 border border-emerald-300 bg-emerald-50 p-4 text-xs sm:grid-cols-3 tabular-nums">
                <div>
                  <span className="text-emerald-900">Đã hoàn tiền hàng:</span>
                  <p className="font-semibold text-emerald-950">
                    {formatVnd(detail.refund.merchandise_amount)}
                  </p>
                </div>
                <div>
                  <span className="text-emerald-900">Đã hoàn phí ship:</span>
                  <p className="font-semibold text-emerald-950">
                    {formatVnd(detail.refund.shipping_amount)}
                  </p>
                </div>
                <div>
                  <span className="text-emerald-900">Tổng đã hoàn:</span>
                  <p className="text-sm font-semibold text-emerald-950">
                    {formatVnd(detail.refund.amount)}
                  </p>
                </div>
              </div>
            ) : (
              detail.refundPreview && (
                <div className="grid grid-cols-1 gap-3 border border-border bg-cream/40 p-4 text-xs sm:grid-cols-3 tabular-nums">
                  <div>
                    <span className="text-muted-strong">Hoàn tiền hàng:</span>
                    <p className="font-semibold text-ink">
                      {formatVnd(detail.refundPreview.merchandise_refund)}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-strong">Hoàn phí ship:</span>
                    <p className="font-semibold text-ink">
                      {formatVnd(detail.refundPreview.shipping_refund)}
                    </p>
                  </div>
                  <div>
                    <span className="text-muted-strong">Tổng hoàn dự kiến:</span>
                    <p className="text-sm font-semibold text-emerald-800">
                      {formatVnd(detail.refundPreview.total_refund)}
                    </p>
                  </div>
                </div>
              )
            )}

            {detail.replacementOrder && (
              <div className="border border-emerald-300 bg-emerald-50 p-4 text-xs">
                <p className="font-semibold text-emerald-900">
                  Đã tạo đơn đổi thay thế:{' '}
                  <span className="font-mono">{detail.replacementOrder.order_code}</span>
                </p>
                <p className="mt-1 text-emerald-800">
                  Khấu trừ đổi hàng: {formatVnd(detail.replacementOrder.exchange_credit_amount)} •
                  COD chênh lệch: {formatVnd(detail.replacementOrder.total_amount)}
                </p>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        onConfirm={(reason) => handleStep('reject', { reason }, 'Đã từ chối yêu cầu đổi trả.')}
        title="Từ chối yêu cầu đổi trả"
        requireReason
        danger
        confirmLabel="Xác nhận từ chối"
        loading={busy}
      />

      <ConfirmDialog
        open={resolveOpen}
        onClose={() => !busy && setResolveOpen(false)}
        onConfirm={async () => {
          await handleStep(
            'resolve',
            {},
            detail?.type === 'EXCHANGE'
              ? 'Đã hoàn tất đổi hàng và tạo đơn thay thế!'
              : 'Đã xác nhận hoàn tiền và hoàn tất phiếu trả hàng!'
          );
        }}
        title={
          detail?.type === 'EXCHANGE'
            ? 'Xác nhận tạo đơn đổi thay thế'
            : 'Xác nhận hoàn tiền & hoàn tất'
        }
        description="Thao tác này không thể hoàn tác và sẽ cập nhật trực tiếp báo cáo doanh thu / công nợ hoàn tiền."
        confirmLabel="Xác nhận thực hiện"
        loading={busy}
      />
    </div>
  );
}
