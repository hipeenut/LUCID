import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Trash2, ArrowRight, AlertTriangle } from 'lucide-react';
import { api } from '../../services/apiClient.js';
import { useCart } from '../../contexts/CartContext.jsx';
import { useToast } from '../../contexts/ToastContext.jsx';
import {
  Button,
  ButtonLink,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  LoadingSkeleton,
} from '../../components/ui/UIKit.jsx';
import { formatVnd } from '../../utils/format.js';
import {
  handleOptimizedImageError,
  isStudioCutoutUrl,
  optimizeImageUrl,
} from '../../utils/imageUrl.js';

export function WishlistPage() {
  const { refreshWishlist } = useCart();
  const toast = useToast();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/wishlists');
      setItems(res?.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleRemove = async (productId) => {
    try {
      await api.delete(`/wishlists/${productId}`);
      setItems((prev) => prev.filter((i) => i.productId !== productId));
      await refreshWishlist();
      toast.success('Đã xóa khỏi danh sách yêu thích.');
    } catch (err) {
      toast.error(err.message);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="border-b border-border pb-5">
        <p className="text-[11px] font-medium tracking-[0.22em] text-bronze-text uppercase">
          Lưu trữ cá nhân
        </p>
        <h1 className="mt-1 font-serif text-4xl font-semibold text-ink">Danh sách yêu thích</h1>
      </div>

      <div className="mt-8">
        {loading ? (
          <LoadingSkeleton rows={4} />
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : items.length === 0 ? (
          <EmptyState
            title="Chưa có sản phẩm yêu thích"
            description="Lưu lại những thiết kế bạn quan tâm để dễ dàng chọn kích cỡ và đặt mua sau."
            action={<ButtonLink to="/products">Khám phá bộ sưu tập</ButtonLink>}
          />
        ) : (
          <div className="lux-stagger grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {items.map((item) => (
              <div
                key={item.productId}
                className="lux-card-lift group flex flex-col border border-border bg-canvas"
              >
                <Link
                  to={`/products/${item.slug}`}
                  className="aspect-[3/4] overflow-hidden bg-cream"
                >
                  {item.primaryImageUrl && (
                    <img
                      src={optimizeImageUrl(item.primaryImageUrl, { width: 480, quality: 75 })}
                      onError={handleOptimizedImageError(item.primaryImageUrl)}
                      alt={item.name}
                      loading="lazy"
                      decoding="async"
                      className={`lux-img-zoom h-full w-full group-hover:scale-[1.04] ${isStudioCutoutUrl(item.primaryImageUrl) ? 'object-contain p-3' : 'object-cover'}`}
                    />
                  )}
                </Link>
                <div className="flex flex-1 flex-col justify-between p-4">
                  <div>
                    <p className="text-[11px] tracking-widest text-bronze-text uppercase">
                      {item.brandName}
                    </p>
                    <Link
                      to={`/products/${item.slug}`}
                      className="mt-1 block font-serif text-lg font-medium text-ink"
                    >
                      {item.name}
                    </Link>
                    <p className="mt-1 text-sm font-medium tabular-nums">
                      {item.isActive === false
                        ? 'Sản phẩm đã ngừng kinh doanh.'
                        : formatVnd(item.minPrice)}
                    </p>
                    {item.priceBasis === 'SIMULATED_VND' && (
                      <p className="text-xs text-muted-strong">Giá mô phỏng</p>
                    )}
                  </div>
                  <div className="mt-4 flex gap-2">
                    <ButtonLink to={`/products/${item.slug}`} size="sm" className="flex-1">
                      Chọn size
                    </ButtonLink>
                    <Button
                      variant="secondary"
                      size="sm"
                      aria-label="Xóa khỏi yêu thích"
                      onClick={() => handleRemove(item.productId)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function CartPage() {
  const [params] = useSearchParams();
  const voucher = params.get('voucher');
  const {
    cart,
    cartCount,
    cartValue,
    orderValueLimit,
    loadingCart,
    cartError,
    refreshCart,
    applyCartData,
  } = useCart();
  const toast = useToast();
  const [busyIds, setBusyIds] = useState(() => new Set());
  const [clearOpen, setClearOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [unselected, setUnselected] = useState(() => new Set());
  const [estimate, setEstimate] = useState(null);
  const [previewError, setPreviewError] = useState(null);

  const setItemBusy = (id, busy) => {
    setBusyIds((prev) => {
      const next = new Set(prev);
      if (busy) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  useEffect(() => {
    refreshCart();
  }, [refreshCart]);

  const items = cart?.items || [];
  const selected = items.filter((item) => !unselected.has(item.cartItemId));
  const selectedIds = selected.map((item) => item.cartItemId);
  const selectedKey = selectedIds.join(',');
  const selectedQty = selected.reduce((sum, item) => sum + item.quantity, 0);
  const selectedSubtotal =
    selected.reduce(
      (sum, item) => sum + Math.round(Number(item.sellingPrice) * 100) * item.quantity,
      0
    ) / 100;
  const hasStockIssue = selected.some((it) => !it.isActive || it.quantity > it.availableQuantity);
  const overLimit = orderValueLimit != null && selectedSubtotal > orderValueLimit;
  const canCheckout =
    selected.length > 0 &&
    !hasStockIssue &&
    !overLimit &&
    !cartError &&
    busyIds.size === 0 &&
    !clearing;
  const pricingKey = JSON.stringify(
    selected.map((item) => [item.cartItemId, item.quantity, item.sellingPrice])
  );
  useEffect(() => {
    if (!selectedKey || hasStockIssue || overLimit) {
      setPreviewError(null);
      return undefined;
    }
    const controller = new AbortController();
    let active = true;
    const timer = window.setTimeout(() => {
      api
        .post(
          '/checkout/preview',
          { selectedCartItemIds: selectedKey.split(',') },
          { signal: controller.signal }
        )
        .then((data) => {
          if (active) {
            setEstimate({ key: pricingKey, data });
            setPreviewError(null);
          }
        })
        .catch((err) => {
          if (active && !controller.signal.aborted) {
            setEstimate(null);
            setPreviewError(err?.message || 'Không thể tạm tính ưu đãi lúc này.');
          }
        });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [selectedKey, pricingKey, hasStockIssue, overLimit]);
  const currentEstimate = estimate?.key === pricingKey ? estimate.data : null;

  const updateQty = async (cartItemId, newQty) => {
    if (newQty < 1) return;
    setItemBusy(cartItemId, true);
    try {
      const updated = await api.patch('/cart/items/' + cartItemId, { quantity: newQty });
      if (updated?.items) applyCartData(updated);
      else await refreshCart();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setItemBusy(cartItemId, false);
    }
  };

  const removeSelected = async () => {
    setClearing(true);
    try {
      const updated = await api.post('/cart/items/remove-selected', {
        selectedCartItemIds: selectedIds,
      });
      applyCartData(updated);
      setClearOpen(false);
      toast.success('Đã xóa sản phẩm được chọn.');
    } catch (err) {
      toast.error(err.message);
      await refreshCart();
    } finally {
      setClearing(false);
    }
  };

  const removeItem = async (cartItemId) => {
    setItemBusy(cartItemId, true);
    try {
      await api.delete(`/cart/items/${cartItemId}`);
      await refreshCart();
      toast.success('Đã xóa sản phẩm khỏi giỏ hàng.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setItemBusy(cartItemId, false);
    }
  };

  const clearCart = async () => {
    setClearing(true);
    try {
      await api.delete('/cart');
      await refreshCart();
      setClearOpen(false);
      toast.success('Đã xóa toàn bộ sản phẩm khỏi giỏ hàng.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div>
          <p className="text-[11px] font-medium tracking-[0.22em] text-bronze-text uppercase">
            Shopping Bag
          </p>
          <h1 className="mt-1 font-serif text-4xl font-semibold text-ink">Giỏ hàng của bạn</h1>
          <p className="mt-2 text-sm text-muted-strong tabular-nums">
            {cartCount} sản phẩm ({items.length} SKU) • {formatVnd(cartValue)}
          </p>
        </div>
        {items.length > 0 && (
          <Button
            variant="secondary"
            disabled={busyIds.size > 0 || clearing}
            onClick={() => setClearOpen('all')}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Xóa toàn bộ giỏ
          </Button>
        )}
      </div>
      <div className="mt-8">
        {loadingCart && items.length === 0 ? (
          <LoadingSkeleton rows={4} />
        ) : cartError && items.length === 0 ? (
          <ErrorState message={cartError} onRetry={refreshCart} />
        ) : items.length === 0 ? (
          <EmptyState
            title="Giỏ hàng đang trống"
            description="Thêm sản phẩm vào giỏ hàng để kiểm tra ưu đãi trực tiếp, voucher và phí giao hàng."
            action={<ButtonLink to="/products">Tiếp tục mua sắm</ButtonLink>}
          />
        ) : (
          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            <div className="divide-y divide-border border-y border-border lg:col-span-8">
              <div className="flex flex-wrap items-center gap-3 py-3">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={selected.length === items.length}
                    onChange={(event) =>
                      setUnselected(
                        event.target.checked
                          ? new Set()
                          : new Set(items.map((item) => item.cartItemId))
                      )
                    }
                  />
                  Chọn tất cả
                </label>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => setUnselected(new Set(items.map((item) => item.cartItemId)))}
                >
                  Bỏ chọn tất cả
                </Button>
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={!selected.length || clearing || busyIds.size > 0}
                  onClick={() => setClearOpen('selected')}
                >
                  Xóa các sản phẩm được chọn
                </Button>
              </div>
              {items.map((it) => {
                const overStock = it.quantity > it.availableQuantity || !it.isActive;
                const increaseDisabled =
                  busyIds.has(it.cartItemId) || it.quantity >= it.availableQuantity || !it.isActive;
                return (
                  <div key={it.cartItemId} className="flex gap-4 py-5 sm:gap-6">
                    <input
                      type="checkbox"
                      className="h-5 w-5 shrink-0"
                      aria-label={'Chọn ' + it.productName + ' ' + it.sku}
                      checked={!unselected.has(it.cartItemId)}
                      onChange={(event) =>
                        setUnselected((previous) => {
                          const next = new Set(previous);
                          if (event.target.checked) next.delete(it.cartItemId);
                          else next.add(it.cartItemId);
                          return next;
                        })
                      }
                    />
                    <Link
                      to={`/products/${it.slug}`}
                      className="h-28 w-22 shrink-0 overflow-hidden border border-border bg-cream"
                    >
                      {it.imageUrl && (
                        <img
                          src={optimizeImageUrl(it.imageUrl, { width: 240, quality: 72 })}
                          onError={handleOptimizedImageError(it.imageUrl)}
                          alt={it.productName}
                          loading="lazy"
                          decoding="async"
                          className={`h-full w-full ${isStudioCutoutUrl(it.imageUrl) ? 'object-contain p-1.5' : 'object-cover'}`}
                        />
                      )}
                    </Link>

                    <div className="flex min-w-0 flex-1 flex-col justify-between">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <Link
                            to={`/products/${it.slug}`}
                            className="font-serif text-xl font-medium text-ink hover:text-bronze-text"
                          >
                            {it.productName}
                          </Link>
                          <p className="mt-0.5 text-xs text-muted-strong">
                            Màu: {it.colorName} • Size: {it.sizeCode} • SKU:{' '}
                            <span className="font-mono">{it.sku}</span>
                          </p>
                        </div>
                        <p className="text-sm font-semibold text-ink tabular-nums">
                          {formatVnd(Number(it.sellingPrice) * it.quantity)}
                          {it.priceBasis === 'SIMULATED_VND' && (
                            <span className="block text-right text-xs font-normal text-muted-strong">
                              Giá mô phỏng
                            </span>
                          )}
                        </p>
                      </div>

                      {overStock && (
                        <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-red-700">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          {!it.isActive
                            ? 'Sản phẩm đã ngừng kinh doanh.'
                            : `Chỉ còn ${it.availableQuantity} sản phẩm khả dụng. Vui lòng giảm số lượng.`}
                        </p>
                      )}

                      <div className="mt-4 flex items-center justify-between">
                        <div className="flex items-center border border-border">
                          <button
                            type="button"
                            disabled={busyIds.has(it.cartItemId) || it.quantity <= 1}
                            onClick={() => {
                              const nextQty =
                                it.quantity > it.availableQuantity && it.availableQuantity > 0
                                  ? Math.min(it.quantity - 1, it.availableQuantity)
                                  : it.quantity - 1;
                              updateQty(it.cartItemId, nextQty);
                            }}
                            aria-label="Giảm số lượng"
                            className="flex h-9 w-9 items-center justify-center hover:bg-cream disabled:opacity-40"
                          >
                            −
                          </button>
                          <span className="flex h-9 w-10 items-center justify-center text-xs font-medium tabular-nums">
                            {it.quantity}
                          </span>
                          <button
                            type="button"
                            disabled={increaseDisabled}
                            onClick={() => updateQty(it.cartItemId, it.quantity + 1)}
                            aria-label="Tăng số lượng"
                            className="flex h-9 w-9 items-center justify-center hover:bg-cream disabled:opacity-40"
                          >
                            +
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={busyIds.has(it.cartItemId)}
                          onClick={() => removeItem(it.cartItemId)}
                          className="inline-flex items-center gap-1 text-xs text-muted-strong hover:text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Xóa
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            <aside className="lg:col-span-4">
              <div className="sticky top-24 border border-border bg-cream/40 p-6">
                <h2 className="font-serif text-2xl font-semibold text-ink">Tạm tính giỏ hàng</h2>
                <div className="mt-4 space-y-2.5 border-b border-border pb-4 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-strong">Tiền hàng được chọn (chưa KM)</span>
                    <span className="font-medium tabular-nums">{formatVnd(selectedSubtotal)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-strong">Số lượng đã chọn</span>
                    <span>{selectedQty}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-strong">Hạn mức mỗi đơn</span>
                    <span>{orderValueLimit == null ? '—' : formatVnd(orderValueLimit)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-strong">Phí vận chuyển chuẩn</span>
                    <span className="tabular-nums">30.000 ₫</span>
                  </div>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-muted-strong">
                  Ưu đãi trực tiếp, quà tặng kèm và mã giảm giá sẽ được tự động áp dụng ở bước thanh
                  toán.
                </p>

                {currentEstimate && (
                  <p className="mt-2 text-sm">
                    Tạm tính sau ưu đãi và vận chuyển:{' '}
                    <strong>{formatVnd(currentEstimate.totalAmount)}</strong>
                  </p>
                )}
                {previewError && !currentEstimate && (
                  <p role="alert" className="mt-2 text-xs text-amber-800">
                    {previewError}
                  </p>
                )}
                {selected.length === 0 && (
                  <p role="status" className="mt-3 text-xs font-medium text-muted-strong">
                    Vui lòng chọn ít nhất 1 sản phẩm để tiếp tục thanh toán.
                  </p>
                )}
                {hasStockIssue && (
                  <p role="alert" className="mt-3 text-xs font-medium text-red-700">
                    Có sản phẩm được chọn vượt tồn khả dụng hoặc đã ngừng bán. Vui lòng điều chỉnh
                    hoặc bỏ chọn trước khi thanh toán.
                  </p>
                )}
                {overLimit && (
                  <p role="alert" className="mt-3 text-sm text-red-700">
                    Tiền hàng được chọn vượt hạn mức mỗi đơn. Vui lòng bỏ chọn bớt sản phẩm.
                  </p>
                )}
                {!canCheckout ? (
                  <Button size="lg" className="mt-6 w-full" disabled>
                    Tiến hành thanh toán COD
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                ) : (
                  <ButtonLink
                    to={
                      '/checkout?items=' +
                      encodeURIComponent(selectedKey) +
                      (voucher ? '&voucher=' + encodeURIComponent(voucher) : '')
                    }
                    size="lg"
                    className="mt-6 w-full"
                  >
                    Tiến hành thanh toán COD
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </ButtonLink>
                )}
              </div>
            </aside>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={Boolean(clearOpen)}
        onClose={() => !clearing && setClearOpen(false)}
        onConfirm={clearOpen === 'selected' ? removeSelected : clearCart}
        title={clearOpen === 'selected' ? 'Xóa sản phẩm đã chọn?' : 'Xóa toàn bộ giỏ hàng?'}
        description={
          clearOpen === 'selected'
            ? 'Chỉ xóa các dòng được chọn.'
            : 'Tất cả sản phẩm trong giỏ sẽ bị xóa.'
        }
        confirmLabel={clearOpen === 'selected' ? 'Xóa đã chọn' : 'Xóa toàn bộ'}
        danger
        loading={clearing}
      />
    </div>
  );
}
