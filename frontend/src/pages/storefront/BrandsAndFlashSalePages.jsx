import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Clock, Search, X, Zap } from 'lucide-react';
import { api } from '../../services/apiClient.js';
import { EmptyState, ErrorState, LoadingSkeleton } from '../../components/ui/UIKit.jsx';
import { Reveal } from '../../components/ui/Motion.jsx';
import { formatVnd } from '../../utils/format.js';
import { computeFlashSalePrice } from '../../utils/constants.js';
import {
  handleOptimizedImageError,
  isStudioCutoutUrl,
  optimizeImageUrl,
} from '../../utils/imageUrl.js';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

function getBrandInitial(name) {
  const normalized = String(name || '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'D')
    .toUpperCase();
  const first = normalized.charAt(0);
  return /^[A-Z]$/.test(first) ? first : '#';
}

export function BrandsPage() {
  const [brands, setBrands] = useState([]);
  const [search, setSearch] = useState('');
  const [activeLetter, setActiveLetter] = useState('ALL');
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

  const sortedBrands = useMemo(
    () =>
      [...brands].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi')),
    [brands]
  );

  const availableLetters = useMemo(() => {
    const set = new Set();
    for (const b of sortedBrands) set.add(getBrandInitial(b.name));
    return set;
  }, [sortedBrands]);

  const filteredBrands = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('vi');
    return sortedBrands.filter((b) => {
      if (activeLetter !== 'ALL' && getBrandInitial(b.name) !== activeLetter) return false;
      if (!q) return true;
      return (
        String(b.name || '')
          .toLocaleLowerCase('vi')
          .includes(q) ||
        String(b.description || '')
          .toLocaleLowerCase('vi')
          .includes(q)
      );
    });
  }, [sortedBrands, activeLetter, search]);

  const groupedBrands = useMemo(() => {
    const map = new Map();
    for (const brand of filteredBrands) {
      const letter = getBrandInitial(brand.name);
      if (!map.has(letter)) map.set(letter, []);
      map.get(letter).push(brand);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [filteredBrands]);

  return (
    <div className="mx-auto min-h-[75vh] max-w-7xl px-4 py-14 sm:px-6 lg:px-8 lg:py-20">
      {/* Editorial Monumental Header */}
      <header className="mx-auto max-w-3xl text-center">
        <div className="mx-auto h-px w-12 bg-bronze" aria-hidden="true" />
        <p className="mt-5 text-[11px] font-medium tracking-[0.32em] text-bronze-text uppercase">
          Maison Directory • Đa thương hiệu
        </p>
        <h1 className="mt-3 font-serif text-4xl font-medium tracking-tight text-ink sm:text-5xl lg:text-6xl">
          Thương hiệu đối tác
        </h1>
        <p className="mt-4 text-sm leading-relaxed text-muted-strong sm:text-base">
          Danh mục các nhà mốt và thương hiệu thời trang đương đại được tuyển chọn theo chuẩn mực
          tối giản, tinh xảo và bền vững tại LUCID.
        </p>
        <p
          aria-hidden={loading || Boolean(error) || brands.length === 0 ? 'true' : undefined}
          className="mt-5 min-h-[1rem] text-[11px] font-medium tracking-[0.22em] text-muted tabular-nums uppercase"
        >
          {!loading && !error && brands.length > 0
            ? `${String(brands.length).padStart(2, '0')} Thương hiệu tuyển chọn`
            : '\u00A0'}
        </p>
      </header>

      {/* Search & A-Z Editorial Index Rail */}
      {loading ? (
        <div className="mt-12 h-[140px] border-y border-border/60 py-6" aria-hidden="true" />
      ) : (
        !error &&
        brands.length > 0 && (
          <div className="mt-12 space-y-6 border-y border-border py-6">
            <div className="mx-auto flex max-w-md items-center border-b border-ink/30 pb-2 transition-colors focus-within:border-ink">
              <Search className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
              <label htmlFor="brands-directory-search" className="sr-only">
                Tìm kiếm thương hiệu
              </label>
              <input
                id="brands-directory-search"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm tên thương hiệu (Dior, Gucci, Loewe, Nike...)"
                className="w-full bg-transparent px-3 text-sm text-ink placeholder:text-muted focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  aria-label="Xóa từ khóa tìm kiếm"
                  onClick={() => setSearch('')}
                  className="flex h-7 w-7 items-center justify-center text-muted transition-colors hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <nav
              aria-label="Lọc thương hiệu theo bảng chữ cái"
              className="no-scrollbar flex flex-nowrap items-center justify-start gap-x-1 gap-y-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:justify-center sm:overflow-visible sm:pb-0"
            >
              <button
                type="button"
                onClick={() => setActiveLetter('ALL')}
                aria-current={activeLetter === 'ALL' ? 'true' : undefined}
                className={`relative shrink-0 whitespace-nowrap px-2.5 py-1.5 text-[11px] tracking-[0.18em] uppercase transition-colors duration-200 ${
                  activeLetter === 'ALL'
                    ? 'font-semibold text-ink'
                    : 'font-medium text-muted-strong hover:text-ink'
                }`}
              >
                Tất cả
                <span
                  aria-hidden="true"
                  className={`absolute right-2 bottom-0 left-2 h-[1.5px] bg-ink transition-transform duration-200 ${
                    activeLetter === 'ALL' ? 'scale-x-100' : 'scale-x-0'
                  }`}
                />
              </button>

              <span className="mx-1 h-3 w-px bg-border" aria-hidden="true" />

              {ALPHABET.map((letter) => {
                const hasItems = availableLetters.has(letter);
                const isSelected = activeLetter === letter;
                return (
                  <button
                    key={letter}
                    type="button"
                    disabled={!hasItems}
                    onClick={() => setActiveLetter(letter)}
                    aria-current={isSelected ? 'true' : undefined}
                    aria-label={`Thương hiệu bắt đầu bằng chữ ${letter}`}
                    className={`relative min-w-[30px] px-1.5 py-1.5 font-serif text-sm transition-colors duration-200 ${
                      isSelected
                        ? 'font-semibold text-ink'
                        : hasItems
                          ? 'text-muted-strong hover:text-bronze-text'
                          : 'cursor-default text-muted/30'
                    }`}
                  >
                    {letter}
                    <span
                      aria-hidden="true"
                      className={`absolute right-1.5 bottom-0 left-1.5 h-[1.5px] bg-bronze-text transition-transform duration-200 ${
                        isSelected ? 'scale-x-100' : 'scale-x-0'
                      }`}
                    />
                  </button>
                );
              })}
            </nav>
          </div>
        )
      )}

      {/* Architectural Typographic Brand Directory */}
      <div className="mt-12 min-h-[480px]">
        {loading ? (
          <LoadingSkeleton rows={6} />
        ) : error ? (
          <ErrorState message={error} onRetry={load} />
        ) : brands.length === 0 ? (
          <EmptyState title="Chưa có thương hiệu đang hoạt động" />
        ) : groupedBrands.length === 0 ? (
          <EmptyState
            title="Không tìm thấy thương hiệu phù hợp"
            description="Thử xóa bộ lọc chữ cái hoặc nhập từ khóa khác."
            action={
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setActiveLetter('ALL');
                }}
                className="border border-ink px-5 py-2.5 text-xs font-medium tracking-[0.16em] text-ink uppercase transition-colors hover:bg-ink hover:text-canvas"
              >
                Xem toàn bộ thương hiệu
              </button>
            }
          />
        ) : (
          <div className="space-y-14">
            {groupedBrands.map(([letter, letterBrands]) => (
              <Reveal
                as="section"
                key={letter}
                aria-labelledby={`brand-group-${letter}`}
                className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-10"
              >
                {/* Left Editorial Letter Column */}
                <div className="flex items-baseline justify-between border-b border-border pb-3 lg:col-span-2 lg:flex-col lg:justify-start lg:border-b-0 lg:pt-2">
                  <h2
                    id={`brand-group-${letter}`}
                    className="font-serif text-5xl leading-none font-normal tracking-tight text-bronze-text sm:text-6xl"
                  >
                    {letter}
                  </h2>
                  <p className="text-[11px] tracking-[0.18em] text-muted tabular-nums uppercase lg:mt-3">
                    {String(letterBrands.length).padStart(2, '0')} nhà mốt
                  </p>
                </div>

                {/* Right Swiss Hairline Typographic Grid */}
                <div className="grid grid-cols-1 border-t border-l border-border sm:grid-cols-2 lg:col-span-10 lg:grid-cols-3">
                  {letterBrands.map((brand) => (
                    <Link
                      key={brand.brandId}
                      to={`/products?brand=${encodeURIComponent(brand.slug)}`}
                      className="group relative flex min-h-[168px] flex-col justify-between border-r border-b border-border bg-canvas p-7 transition-colors duration-250 hover:bg-cream/65"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-3">
                          <h3 className="font-serif text-2xl leading-snug font-medium tracking-[0.06em] text-ink transition-colors duration-200 group-hover:text-bronze-text sm:text-[1.65rem]">
                            {brand.name}
                          </h3>
                          <ArrowUpRight
                            aria-hidden="true"
                            className="mt-1 h-4 w-4 shrink-0 text-muted/60 transition-all duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-bronze-text"
                          />
                        </div>
                        {brand.description && (
                          <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-muted-strong">
                            {brand.description}
                          </p>
                        )}
                      </div>

                      <div className="mt-6 flex items-center justify-between pt-3 text-[11px] tracking-[0.18em] uppercase">
                        <span className="font-medium text-bronze-text">Khám phá</span>
                        {Number(brand.productCount) > 0 && (
                          <span className="text-muted tabular-nums">
                            {brand.productCount} thiết kế
                          </span>
                        )}
                      </div>

                      {/* Subtle luxury bottom bronze hairline reveal on hover */}
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute right-0 bottom-0 left-0 h-[2px] origin-left scale-x-0 bg-bronze transition-transform duration-300 ease-out group-hover:scale-x-100"
                      />
                    </Link>
                  ))}
                </div>
              </Reveal>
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
      setRemaining(
        days > 0
          ? `${days} ngày ${pad(hrs)}:${pad(mins)}:${pad(secs)}`
          : `${pad(hrs)}:${pad(mins)}:${pad(secs)}`
      );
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
          <div className="lux-stagger grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {items.map((item) => {
              const price = computeFlashSalePrice(item);
              const limit = item.quantityLimit ?? item.quantity_limit;
              const used = Number(item.quantityUsed ?? item.quantity_used ?? 0);
              const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;

              return (
                <Link
                  key={`${item.flashSaleId || item.promotionId || 'fs'}-${item.productId || item.variantId}`}
                  to={`/products/${item.slug || item.productSlug || item.product_slug}`}
                  className="lux-card-lift group flex flex-col border border-border bg-canvas transition-colors hover:border-bronze"
                >
                  <div className="relative aspect-[3/4] overflow-hidden bg-cream">
                    {(item.imageUrl || item.primaryImageUrl) && (
                      <img
                        src={optimizeImageUrl(item.imageUrl || item.primaryImageUrl, {
                          width: 520,
                          quality: 75,
                        })}
                        onError={handleOptimizedImageError(item.imageUrl || item.primaryImageUrl)}
                        alt={item.productName || item.product_name}
                        loading="lazy"
                        decoding="async"
                        className={`h-full w-full transition-transform duration-500 group-hover:scale-105 ${
                          isStudioCutoutUrl(item.imageUrl || item.primaryImageUrl)
                            ? 'object-contain p-3'
                            : 'object-cover'
                        }`}
                      />
                    )}
                    <div className="absolute top-3 left-3">
                      <CountdownBadge endAt={item.endAt || item.end_at} />
                    </div>
                    <span className="absolute top-3 right-3 bg-bronze-text px-2 py-0.5 text-[11px] font-semibold text-canvas">
                      {price.discountLabel}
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
                        <span className="text-base font-semibold text-ink">
                          {formatVnd(price.final)}
                        </span>
                        <span className="text-xs text-muted line-through">
                          {formatVnd(price.original)}
                        </span>
                        {item.priceBasis === 'SIMULATED_VND' && (
                          <span className="text-xs text-muted-strong">Giá mô phỏng</span>
                        )}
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
