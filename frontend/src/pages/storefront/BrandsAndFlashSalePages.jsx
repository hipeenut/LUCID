import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Clock, Zap } from 'lucide-react';
import { api } from '../../services/apiClient.js';
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/ui/UIKit.jsx';
import { formatVnd } from '../../utils/format.js';
import { handleOptimizedImageError, isStudioCutoutUrl, optimizeImageUrl } from '../../utils/imageUrl.js';

export function BrandsPage() {
  const [brands, setBrands] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/brands');
      setBrands(res?.data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="border-b border-border pb-6">
        <p className="text-[11px] font-medium tracking-[0.22em] text-bronze-text uppercase">Đa thương hiệu</p>
        <h1 className="mt-1 font-serif text-4xl font-semibold text-ink">Thương hiệu đối tác</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-strong">
          Mỗi thương hiệu tại LUCID được tuyển chọn theo tiêu chuẩn tối giản, tinh xảo và bền vững với thời gian.
        </p>
      </div>

      <div className="mt-10">
        {loading ? (
          <LoadingSkeleton rows={4} />
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : brands.length === 0 ? (
          <EmptyState title="Chưa có thương hiệu đang hoạt động" />
        ) : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {brands.map((brand) => (
              <Link
                key={brand.brandId}
                to={`/products?brand=${encodeURIComponent(brand.slug)}`}
                className="group flex flex-col justify-between overflow-hidden border border-border bg-canvas transition-colors hover:border-ink hover:bg-cream/40"
              >
                <div>
                  <div className="relative aspect-video w-full overflow-hidden bg-[#0A0A0A]">
                    {brand.bannerImageUrl && (
                      <>
                        <img
                          src={optimizeImageUrl(brand.bannerImageUrl, { width: 720, quality: 78 })}
                          onError={handleOptimizedImageError(brand.bannerImageUrl)}
                          alt={`Banner thương hiệu ${brand.name}`}
                          loading="lazy"
                          decoding="async"
                          className="h-full w-full object-cover object-center opacity-60 transition-transform duration-500 group-hover:scale-105"
                        />
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/35 to-black/45"
                        />
                      </>
                    )}
                    <div className="absolute inset-0 flex items-center justify-center px-4 text-center">
                      <p className="font-serif text-2xl font-semibold tracking-[0.14em] text-canvas">{brand.name}</p>
                    </div>
                  </div>
                  <div className="p-6 pb-2">
                    <p className="text-sm leading-relaxed text-muted-strong">
                      {brand.description || 'Bộ sưu tập tuyển chọn chính hãng tại LUCID.'}
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 px-6 pt-3 pb-6 text-xs font-medium tracking-wider text-bronze-text uppercase">
                  Xem thiết kế
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                </span>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function CountdownBadge({ endAt }) {
  const [remaining, setRemaining] = useState('');

  useEffect(() => {
    const compute = () => {
      const diff = Math.max(0, new Date(endAt).getTime() - Date.now());
      const days = Math.floor(diff / 86400000);
      const hrs = Math.floor((diff % 86400000) / 3600000);
      const mins = Math.floor((diff % 3600000) / 60000);
      const secs = Math.floor((diff % 60000) / 1000);
      const pad = (n) => String(n).padStart(2, '0');
      setRemaining(days > 0 ? `${days} ngày ${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(hrs)}:${pad(mins)}:${pad(secs)}`);
    };
    compute();
    const timer = window.setInterval(compute, 1000);
    return () => window.clearInterval(timer);
  }, [endAt]);

  return (
    <span className="inline-flex items-center gap-1.5 bg-ink px-2.5 py-1 text-[11px] font-medium text-cream tabular-nums">
      <Clock className="h-3 w-3 text-bronze" />
      {remaining}
    </span>
  );
}

export function FlashSalePage() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/flash-sales');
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

  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="border border-ink bg-ink p-8 text-cream">
        <p className="inline-flex items-center gap-1.5 text-xs font-medium tracking-[0.22em] text-bronze uppercase">
          <Zap className="h-4 w-4" />
          Số lượng có hạn
        </p>
        <h1 className="mt-2 font-serif text-4xl font-semibold text-canvas">Flash Sale LUCID</h1>
        <p className="mt-2 max-w-2xl text-sm text-neutral-300">
          Giá ưu đãi đặc biệt theo từng sản phẩm, tách biệt khỏi Voucher — bạn vẫn có thể nhập thêm mã Voucher khi thanh toán để nhận ưu đãi cộng dồn.
        </p>
      </div>

      <div className="mt-10">
        {loading ? (
          <LoadingSkeleton rows={5} />
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : items.length === 0 ? (
          <EmptyState
            title="Hiện chưa có chương trình Flash Sale nào"
            description="Hãy khám phá toàn bộ bộ sưu tập hoặc áp dụng mã voucher LUCID10 khi thanh toán."
          />
        ) : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {items.map((item) => {
              const orig = Number(item.sellingPrice || item.selling_price || 0);
              const dType = item.discountType || item.discount_type;
              const dVal = Number(item.discountValue || item.discount_value || 0);
              const maxCap = item.maxDiscount ?? item.max_discount;
              let discountAmt = dType === 'PERCENT' ? Math.round((orig * dVal) / 100) : Math.round(dVal);
              if (maxCap != null) discountAmt = Math.min(discountAmt, Math.round(Number(maxCap)));
              const disc = Math.max(0, orig - Math.max(0, discountAmt));
              const limit = item.quantityLimit ?? item.quantity_limit;
              const used = Number(item.quantityUsed ?? item.quantity_used ?? 0);
              const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;

              return (
                <Link
                  key={`${item.flashSaleId || item.promotionId || 'fs'}-${item.productId || item.variantId}`}
                  to={`/products/${item.slug || item.productSlug || item.product_slug}`}
                  className="group flex flex-col border border-border bg-canvas transition-colors hover:border-ink"
                >
                  <div className="relative aspect-[3/4] overflow-hidden bg-cream">
                    {(item.imageUrl || item.primaryImageUrl) && (
                      <img
                        src={optimizeImageUrl(item.imageUrl || item.primaryImageUrl, { width: 520, quality: 75 })}
                        onError={handleOptimizedImageError(item.imageUrl || item.primaryImageUrl)}
                        alt={item.productName || item.product_name}
                        loading="lazy"
                        decoding="async"
                        className={`h-full w-full transition-transform duration-500 group-hover:scale-105 ${
                          isStudioCutoutUrl(item.imageUrl || item.primaryImageUrl) ? 'object-contain p-3' : 'object-cover'
                        }`}
                      />
                    )}
                    <div className="absolute top-3 left-3">
                      <CountdownBadge endAt={item.endAt || item.end_at} />
                    </div>
                    <span className="absolute top-3 right-3 bg-bronze-text px-2 py-0.5 text-[11px] font-semibold text-canvas">
                      {dType === 'PERCENT' ? `-${dVal}%` : `-${formatVnd(dVal)}`}
                    </span>
                  </div>

                  <div className="flex flex-1 flex-col justify-between p-4">
                    <div>
                      <p className="text-[11px] tracking-wider text-muted uppercase">
                        {item.brandName || item.sku}
                        {Number(item.variantCount) > 1 ? ` • ${item.variantCount} phiên bản` : ''}
                      </p>
                      <h2 className="mt-1 line-clamp-2 font-serif text-lg font-medium text-ink">
                        {item.productName || item.product_name}
                      </h2>
                    </div>

                    <div className="mt-4 space-y-2.5">
                      <div className="flex items-baseline gap-2 tabular-nums">
                        <span className="text-base font-semibold text-ink">{formatVnd(disc)}</span>
                        <span className="text-xs text-muted line-through">{formatVnd(orig)}</span>
                        {item.priceBasis === 'SIMULATED_VND' && <span className="text-xs text-muted-strong">Giá mô phỏng</span>}
                      </div>

                      {limit != null && (
                        <div>
                          <div className="h-1.5 w-full bg-cream">
                            <div className="h-full bg-bronze" style={{ width: `${pct}%` }} />
                          </div>
                          <p className="mt-1 text-[11px] text-muted-strong tabular-nums">
                            Đã dùng {used}/{limit} suất • Còn {Math.max(0, limit - used)} suất
                          </p>
                        </div>
                      )}
                      <p className="text-[11px] font-medium text-emerald-800">
                        + Dùng kèm mã Voucher khi thanh toán
                      </p>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
