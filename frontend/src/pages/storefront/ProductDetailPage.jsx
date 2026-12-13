import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Heart, ShoppingBag, Star, Zap, Check, ChevronRight } from 'lucide-react';
import { api } from '../../services/apiClient.js';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { useCart } from '../../contexts/CartContext.jsx';
import { useToast } from '../../contexts/ToastContext.jsx';
import { CartLimitNotice } from '../../components/shopping/CartLimitNotice.jsx';
import { Button, ErrorState, LoadingSkeleton } from '../../components/ui/UIKit.jsx';
import { formatDate, formatVnd, GENDER_LABELS } from '../../utils/format.js';
import { handleOptimizedImageError, isStudioCutoutUrl, optimizeImageUrl } from '../../utils/imageUrl.js';

export function ProductDetailPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const { isAuthenticated, isCustomer } = useAuth();
  const {
    cart,
    cartCount,
    remainingCapacity,
    cartValue,
    orderValueLimit,
    remainingValue,
    addToCart,
    atSkuLimit,
    overSkuLimit,
    atValueLimit,
    overValueLimit,
    wishlistIds,
    toggleWishlist,
  } = useCart();
  const toast = useToast();

  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [selectedColorId, setSelectedColorId] = useState(null);
  const [selectedSizeId, setSelectedSizeId] = useState(null);
  const [activeImage, setActiveImage] = useState(null);
  const [qty, setQty] = useState(1);
  const [adding, setAdding] = useState(false);

  const loadProduct = useCallback(async () => {
    setLoading(true);
    setError(null);
    setQty(1);
    try {
      const data = await api.get(`/products/${slug}`);
      setProduct(data);
      const firstAvail = (data.variants || []).find((v) => (v.availableQuantity ?? v.quantityAvailable ?? 0) > 0) || data.variants?.[0];
      if (firstAvail) {
        setSelectedColorId(firstAvail.colorId);
        setSelectedSizeId(firstAvail.sizeId);
      }
      setActiveImage(data.images?.[0]?.imageUrl || null);
    } catch (err) {
      setError(err.message || 'Không tìm thấy sản phẩm.');
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    loadProduct();
  }, [loadProduct]);

  const colors = useMemo(() => {
    if (!product?.variants) return [];
    const map = new Map();
    for (const v of product.variants) {
      if (!map.has(v.colorId)) {
        map.set(v.colorId, { colorId: v.colorId, colorName: v.colorName, hexCode: v.colorHex || v.hexCode });
      }
    }
    return [...map.values()];
  }, [product]);

  const sizesForColor = useMemo(() => {
    if (!product?.variants) return [];
    return product.variants.filter((v) => v.colorId === selectedColorId);
  }, [product, selectedColorId]);

  const selectedVariant = useMemo(() => {
    if (!product?.variants) return null;
    return (
      product.variants.find((v) => v.colorId === selectedColorId && v.sizeId === selectedSizeId) ||
      sizesForColor[0] ||
      null
    );
  }, [product, selectedColorId, selectedSizeId, sizesForColor]);

  const activePromo = useMemo(() => {
    if (!selectedVariant || !product?.activePromotions) return null;
    const found = product.activePromotions.find((p) => String(p.variantId) === String(selectedVariant.variantId)) || null;
    if (found && found.type === 'FLASH_SALE' && found.quotaRemaining != null && Number(found.quotaRemaining) <= 0) {
      return null;
    }
    return found;
  }, [product, selectedVariant]);

  const displayPrices = useMemo(() => {
    if (!selectedVariant) return { original: 0, final: 0, hasDiscount: false };
    const original = Number(selectedVariant.sellingPrice);
    if (!activePromo) return { original, final: original, hasDiscount: false };
    let discount = 0;
    if (activePromo.discountType === 'PERCENT') {
      discount = Math.round((original * Number(activePromo.discountValue)) / 100);
    } else if (activePromo.discountType === 'FIXED_AMOUNT') {
      discount = Math.round(Number(activePromo.discountValue));
    }
    if (activePromo.maxDiscount != null) {
      discount = Math.min(discount, Math.round(Number(activePromo.maxDiscount)));
    }
    discount = Math.max(0, Math.min(discount, original));
    return { original, final: original - discount, hasDiscount: discount > 0 };
  }, [selectedVariant, activePromo]);

  const handleSelectColor = (colorId) => {
    setSelectedColorId(colorId);
    const matches = (product?.variants || []).filter((v) => v.colorId === colorId);
    const sameSize = matches.find((v) => v.sizeId === selectedSizeId);
    if (!sameSize && matches[0]) {
      setSelectedSizeId(matches[0].sizeId);
    }
    setQty(1);
  };

  const handleAddToCart = async () => {
    if (!isAuthenticated) {
      toast.info('Vui lòng đăng nhập để thêm sản phẩm vào giỏ hàng.');
      navigate('/login', { state: { from: `/products/${slug}` } });
      return;
    }
    if (!isCustomer) {
      toast.error('Tài khoản nhân sự không thực hiện mua hàng. Vui lòng dùng tài khoản Khách hàng.');
      return;
    }
    const avail = selectedVariant ? (selectedVariant.availableQuantity ?? selectedVariant.quantityAvailable ?? 0) : 0;
    if (!selectedVariant || avail <= 0) {
      toast.error('Phiên bản này hiện đã hết hàng.');
      return;
    }
    if (atSkuLimit || (remainingCapacity != null && effectiveQty > remainingCapacity)) {
      toast.error(
        `Ngừng thêm sản phẩm: Giỏ hàng chỉ còn thêm được tối đa ${remainingCapacity ?? 0} sản phẩm theo giới hạn số lượng của hạng thành viên hiện tại.`
      );
      return;
    }
    const unitPrice = Number(selectedVariant.sellingPrice || 0);
    if (
      atValueLimit ||
      (orderValueLimit != null && cartValue + unitPrice * effectiveQty > orderValueLimit)
    ) {
      toast.error(
        `Ngừng thêm sản phẩm: Giá trị giỏ hàng sẽ vượt hạn mức tối đa ${formatVnd(orderValueLimit)} của hạng thành viên hiện tại (hạn mức còn lại: ${formatVnd(remainingValue ?? 0)}).`
      );
      return;
    }
    setAdding(true);
    try {
      const updated = await addToCart(selectedVariant.variantId, effectiveQty);
      setQty(1);
      toast.success(`Đã thêm ${effectiveQty} × ${product.name} (${selectedVariant.sizeCode}) vào giỏ hàng.`);
      if (updated?.atSkuLimit) {
        toast.info(
          `Ngừng thêm sản phẩm: Giỏ hàng vừa đạt giới hạn số lượng tối đa (${updated.skuLimit} sản phẩm).`
        );
      } else if (updated?.atValueLimit) {
        toast.info(
          `Ngừng thêm sản phẩm: Giỏ hàng vừa đạt giới hạn giá trị tối đa (${formatVnd(updated.orderValueLimit)}).`
        );
      }
    } catch (err) {
      toast.error(err.message);
    } finally {
      setAdding(false);
    }
  };

  const handleWishlist = async () => {
    if (!isAuthenticated || !isCustomer) {
      toast.info('Vui lòng đăng nhập bằng tài khoản khách hàng để lưu yêu thích.');
      return;
    }
    try {
      const added = await toggleWishlist(product.productId);
      toast.success(added ? 'Đã thêm vào danh sách yêu thích.' : 'Đã bỏ khỏi yêu thích.');
    } catch (err) {
      toast.error(err.message);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <LoadingSkeleton rows={6} />
      </div>
    );
  }
  if (error || !product) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-16">
        <ErrorState message={error || 'Không tìm thấy sản phẩm.'} onRetry={loadProduct} />
      </div>
    );
  }

  const isWishlisted = wishlistIds.has(String(product.productId));
  const selectedAvailable = selectedVariant
    ? (selectedVariant.availableQuantity ?? selectedVariant.quantityAvailable ?? 0)
    : 0;
  const selectedUnitPrice = selectedVariant ? Number(selectedVariant.sellingPrice || 0) : 0;
  const maxQtyByValue =
    isAuthenticated && isCustomer && orderValueLimit != null && selectedUnitPrice > 0
      ? Math.floor((remainingValue ?? 0) / selectedUnitPrice)
      : null;
  const blockedByQty = isAuthenticated && isCustomer && (atSkuLimit || (remainingCapacity != null && remainingCapacity <= 0));
  const blockedByValue =
    isAuthenticated && isCustomer && (atValueLimit || (maxQtyByValue != null && maxQtyByValue <= 0));
  const addBlockedByLimit = blockedByQty || blockedByValue;
  const caps = [selectedAvailable];
  if (isAuthenticated && isCustomer && remainingCapacity != null) caps.push(remainingCapacity);
  if (maxQtyByValue != null) caps.push(maxQtyByValue);
  const maxQty = Math.max(1, Math.min(...caps));
  const effectiveQty = Math.min(qty, maxQty);
  const cappedByValueOnSelector =
    !addBlockedByLimit &&
    maxQtyByValue != null &&
    effectiveQty >= maxQty &&
    maxQty < selectedAvailable &&
    (remainingCapacity == null || maxQtyByValue <= remainingCapacity);
  const cappedByQtyOnSelector =
    !addBlockedByLimit &&
    !cappedByValueOnSelector &&
    remainingCapacity != null &&
    effectiveQty >= maxQty &&
    maxQty < selectedAvailable;

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Breadcrumb */}
      <nav aria-label="Breadcrumb" className="mb-6 flex flex-wrap items-center gap-1.5 text-xs text-muted-strong">
        <Link to="/" className="hover:text-ink">
          Trang chủ
        </Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <Link to={`/products?category=${product.category.slug}`} className="hover:text-ink">
          {product.category.name}
        </Link>
        <ChevronRight className="h-3.5 w-3.5" />
        <span className="text-ink">{product.name}</span>
      </nav>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
        {/* Gallery */}
        <div className="space-y-4 lg:col-span-7">
          <div className="aspect-[3/4] w-full overflow-hidden border border-border bg-cream">
            {activeImage ? (
              <img
                src={optimizeImageUrl(activeImage, { width: 1080, quality: 82 })}
                onError={handleOptimizedImageError(activeImage)}
                alt={product.name}
                fetchPriority="high"
                decoding="async"
                className={`h-full w-full object-center ${isStudioCutoutUrl(activeImage) ? 'object-contain p-6' : 'object-cover'}`}
              />
            ) : (
              <div className="flex h-full items-center justify-center font-serif text-3xl tracking-[0.3em] text-muted">
                LUCID
              </div>
            )}
          </div>

          {product.images?.length > 1 && (
            <div className="grid grid-cols-5 gap-3">
              {product.images.map((img) => (
                <button
                  key={img.imageId}
                  type="button"
                  onClick={() => setActiveImage(img.imageUrl)}
                  className={`aspect-[3/4] overflow-hidden border bg-cream ${
                    activeImage === img.imageUrl ? 'border-ink' : 'border-border opacity-75 hover:opacity-100'
                  }`}
                >
                  <img
                    src={optimizeImageUrl(img.imageUrl, { width: 220, quality: 70 })}
                    onError={handleOptimizedImageError(img.imageUrl)}
                    alt={img.altText || product.name}
                    loading="lazy"
                    decoding="async"
                    className={`h-full w-full ${isStudioCutoutUrl(img.imageUrl) ? 'object-contain p-1.5' : 'object-cover'}`}
                  />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Info & Variant Selector */}
        <div className="space-y-6 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between">
              <Link
                to={`/products?brand=${product.brand.slug}`}
                className="text-xs font-medium tracking-[0.2em] text-bronze-text uppercase hover:underline"
              >
                {product.brand.name}
              </Link>
              <span className="text-xs text-muted-strong">{GENDER_LABELS[product.gender] || product.gender}</span>
            </div>
            <h1 className="mt-2 font-serif text-3xl font-semibold text-ink sm:text-4xl">{product.name}</h1>

            <div className="mt-2.5 flex items-center gap-3 text-xs text-muted-strong">
              <span className="inline-flex items-center gap-1 font-medium text-ink">
                <Star className="h-3.5 w-3.5 fill-bronze text-bronze" />
                {product.ratingSummary?.average ?? product.reviewSummary?.averageRating ?? 0} / 5
              </span>
              <span>
                ({product.ratingSummary?.count ?? product.reviewSummary?.totalReviews ?? 0} đánh giá đã xác thực)
              </span>
            </div>
          </div>

          {/* Price & Active Promo */}
          <div className="border-y border-border py-4">
            <div className="flex items-baseline gap-3 tabular-nums">
              <span className="text-2xl font-semibold text-ink">{formatVnd(displayPrices.final)}</span>
              {product.priceBasis === 'SIMULATED_VND' && (
                <span className="text-xs text-muted-strong">Giá mô phỏng</span>
              )}
              {displayPrices.hasDiscount && (
                <span className="text-base text-muted line-through">{formatVnd(displayPrices.original)}</span>
              )}
            </div>
            {activePromo && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 border border-bronze bg-cream px-3 py-1 text-xs font-medium text-bronze-text">
                  <Zap className="h-3.5 w-3.5" />
                  {activePromo.name}
                  {activePromo.discountType === 'PERCENT' && (
                    <span className="font-semibold text-red-700">(-{Number(activePromo.discountValue)}%)</span>
                  )}
                  {activePromo.type === 'FLASH_SALE' && activePromo.quotaRemaining != null && (
                    <span className="ml-1 text-ink">(Còn {activePromo.quotaRemaining} suất)</span>
                  )}
                </div>
                {activePromo.type === 'FLASH_SALE' && (
                  <span className="text-[11px] font-medium text-emerald-800">
                    Có thể áp dụng thêm mã Voucher khi thanh toán
                  </span>
                )}
              </div>
            )}
          </div>

          {/* Color Selector */}
          <div>
            <p className="text-xs font-medium tracking-wider text-ink uppercase">
              Màu sắc:{' '}
              <span className="font-normal text-muted-strong">
                {colors.find((c) => c.colorId === selectedColorId)?.colorName || '—'}
              </span>
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2.5">
              {colors.map((c) => {
                const active = c.colorId === selectedColorId;
                return (
                  <button
                    key={c.colorId}
                    type="button"
                    onClick={() => handleSelectColor(c.colorId)}
                    className={`inline-flex min-h-[38px] items-center gap-2 border px-3 text-xs transition-colors ${
                      active ? 'border-ink bg-ink text-canvas' : 'border-border bg-canvas text-ink hover:border-ink'
                    }`}
                  >
                    {c.hexCode && (
                      <span
                        className="h-3.5 w-3.5 rounded-full border border-black/20"
                        style={{ backgroundColor: c.hexCode }}
                      />
                    )}
                    {c.colorName}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Size Selector */}
          <div>
            <p className="text-xs font-medium tracking-wider text-ink uppercase">Kích cỡ</p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {sizesForColor.map((v) => {
                const active = v.sizeId === selectedSizeId;
                const outOfStock = (v.availableQuantity ?? v.quantityAvailable ?? 0) <= 0;
                return (
                  <button
                    key={v.variantId}
                    type="button"
                    onClick={() => {
                      setSelectedSizeId(v.sizeId);
                      setQty(1);
                    }}
                    className={`min-h-[40px] min-w-[48px] border px-3 text-xs font-medium transition-colors ${
                      active
                        ? 'border-ink bg-ink text-canvas'
                        : outOfStock
                          ? 'border-border bg-cream/60 text-muted line-through'
                          : 'border-border bg-canvas text-ink hover:border-ink'
                    }`}
                  >
                    {v.sizeCode}
                  </button>
                );
              })}
            </div>
          </div>

          {/* SKU & Real-Time Stock */}
          {selectedVariant && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-cream/60 px-4 py-3 text-xs">
              <span className="text-muted-strong">
                SKU: <strong className="font-mono text-ink">{selectedVariant.sku}</strong>
              </span>
              {selectedAvailable > 0 ? (
                <span className="inline-flex items-center gap-1 font-medium text-emerald-800">
                  <Check className="h-3.5 w-3.5" />
                  Còn {selectedAvailable} sản phẩm khả dụng
                </span>
              ) : (
                <span className="font-medium text-red-700">Tạm hết hàng</span>
              )}
            </div>
          )}

          {/* Quantity & Actions */}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <div className="flex items-center border border-border">
              <button
                type="button"
                aria-label="Giảm số lượng"
                onClick={() => setQty((q) => Math.max(1, Math.min(q, maxQty) - 1))}
                className="flex h-12 w-11 items-center justify-center text-base hover:bg-cream"
              >
                −
              </button>
              <span className="flex h-12 w-12 items-center justify-center text-sm font-medium tabular-nums">
                {effectiveQty}
              </span>
              <button
                type="button"
                aria-label="Tăng số lượng"
                disabled={addBlockedByLimit || effectiveQty >= maxQty}
                onClick={() => setQty((q) => Math.min(maxQty, Math.min(q, maxQty) + 1))}
                className="flex h-12 w-11 items-center justify-center text-base hover:bg-cream disabled:opacity-40"
              >
                +
              </button>
            </div>

            <Button
              size="lg"
              className="flex-1"
              loading={adding}
              disabled={addBlockedByLimit || !selectedVariant || selectedAvailable <= 0}
              onClick={handleAddToCart}
            >
              <ShoppingBag className="h-4 w-4" />
              {selectedAvailable > 0 ? 'Thêm vào giỏ hàng' : 'Hết hàng'}
            </Button>

            <button
              type="button"
              onClick={handleWishlist}
              aria-label={isWishlisted ? 'Bỏ yêu thích' : 'Thêm yêu thích'}
              className="flex h-12 w-12 items-center justify-center border border-border text-ink hover:border-ink"
            >
              <Heart className={`h-5 w-5 ${isWishlisted ? 'fill-red-600 text-red-600' : ''}`} />
            </button>
          </div>
          {isAuthenticated && isCustomer && cart?.skuLimit != null && !addBlockedByLimit && (
            <div className="space-y-1 text-xs text-muted-strong tabular-nums">
              <p>
                Giỏ hàng hiện tại: {cartCount}/{cart.skuLimit} sản phẩm
                {orderValueLimit != null && ` • ${formatVnd(cartValue)} / ${formatVnd(orderValueLimit)}`}
                {selectedAvailable > 0 && ` (thêm được tối đa ${maxQty} sản phẩm này)`}.
              </p>
              {cappedByValueOnSelector && (
                <p className="font-medium text-amber-800">
                  Ngừng tăng thêm: chọn tối đa {maxQty} sản phẩm để không vượt hạn mức giá trị giỏ hàng ({formatVnd(orderValueLimit)}).
                </p>
              )}
              {cappedByQtyOnSelector && (
                <p className="font-medium text-amber-800">
                  Ngừng tăng thêm: chọn tối đa {maxQty} sản phẩm để không vượt giới hạn số lượng giỏ hàng ({cart.skuLimit} sản phẩm).
                </p>
              )}
            </div>
          )}
          {addBlockedByLimit && (
            <CartLimitNotice
              atSkuLimit={blockedByQty}
              overSkuLimit={overSkuLimit}
              skuLimit={cart?.skuLimit}
              cartCount={cartCount}
              atValueLimit={atValueLimit}
              overValueLimit={overValueLimit}
              cartValue={cartValue}
              orderValueLimit={orderValueLimit}
              remainingValue={remainingValue}
              productUnitPrice={selectedUnitPrice}
            />
          )}

          {/* Description */}
          {product.attribution && (
            <p className="text-xs text-muted-strong">
              Tư liệu sản phẩm và ảnh: {product.attribution.credit}.{' '}
              <a className="underline" href={product.attribution.sourceUrl} target="_blank" rel="noopener noreferrer">Hồ sơ nguồn</a>{' · '}
              <a className="underline" href={product.attribution.datasetUrl} target="_blank" rel="noopener noreferrer">Bộ dữ liệu</a>{' · '}
              <a className="underline" href={product.attribution.licenseUrl} target="_blank" rel="noopener noreferrer">Giấy phép</a>.
              Ảnh có thể được xoay, thay kích thước và chuyển sang WebP để hiển thị.
            </p>
          )}
          {product.description && (
            <div className="border-t border-border pt-5">
              <h2 className="font-sans text-xs font-semibold tracking-[0.16em] text-ink uppercase">
                Mô tả sản phẩm
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed whitespace-pre-line text-muted-strong">
                {product.description}
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Verified Customer Reviews */}
      <section className="mt-16 border-t border-border pt-12">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[11px] font-medium tracking-[0.2em] text-bronze-text uppercase">Đánh giá thực tế</p>
            <h2 className="mt-1 font-serif text-3xl font-semibold text-ink">
              Khách hàng đã mua nói gì ({product.reviews?.length || 0})
            </h2>
          </div>
          <p className="text-xs text-muted-strong">Chỉ khách hàng đã nhận hàng thành công mới có thể đánh giá.</p>
        </div>

        {!product.reviews || product.reviews.length === 0 ? (
          <p className="mt-6 border border-border bg-cream/40 px-6 py-8 text-center text-sm text-muted-strong">
            Chưa có đánh giá nào cho thiết kế này.
          </p>
        ) : (
          <div className="mt-6 divide-y divide-border border-y border-border">
            {product.reviews.map((rv) => (
              <div key={rv.reviewId} className="py-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-medium text-ink">{rv.authorName}</span>
                    <div className="flex items-center gap-0.5" aria-label={`${rv.rating} sao`}>
                      {Array.from({ length: 5 }).map((_, i) => (
                        <Star
                          key={i}
                          className={`h-3.5 w-3.5 ${
                            i < rv.rating ? 'fill-bronze text-bronze' : 'text-border'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                  <span className="text-xs text-muted">{formatDate(rv.createdAt)}</span>
                </div>
                {rv.content && <p className="mt-2 text-sm leading-relaxed text-muted-strong">{rv.content}</p>}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
