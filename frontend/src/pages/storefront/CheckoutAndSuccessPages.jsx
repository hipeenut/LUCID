import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  MapPin,
  Tag,
  Gift,
  AlertTriangle,
  CheckCircle2,
  Plus,
  Truck,
  Banknote,
} from 'lucide-react';
import { api } from '../../services/apiClient.js';
import { useCart } from '../../contexts/CartContext.jsx';
import { useToast } from '../../contexts/ToastContext.jsx';
import {
  Button,
  ButtonLink,
  ErrorState,
  Input,
  LoadingSkeleton,
  Select,
  StatusBadge,
} from '../../components/ui/UIKit.jsx';
import { formatDateTime, formatVnd } from '../../utils/format.js';
import { formatVoucherBenefit, formatVoucherReason } from '../../utils/constants.js';

function createIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `lucid-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const orderLimitCurrency = new Intl.NumberFormat('vi-VN', {
  style: 'currency',
  currency: 'VND',
  maximumFractionDigits: 2,
});

export function CheckoutPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { refreshCart } = useCart();
  const selectedKey = searchParams.get('items');
  const toast = useToast();

  const [addresses, setAddresses] = useState([]);
  const [savedVouchers, setSavedVouchers] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState('');
  const [voucherInput, setVoucherInput] = useState('');
  const [appliedVoucherCode, setAppliedVoucherCode] = useState('');
  const [preview, setPreview] = useState(null);
  const [pendingCapacity, setPendingCapacity] = useState(null);
  const [checkingPending, setCheckingPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [previewing, setPreviewing] = useState(false);
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  // Quick-add address state
  const [showAddAddress, setShowAddAddress] = useState(false);
  const [addrForm, setAddrForm] = useState({
    recipientName: '',
    phone: '',
    province: 'TP. Hồ Chí Minh',
    district: '',
    ward: '',
    streetAddress: '',
    isDefault: true,
  });
  const [savingAddr, setSavingAddr] = useState(false);

  // Khóa Idempotency-Key ổn định cho mỗi phiên đặt đơn (chỉ làm mới khi nội dung/tổng tiền thay đổi)
  const idempotencyKeyRef = useRef(createIdempotencyKey());
  const lastPendingSyncRef = useRef(0);

  const refreshPendingCapacity = useCallback(async () => {
    setCheckingPending(true);
    try {
      setPendingCapacity(await api.get('/orders/pending-capacity'));
    } catch {
      // Checkout still enforces the limit on submission if the counter is unavailable.
    } finally {
      setCheckingPending(false);
    }
  }, []);

  const loadPreview = useCallback(
    async (vCode = '') => {
      setPreviewing(true);
      setError(null);
      try {
        const data = await api.post('/checkout/preview', {
          voucherCode: vCode.trim() || null,
          selectedCartItemIds: selectedKey
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
        });
        setPreview(data);
        idempotencyKeyRef.current = createIdempotencyKey();
        return data;
      } catch (err) {
        setPreview(null);
        setError(err);
        return null;
      } finally {
        setPreviewing(false);
      }
    },
    [selectedKey]
  );

  const bootstrap = useCallback(async () => {
    setLoading(true);
    const initialCode = (searchParams.get('voucher') || '').trim().toUpperCase();
    if (initialCode) {
      setVoucherInput(initialCode);
      setAppliedVoucherCode(initialCode);
    }
    try {
      const [addrRes, savedRes] = await Promise.all([
        api.get('/addresses'),
        api.get('/vouchers/saved').catch(() => ({ data: [] })),
        refreshPendingCapacity(),
        loadPreview(initialCode),
      ]);
      const list = addrRes?.data || [];
      setAddresses(list);
      setSavedVouchers(savedRes?.data || []);
      const def = list.find((a) => a.isDefault) || list[0];
      if (def) setSelectedAddressId(String(def.addressId));
      else setShowAddAddress(true);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, [loadPreview, refreshPendingCapacity, searchParams]);

  useEffect(() => {
    if (selectedKey) bootstrap();
  }, [bootstrap, selectedKey]);

  useEffect(() => {
    const syncOnFocus = () => {
      const now = Date.now();
      if (now - lastPendingSyncRef.current < 2000) return;
      lastPendingSyncRef.current = now;
      refreshPendingCapacity();
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') syncOnFocus();
    };
    window.addEventListener('focus', syncOnFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', syncOnFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refreshPendingCapacity]);

  const formatSavedVoucherOption = (v) => {
    const benefit = formatVoucherBenefit(v);
    const minNote = Number(v.minOrderValue) > 0 ? ` — Đơn từ ${formatVnd(v.minOrderValue)}` : '';
    const statusNote = !v.isUsable ? ` [${formatVoucherReason(v.unavailableReason)}]` : '';
    return `${v.code} • ${benefit}${minNote}${statusNote}`;
  };

  const applyVoucherCode = async (rawCode) => {
    const code = rawCode.trim().toUpperCase();
    setVoucherInput(code);
    const res = await loadPreview(code);
    if (res) {
      setAppliedVoucherCode(code);
      if (code && res.voucherStatus) {
        if (res.voucherStatus.applied) {
          toast.success(`Đã áp dụng mã ${res.voucherStatus.code}.`);
        } else {
          toast.error(
            `Mã ${res.voucherStatus.code} không áp dụng được: ${formatVoucherReason(res.voucherStatus.reason)}.`
          );
        }
      }
    } else if (code) {
      setAppliedVoucherCode('');
      toast.error(`Mã ${code} không áp dụng được.`);
    } else {
      setAppliedVoucherCode('');
    }
  };

  const handleApplyVoucher = async (e) => {
    e.preventDefault();
    await applyVoucherCode(voucherInput);
  };

  const handleSelectSavedVoucher = async (e) => {
    const selectedCode = e.target.value;
    await applyVoucherCode(selectedCode);
  };

  const handleCreateAddress = async (e) => {
    e.preventDefault();
    setSavingAddr(true);
    try {
      const created = await api.post('/addresses', addrForm);
      setAddresses((prev) => [
        created,
        ...prev.map((a) => (created.isDefault ? { ...a, isDefault: false } : a)),
      ]);
      setSelectedAddressId(String(created.addressId));
      setShowAddAddress(false);
      setAddrForm({
        recipientName: '',
        phone: '',
        province: 'TP. Hồ Chí Minh',
        district: '',
        ward: '',
        streetAddress: '',
        isDefault: false,
      });
      toast.success('Đã lưu địa chỉ giao hàng.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSavingAddr(false);
    }
  };

  const handlePlaceOrder = async () => {
    if (submitting) return;
    if (!selectedAddressId) {
      toast.error('Vui lòng chọn hoặc thêm địa chỉ giao hàng.');
      return;
    }
    if (!preview) {
      toast.error('Không có dữ liệu xem trước đơn hàng.');
      return;
    }
    setSubmitting(true);
    try {
      const expectedGiftCount = (preview.gifts || []).reduce(
        (sum, g) => sum + Number(g.quantity || 0),
        0
      );
      const order = await api.post(
        '/orders',
        {
          addressId: selectedAddressId,
          voucherCode: preview.voucherStatus?.applied ? preview.voucherStatus.code : null,
          expectedTotal: preview.totalAmount,
          selectedCartItemIds: preview.selectedCartItemIds,
          expectedPreviewToken: preview.previewToken,
          expectedGiftCount,
        },
        {
          headers: { 'Idempotency-Key': idempotencyKeyRef.current },
        }
      );
      await refreshCart();
      toast.success(`Đặt hàng thành công! Mã đơn ${order.order_code}.`);
      navigate(`/order-success/${order.order_id}`);
    } catch (err) {
      if (err.code === 'PENDING_ORDER_LIMIT_EXCEEDED') {
        if (err.details) setPendingCapacity(err.details);
        else toast.error(err.message);
        return;
      }
      if (err.code === 'ORDER_VALUE_LIMIT_EXCEEDED') {
        setPreview(null);
        setError(err);
        return;
      }
      if (err.code === 'CART_SELECTION_CHANGED') {
        await refreshCart();
        setPreview(null);
        setError(err);
        return;
      }
      const refreshableCodes = [
        'PRICE_CHANGED',
        'GIFT_OUT_OF_STOCK',
        'FLASH_SALE_QUOTA_EXCEEDED',
        'VOUCHER_LIMIT_EXCEEDED',
        'VOUCHER_PER_USER_LIMIT_EXCEEDED',
        'VOUCHER_EXPIRED',
        'VOUCHER_INACTIVE',
        'PROMOTION_EXPIRED',
        'PROMOTION_LIMIT_EXCEEDED',
        'INSUFFICIENT_STOCK',
      ];
      if (refreshableCodes.includes(err.code)) {
        toast.error(
          err.message ||
            'Giá, tồn kho hoặc ưu đãi vừa thay đổi. Hệ thống đang cập nhật lại bảng tính mới nhất.'
        );
        await loadPreview(appliedVoucherCode);
      } else {
        toast.error(err.message);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (!selectedKey) {
    const voucher = searchParams.get('voucher');
    return (
      <Navigate replace to={voucher ? '/cart?voucher=' + encodeURIComponent(voucher) : '/cart'} />
    );
  }
  if (loading) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
        <LoadingSkeleton rows={6} />
      </div>
    );
  }

  const orderLimitExceeded = error?.code === 'ORDER_VALUE_LIMIT_EXCEEDED';
  const pendingFull =
    pendingCapacity && pendingCapacity.pendingOrderCount >= pendingCapacity.pendingOrderLimit;
  if (error && !preview && !orderLimitExceeded) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-14">
        <ErrorState message={error.message} onRetry={bootstrap} />
        <div className="mt-6 text-center">
          <ButtonLink to="/cart" variant="secondary">
            Quay lại giỏ hàng
          </ButtonLink>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="border-b border-border pb-5">
        <p className="text-[11px] font-medium tracking-[0.22em] text-bronze-text uppercase">
          Thanh toán COD
        </p>
        <h1 className="mt-1 font-serif text-4xl font-semibold text-ink">Xác nhận đặt hàng</h1>
      </div>

      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Left: Shipping Address + Voucher + Payment */}
        <div className="space-y-8 lg:col-span-7">
          {/* Shipping Address */}
          <section className="border border-border bg-canvas p-6">
            <div className="flex items-center justify-between gap-2 border-b border-border pb-3">
              <h2 className="inline-flex items-center gap-2 font-serif text-2xl font-semibold">
                <MapPin className="h-5 w-5 text-bronze-text" />
                Địa chỉ nhận hàng
              </h2>
              <Button variant="subtle" size="xs" onClick={() => setShowAddAddress((v) => !v)}>
                <Plus className="h-3.5 w-3.5" />
                {showAddAddress ? 'Ẩn biểu mẫu' : 'Thêm địa chỉ'}
              </Button>
            </div>

            {addresses.length > 0 && (
              <div className="mt-4 space-y-3">
                {addresses.map((addr) => {
                  const selected = String(addr.addressId) === selectedAddressId;
                  return (
                    <label
                      key={addr.addressId}
                      className={`flex cursor-pointer items-start gap-3 border p-4 transition-colors ${
                        selected ? 'border-ink bg-cream/60' : 'border-border hover:border-ink/50'
                      }`}
                    >
                      <input
                        type="radio"
                        name="shippingAddress"
                        value={addr.addressId}
                        checked={selected}
                        onChange={() => setSelectedAddressId(String(addr.addressId))}
                        className="mt-1 accent-ink"
                      />
                      <div className="text-sm">
                        <p className="font-medium text-ink">
                          {addr.recipientName}{' '}
                          <span className="font-normal text-muted-strong">• {addr.phone}</span>
                          {addr.isDefault && (
                            <span className="ml-2 border border-bronze px-1.5 py-0.5 text-[10px] text-bronze-text uppercase">
                              Mặc định
                            </span>
                          )}
                        </p>
                        <p className="mt-1 text-muted-strong">
                          {addr.streetAddress}, {addr.ward}, {addr.district}, {addr.province}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}

            {showAddAddress && (
              <form
                onSubmit={handleCreateAddress}
                className="mt-5 grid grid-cols-1 gap-4 border-t border-border pt-5 sm:grid-cols-2"
              >
                <Input
                  label="Họ tên người nhận"
                  required
                  value={addrForm.recipientName}
                  onChange={(e) => setAddrForm({ ...addrForm, recipientName: e.target.value })}
                />
                <Input
                  label="Số điện thoại"
                  required
                  value={addrForm.phone}
                  onChange={(e) => setAddrForm({ ...addrForm, phone: e.target.value })}
                />
                <Input
                  label="Tỉnh / Thành phố"
                  required
                  value={addrForm.province}
                  onChange={(e) => setAddrForm({ ...addrForm, province: e.target.value })}
                />
                <Input
                  label="Quận / Huyện"
                  required
                  value={addrForm.district}
                  onChange={(e) => setAddrForm({ ...addrForm, district: e.target.value })}
                />
                <Input
                  label="Phường / Xã"
                  required
                  value={addrForm.ward}
                  onChange={(e) => setAddrForm({ ...addrForm, ward: e.target.value })}
                />
                <Input
                  label="Số nhà, tên đường"
                  required
                  value={addrForm.streetAddress}
                  onChange={(e) => setAddrForm({ ...addrForm, streetAddress: e.target.value })}
                />
                <div className="sm:col-span-2 flex justify-end">
                  <Button type="submit" size="sm" loading={savingAddr}>
                    Lưu &amp; chọn địa chỉ này
                  </Button>
                </div>
              </form>
            )}
          </section>

          {/* Voucher Section */}
          <section className="border border-border bg-canvas p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="inline-flex items-center gap-2 font-serif text-2xl font-semibold">
                <Tag className="h-5 w-5 text-bronze-text" />
                Mã giảm giá
              </h2>
              <Link
                to="/account/vouchers"
                className="text-xs font-medium text-bronze-text hover:underline"
              >
                Quản lý voucher đã lưu →
              </Link>
            </div>

            <div className="mt-4">
              <Select
                label="Chọn voucher đã lưu"
                value={
                  savedVouchers.some((v) => v.code === appliedVoucherCode) ? appliedVoucherCode : ''
                }
                onChange={handleSelectSavedVoucher}
                disabled={previewing || savedVouchers.length === 0}
              >
                <option value="">
                  {savedVouchers.length > 0
                    ? `-- Chọn từ ${savedVouchers.length} voucher đã lưu --`
                    : '-- Bạn chưa lưu voucher nào (vào Tài khoản → Voucher đã lưu) --'}
                </option>
                {savedVouchers.map((v) => (
                  <option key={v.voucherId} value={v.code} disabled={!v.isUsable}>
                    {formatSavedVoucherOption(v)}
                  </option>
                ))}
              </Select>
            </div>

            <form onSubmit={handleApplyVoucher} className="mt-3.5 flex flex-wrap gap-2.5">
              <div className="flex-1 min-w-[200px]">
                <Input
                  aria-label="Hoặc nhập mã voucher"
                  placeholder="Hoặc nhập mã giảm giá khác (VD: LUCID10)"
                  value={voucherInput}
                  onChange={(e) => setVoucherInput(e.target.value.toUpperCase())}
                />
              </div>
              <Button type="submit" variant="secondary" loading={previewing}>
                Áp dụng
              </Button>
              {appliedVoucherCode && (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setVoucherInput('');
                    setAppliedVoucherCode('');
                    loadPreview('');
                  }}
                >
                  Bỏ mã
                </Button>
              )}
            </form>
            {preview?.voucherStatus && (
              <p
                className={`mt-2.5 text-xs font-medium ${
                  preview.voucherStatus.applied ? 'text-emerald-800' : 'text-red-700'
                }`}
              >
                {preview.voucherStatus.applied
                  ? `✓ Đã áp dụng voucher ${preview.voucherStatus.code}.`
                  : `✗ Không áp dụng được mã ${preview.voucherStatus.code}: ${formatVoucherReason(preview.voucherStatus.reason)}.`}
              </p>
            )}
          </section>

          {/* Payment Method: COD Only */}
          <section className="border border-border bg-cream/40 p-6">
            <h2 className="inline-flex items-center gap-2 font-serif text-2xl font-semibold">
              <Banknote className="h-5 w-5 text-bronze-text" />
              Phương thức thanh toán
            </h2>
            <div className="mt-3 flex items-center gap-3 border border-ink bg-canvas p-4">
              <Truck className="h-5 w-5 shrink-0 text-bronze-text" />
              <div className="text-sm">
                <p className="font-medium text-ink">Thanh toán tiền mặt khi nhận hàng (COD)</p>
                <p className="text-xs text-muted-strong">
                  LUCID hiện chỉ hỗ trợ COD. Quý khách thanh toán trực tiếp cho nhân viên giao hàng
                  khi nhận kiện hàng.
                </p>
              </div>
            </div>
          </section>
        </div>

        {/* Right: Server-Computed Pricing Breakdown */}
        <aside className="lg:col-span-5">
          <div className="sticky top-24 border border-ink bg-canvas p-6">
            <h2 className="border-b border-border pb-3 font-serif text-2xl font-semibold text-ink">
              Tóm tắt đơn hàng
            </h2>

            {orderLimitExceeded && (
              <div
                role="alert"
                className="mt-4 space-y-2 border border-red-200 bg-red-50 p-3 text-sm text-red-900"
              >
                <p>{error.message}</p>
                {error.details && (
                  <dl className="space-y-1 tabular-nums">
                    <div className="flex justify-between gap-3">
                      <dt>Tiền hàng trước khuyến mãi</dt>
                      <dd>{orderLimitCurrency.format(error.details.totalAmount)}</dd>
                    </div>
                    <div className="flex justify-between gap-3">
                      <dt>Hạn mức của hạng hiện tại</dt>
                      <dd>{orderLimitCurrency.format(error.details.orderValueLimit)}</dd>
                    </div>
                  </dl>
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <Link to="/cart" className="inline-block font-medium underline">
                    Quay lại giỏ hàng
                  </Link>
                  <Button
                    variant="ghost"
                    size="xs"
                    loading={previewing}
                    onClick={() => loadPreview(appliedVoucherCode)}
                  >
                    Kiểm tra lại
                  </Button>
                </div>
              </div>
            )}

            {/* Warnings (e.g. GIFT_OUT_OF_STOCK) */}
            {preview?.warnings?.length > 0 && (
              <div className="mt-4 space-y-2">
                {preview.warnings.map((w, idx) => (
                  <div
                    key={idx}
                    className="flex items-start gap-2 border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900"
                  >
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{w.message}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Line Items */}
            <div className="mt-4 divide-y divide-border">
              {(preview?.items || []).map((it) => (
                <div key={it.variantId} className="flex justify-between gap-3 py-3 text-sm">
                  <div>
                    <p className="font-medium text-ink">{it.productName}</p>
                    <p className="text-xs text-muted-strong">
                      {it.colorName} / {it.sizeCode} × {it.quantity}
                    </p>
                    {Number(it.directDiscountAmount) > 0 && (
                      <p className="text-[11px] text-bronze-text">
                        {it.appliedPromotionType === 'FLASH_SALE'
                          ? 'Giảm Flash Sale'
                          : 'Giảm trực tiếp'}
                        : −{formatVnd(it.directDiscountAmount)}
                      </p>
                    )}
                    {Number(it.voucherDiscountAmount) > 0 && (
                      <p className="text-[11px] text-emerald-800">
                        Phân bổ voucher: −{formatVnd(it.voucherDiscountAmount)}
                      </p>
                    )}
                  </div>
                  <p className="font-medium text-ink tabular-nums">
                    {formatVnd(it.lineTotal)}
                    {it.priceBasis === 'SIMULATED_VND' && (
                      <span className="block text-right text-xs font-normal text-muted-strong">
                        Giá mô phỏng
                      </span>
                    )}
                  </p>
                </div>
              ))}

              {/* Auto-attached Gifts */}
              {(preview?.gifts || []).map((g, idx) => (
                <div
                  key={`gift-${g.variantId}-${idx}`}
                  className="flex justify-between gap-3 bg-cream/60 px-2 py-3 text-sm"
                >
                  <div className="flex items-start gap-2">
                    <Gift className="mt-0.5 h-4 w-4 shrink-0 text-bronze-text" />
                    <div>
                      <p className="font-medium text-ink">{g.productName}</p>
                      <p className="text-xs text-bronze-text">
                        Quà tặng kèm ({g.colorName} / {g.sizeCode}) × {g.quantity}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-emerald-800 uppercase">0 ₫</span>
                </div>
              ))}
            </div>

            {/* Totals following exact SRS order */}
            {preview && (
              <div className="mt-4 space-y-2 border-t border-border pt-4 text-sm tabular-nums">
                <div className="flex justify-between text-muted-strong">
                  <span>Tạm tính</span>
                  <span>{formatVnd(preview.subtotal)}</span>
                </div>
                {Number(preview.directDiscountAmount) > 0 && (
                  <div className="flex justify-between text-bronze-text">
                    <span>Giảm giá Flash Sale / Trực tiếp</span>
                    <span>−{formatVnd(preview.directDiscountAmount)}</span>
                  </div>
                )}
                {Number(preview.voucherDiscountAmount) > 0 && (
                  <div className="flex justify-between text-emerald-800">
                    <span>Mã Voucher (cộng dồn)</span>
                    <span>−{formatVnd(preview.voucherDiscountAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between text-muted-strong">
                  <span>Phí vận chuyển</span>
                  <span>+{formatVnd(preview.shippingFee)}</span>
                </div>
                {Number(preview.shippingDiscount) > 0 && (
                  <div className="flex justify-between text-emerald-800">
                    <span>Miễn phí vận chuyển</span>
                    <span>−{formatVnd(preview.shippingDiscount)}</span>
                  </div>
                )}
                <div className="flex justify-between border-t border-ink pt-3 text-base font-semibold text-ink">
                  <span>Tổng thanh toán COD</span>
                  <span className="text-xl">{formatVnd(preview.totalAmount)}</span>
                </div>
              </div>
            )}

            {pendingCapacity && (
              <p className="mt-5 flex justify-between gap-3 text-sm" aria-live="polite">
                <span>Đơn chờ xác nhận</span>
                <strong className="tabular-nums">
                  {pendingCapacity.pendingOrderCount}/{pendingCapacity.pendingOrderLimit}
                </strong>
              </p>
            )}
            {pendingFull && (
              <div
                className="mt-3 space-y-2 border border-red-200 bg-red-50 p-3 text-sm text-red-900"
                role="alert"
              >
                <p>
                  Bạn đang có 5 đơn hàng chờ xác nhận. Vui lòng chờ nhân viên xác nhận đơn hàng hiện
                  tại trước khi đặt thêm.
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <Link to="/account/orders" className="font-medium underline">
                    Xem đơn hàng
                  </Link>
                  <Button
                    variant="ghost"
                    size="xs"
                    loading={checkingPending}
                    onClick={refreshPendingCapacity}
                  >
                    Kiểm tra lại
                  </Button>
                </div>
              </div>
            )}
            <Button
              size="lg"
              className="mt-6 w-full"
              loading={submitting}
              disabled={
                !selectedAddressId ||
                !preview ||
                previewing ||
                pendingFull ||
                preview.voucherStatus?.applied === false
              }
              onClick={handlePlaceOrder}
            >
              Xác nhận đặt hàng COD
            </Button>
            <p className="mt-2.5 text-center text-[11px] text-muted-strong">
              Thanh toán tiền mặt trực tiếp khi nhận hàng.
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}

export function OrderSuccessPage() {
  const { orderId } = useParams();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    api
      .get(`/orders/${orderId}`)
      .then(setOrder)
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [orderId]);

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <LoadingSkeleton rows={4} />
      </div>
    );
  }
  if (error || !order) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <ErrorState message={error || 'Không tìm thấy đơn hàng.'} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-14 sm:px-6">
      <div className="border border-ink bg-canvas p-8 text-center">
        <CheckCircle2 className="mx-auto h-12 w-12 stroke-[1.3] text-emerald-700" />
        <p className="mt-4 text-xs font-medium tracking-[0.2em] text-bronze-text uppercase">
          Đặt hàng thành công
        </p>
        <h1 className="mt-2 font-serif text-4xl font-semibold text-ink">
          Cảm ơn quý khách đã lựa chọn LUCID
        </h1>
        <p className="mt-3 text-sm text-muted-strong">
          Mã đơn hàng: <strong className="font-mono text-ink">{order.order_code}</strong> • Đặt lúc{' '}
          {formatDateTime(order.created_at)}
        </p>

        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <StatusBadge status={order.status} />
          <StatusBadge status={order.payment_status} kind="payment" />
        </div>

        <div className="mt-8 border-t border-border pt-6 text-left text-sm">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <p className="text-xs font-medium tracking-wider text-muted uppercase">Người nhận</p>
              <p className="mt-1 font-medium text-ink">{order.recipient_name}</p>
              <p className="text-muted-strong">{order.recipient_phone}</p>
              <p className="mt-1 text-muted-strong">{order.shipping_address_snapshot}</p>
            </div>
            <div className="sm:text-right">
              <p className="text-xs font-medium tracking-wider text-muted uppercase">
                Số tiền thanh toán COD
              </p>
              <p className="mt-1 font-serif text-3xl font-semibold text-ink tabular-nums">
                {formatVnd(order.total_amount)}
              </p>
            </div>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <ButtonLink to={`/account/orders/${order.order_id}`}>Xem chi tiết đơn hàng</ButtonLink>
          <ButtonLink to="/products" variant="secondary">
            Tiếp tục mua sắm
          </ButtonLink>
        </div>
      </div>
    </div>
  );
}
