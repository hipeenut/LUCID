import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronLeft, ChevronRight, Zap, Truck, ShieldCheck, RotateCcw } from 'lucide-react';
import { api } from '../../services/apiClient.js';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { useCart } from '../../contexts/CartContext.jsx';
import { useToast } from '../../contexts/ToastContext.jsx';
import { ButtonLink, EmptyState, ErrorState, ProductCard, ProductGridSkeleton } from '../../components/ui/UIKit.jsx';
import { formatVnd } from '../../utils/format.js';
import { handleOptimizedImageError, optimizeImageUrl } from '../../utils/imageUrl.js';

const PRIORITY_CATEGORY_ORDER = [
  'ao-thun',
  'ao-hoodie',
  'ao-ni',
  'ao-len',
  'ao-khoac-gio',
  'ao-khoac-bomber',
  'quan-jogger',
  'do-bo',
  'giay-sneakers',
  'balo',
  'tui-xach',
];

function useResponsiveVisibleCount() {
  const [visible, setVisible] = useState(() => {
    if (typeof window === 'undefined') return 4;
    if (window.innerWidth >= 1024) return 4;
    if (window.innerWidth >= 640) return 3;
    return 2;
  });

  useEffect(() => {
    const update = () => {
      if (window.innerWidth >= 1024) setVisible(4);
      else if (window.innerWidth >= 640) setVisible(3);
      else setVisible(2);
    };
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  return visible;
}

function HeroBannerSlider({ banners, fallbackImage }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const hasCustomBanners = banners.length > 0;
  const total = hasCustomBanners ? banners.length : 1;
  const safeIndex = activeIndex % total;
  const current = hasCustomBanners ? banners[safeIndex] : null;

  const goPrev = () => setActiveIndex((idx) => (idx - 1 + total) % total);
  const goNext = () => setActiveIndex((idx) => (idx + 1) % total);

  useEffect(() => {
    if (paused || total <= 1) return undefined;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setActiveIndex((idx) => (idx + 1) % total);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [paused, total]);

  return (
    <section
      aria-roledescription={total > 1 ? 'carousel' : undefined}
      aria-label="Ảnh bìa trang chủ LUCID"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="relative h-[76vh] min-h-[540px] max-h-[760px] w-full overflow-hidden bg-ink text-canvas sm:h-[82vh] sm:min-h-[620px] sm:max-h-[820px]"
    >
      {hasCustomBanners ? (
        banners.map((banner, idx) => (
          <img
            key={banner.bannerId}
            src={optimizeImageUrl(banner.imageUrl, { width: 1600, quality: 82 })}
            onError={handleOptimizedImageError(banner.imageUrl)}
            alt={banner.title || `Ảnh bìa LUCID #${idx + 1}`}
            fetchPriority={idx === 0 ? 'high' : 'auto'}
            loading={idx === 0 ? 'eager' : 'lazy'}
            decoding="async"
            aria-hidden={idx !== safeIndex}
            className={`absolute inset-0 h-full w-full object-cover object-center transition-opacity duration-700 ${
              idx === safeIndex ? 'opacity-65' : 'opacity-0'
            }`}
          />
        ))
      ) : fallbackImage ? (
        <img
          src={optimizeImageUrl(fallbackImage, { width: 1440, quality: 78 })}
          onError={handleOptimizedImageError(fallbackImage)}
          alt="Bộ sưu tập thời trang tối giản LUCID"
          fetchPriority="high"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover object-center opacity-45"
        />
      ) : null}

      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-black/25"
      />

      {total > 1 && (
        <>
          <button
            type="button"
            onClick={goPrev}
            aria-label="Ảnh bìa trước"
            className="absolute top-1/2 left-3 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center border border-canvas/40 bg-black/40 text-canvas backdrop-blur-sm transition-colors hover:border-bronze hover:bg-black/70 hover:text-bronze sm:left-6"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label="Ảnh bìa tiếp theo"
            className="absolute top-1/2 right-3 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center border border-canvas/40 bg-black/40 text-canvas backdrop-blur-sm transition-colors hover:border-bronze hover:bg-black/70 hover:text-bronze sm:right-6"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}

      <div className="relative z-10 mx-auto flex h-full max-w-7xl flex-col items-center justify-end px-4 pb-16 text-center sm:px-6 lg:px-8 lg:pb-20">
        <p className="text-[11px] font-medium tracking-[0.3em] text-bronze uppercase">
          LUCID Fashion Boutique • Đa thương hiệu
        </p>
        <h1 className="mt-3 max-w-3xl font-serif text-4xl leading-[1.06] font-semibold tracking-tight text-canvas sm:text-6xl lg:text-7xl">
          {current?.title ? (
            current.title
          ) : (
            <>
              Tối giản tinh tế,
              <br />
              chuẩn mực đương đại.
            </>
          )}
        </h1>
        <p className="mt-4 max-w-xl text-sm leading-relaxed text-neutral-200 sm:text-base">
          {current?.subtitle ||
            'Hệ thống thương mại điện tử thời trang đa danh mục, quản lý tồn kho, Flash Sale, khuyến mãi, hạng thành viên và đơn hàng COD minh bạch.'}
        </p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3.5">
          {current?.linkUrl ? (
            <Link
              to={current.linkUrl}
              className="inline-flex min-h-[46px] min-w-[180px] items-center justify-center bg-canvas px-7 text-xs font-semibold tracking-[0.16em] text-ink uppercase transition-colors hover:bg-cream"
            >
              Khám phá ngay
            </Link>
          ) : (
            <>
              <Link
                to="/products?gender=WOMEN"
                className="inline-flex min-h-[46px] min-w-[168px] items-center justify-center bg-canvas px-7 text-xs font-semibold tracking-[0.16em] text-ink uppercase transition-colors hover:bg-cream"
              >
                Mua sắm Nữ
              </Link>
              <Link
                to="/products?gender=MEN"
                className="inline-flex min-h-[46px] min-w-[168px] items-center justify-center border border-canvas/85 bg-black/35 px-7 text-xs font-semibold tracking-[0.16em] text-canvas uppercase backdrop-blur-sm transition-colors hover:bg-canvas hover:text-ink"
              >
                Mua sắm Nam
              </Link>
            </>
          )}
        </div>

        <Link
          to="/products"
          className="mt-5 inline-flex items-center gap-1.5 border-b border-canvas/60 pb-0.5 text-[11px] font-medium tracking-[0.2em] text-cream uppercase transition-colors hover:border-bronze hover:text-bronze"
        >
          Khám phá toàn bộ bộ sưu tập
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>

        {total > 1 && (
          <div className="mt-6 flex items-center gap-2">
            {banners.map((b, idx) => (
              <button
                key={b.bannerId}
                type="button"
                aria-label={`Chuyển đến ảnh bìa ${idx + 1}`}
                aria-current={idx === safeIndex ? 'true' : undefined}
                onClick={() => setActiveIndex(idx)}
                className={`h-1.5 transition-all ${
                  idx === safeIndex ? 'w-8 bg-bronze' : 'w-3 bg-canvas/45 hover:bg-canvas/80'
                }`}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function SuggestionsCarousel({ items, wishlistIds, onToggleWishlist }) {
  const visibleCount = useResponsiveVisibleCount();
  const [startIndex, setStartIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const total = items.length;
  const canSlide = total > visibleCount;
  const safeStart = total > 0 ? startIndex % total : 0;

  const goPrev = () => {
    if (!canSlide) return;
    setStartIndex((idx) => (idx - 1 + total) % total);
  };

  const goNext = () => {
    if (!canSlide) return;
    setStartIndex((idx) => (idx + 1) % total);
  };

  // Auto-advance by 1 product every 5 seconds
  useEffect(() => {
    if (paused || !canSlide) return undefined;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setStartIndex((idx) => (idx + 1) % total);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [paused, canSlide, total]);

  const visibleItems = useMemo(() => {
    if (total === 0) return [];
    const count = Math.min(visibleCount, total);
    const out = [];
    for (let i = 0; i < count; i += 1) {
      out.push(items[(safeStart + i) % total]);
    }
    return out;
  }, [items, safeStart, total, visibleCount]);

  if (total === 0) return null;

  return (
    <div
      role="region"
      aria-roledescription="carousel"
      aria-label="Băng chuyền sản phẩm gợi ý cho bạn"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="relative"
    >
      {canSlide && (
        <>
          <button
            type="button"
            onClick={goPrev}
            aria-label="Sản phẩm gợi ý trước"
            className="absolute top-[40%] -left-2 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center border border-ink/25 bg-canvas/95 text-ink shadow-md backdrop-blur-sm transition-colors hover:border-ink hover:bg-ink hover:text-canvas sm:-left-5"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label="Sản phẩm gợi ý tiếp theo"
            className="absolute top-[40%] -right-2 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center border border-ink/25 bg-canvas/95 text-ink shadow-md backdrop-blur-sm transition-colors hover:border-ink hover:bg-ink hover:text-canvas sm:-right-5"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}

      <div className="grid grid-cols-2 gap-4 transition-all duration-300 sm:grid-cols-3 sm:gap-6 lg:grid-cols-4">
        {visibleItems.map((product) => (
          <ProductCard
            key={product.productId}
            product={product}
            isWishlisted={wishlistIds.has(String(product.productId))}
            onToggleWishlist={onToggleWishlist}
          />
        ))}
      </div>

      {canSlide && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {items.map((item, idx) => (
              <button
                key={item.productId}
                type="button"
                aria-label={`Xem sản phẩm gợi ý số ${idx + 1}`}
                aria-current={idx === safeStart ? 'true' : undefined}
                onClick={() => setStartIndex(idx)}
                className={`h-1.5 transition-all ${
                  idx === safeStart ? 'w-6 bg-ink' : 'w-2 bg-border hover:bg-muted'
                }`}
              />
            ))}
          </div>
          <p className="text-[11px] tracking-[0.18em] text-muted-strong tabular-nums uppercase">
            {String(safeStart + 1).padStart(2, '0')} / {String(total).padStart(2, '0')} • Tự động trượt mỗi 5s
          </p>
        </div>
      )}
    </div>
  );
}

function BrandBannerSlider({ slides }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [showAllBrandTabs, setShowAllBrandTabs] = useState(false);
  const railRef = useRef(null);

  const total = slides.length;
  const safeIndex = total > 0 ? activeIndex % total : 0;
  const goPrev = () => setActiveIndex((idx) => (idx - 1 + total) % total);
  const goNext = () => setActiveIndex((idx) => (idx + 1) % total);

  useEffect(() => {
    if (paused || total <= 1) return undefined;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setActiveIndex((idx) => (idx + 1) % total);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [paused, total]);

  // Smoothly center active brand tab inside the horizontal rail (without scrolling the page)
  useEffect(() => {
    if (showAllBrandTabs || !railRef.current) return;
    const activeBtn = railRef.current.querySelector('[aria-current="true"]');
    if (!activeBtn) return;
    const rail = railRef.current;
    const targetLeft = activeBtn.offsetLeft - rail.clientWidth / 2 + activeBtn.clientWidth / 2;
    rail.scrollTo({ left: Math.max(0, targetLeft), behavior: 'smooth' });
  }, [safeIndex, showAllBrandTabs]);

  if (total === 0) return null;
  const current = slides[safeIndex];

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Banner thương hiệu thời trang tại LUCID"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className="relative mt-16 overflow-hidden bg-[#0A0A0A] text-canvas"
    >
      {/* Pure solid black backdrop when brand has no banner image; cropped banner image when provided */}
      {current.img ? (
        <div className="absolute inset-0">
          <img
            key={current.id}
            src={optimizeImageUrl(current.img, { width: 1600, quality: 82 })}
            onError={handleOptimizedImageError(current.img)}
            alt={`Banner thương hiệu ${current.title} tại LUCID`}
            decoding="async"
            className="h-full w-full object-cover object-center opacity-50 transition-opacity duration-500"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/55 to-black/80"
          />
        </div>
      ) : null}

      {total > 1 && (
        <>
          <button
            type="button"
            onClick={goPrev}
            aria-label="Banner thương hiệu trước"
            className="absolute top-1/2 left-3 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center border border-canvas/35 bg-black/40 text-canvas backdrop-blur-sm transition-colors hover:border-bronze hover:bg-black/70 hover:text-bronze sm:left-6"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label="Banner thương hiệu tiếp theo"
            className="absolute top-1/2 right-3 z-20 flex h-11 w-11 -translate-y-1/2 items-center justify-center border border-canvas/35 bg-black/40 text-canvas backdrop-blur-sm transition-colors hover:border-bronze hover:bg-black/70 hover:text-bronze sm:right-6"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}

      <div className="relative z-10 mx-auto flex min-h-[380px] max-w-7xl flex-col items-center justify-center px-14 py-16 text-center sm:min-h-[430px] sm:px-20 lg:py-20">
        <p className="text-[11px] font-medium tracking-[0.28em] text-bronze uppercase">
          {current.eyebrow}
        </p>
        <h2 className="mt-3 max-w-2xl font-serif text-4xl font-semibold text-canvas sm:text-5xl lg:text-6xl">
          {current.title}
        </h2>
        <p className="mt-4 max-w-xl text-sm leading-relaxed text-neutral-200 sm:text-base">
          {current.description}
        </p>

        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <ButtonLink to={current.primaryCta.to} variant="bronze" size="lg">
            {current.primaryCta.label}
          </ButtonLink>
          <ButtonLink
            to={current.secondaryCta.to}
            variant="secondary"
            size="lg"
            className="border-canvas/70 bg-black/30 text-canvas hover:bg-canvas hover:text-ink"
          >
            {current.secondaryCta.label}
          </ButtonLink>
        </div>

        {/* All Brands Navigation Rail (Scrollable by default, expandable to view all brands at once) */}
        <div
          ref={railRef}
          className={`mt-10 w-full max-w-4xl ${
            showAllBrandTabs
              ? 'flex flex-wrap items-center justify-center gap-2'
              : 'flex flex-nowrap items-center gap-2 overflow-x-auto pb-1.5 [scrollbar-width:thin]'
          }`}
        >
          {slides.map((slide, idx) => {
            const active = idx === safeIndex;
            return (
              <button
                key={slide.id}
                type="button"
                aria-label={`Xem banner ${slide.label}`}
                aria-current={active ? 'true' : undefined}
                onClick={() => setActiveIndex(idx)}
                className={`shrink-0 border px-3 py-1.5 text-[11px] font-medium tracking-[0.12em] uppercase transition-colors ${
                  active
                    ? 'border-bronze bg-bronze text-ink'
                    : 'border-canvas/30 bg-black/30 text-neutral-200 hover:border-canvas/70 hover:text-canvas'
                }`}
              >
                {slide.label}
              </button>
            );
          })}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-center gap-4 text-[11px] tracking-[0.2em] text-neutral-300 tabular-nums">
          <span>
            {String(safeIndex + 1).padStart(2, '0')} / {String(total).padStart(2, '0')}
          </span>
          {total > 8 && (
            <button
              type="button"
              onClick={() => setShowAllBrandTabs((v) => !v)}
              className="border-b border-canvas/40 pb-0.5 text-[11px] font-medium tracking-[0.14em] text-bronze uppercase transition-colors hover:border-bronze hover:text-canvas"
            >
              {showAllBrandTabs ? 'Thu gọn thanh thương hiệu' : `Hiện toàn bộ ${total} thương hiệu`}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

export function HomePage() {
  const { isAuthenticated, isCustomer } = useAuth();
  const { wishlistIds, toggleWishlist } = useCart();
  const toast = useToast();

  const [heroBanners, setHeroBanners] = useState([]);
  const [categories, setCategories] = useState([]);
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [brands, setBrands] = useState([]);
  const [showAllBrands, setShowAllBrands] = useState(false);
  const [catalogSample, setCatalogSample] = useState([]);
  const [products, setProducts] = useState([]);
  const [suggestedProducts, setSuggestedProducts] = useState([]);
  const [flashSales, setFlashSales] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [catRes, brRes, prodRes, fsRes, recRes, bannerRes] = await Promise.all([
        api.get('/categories'),
        api.get('/brands'),
        api.get('/products', { query: { limit: 100, sort: 'newest' } }),
        api.get('/flash-sales'),
        api.get('/products/recommended').catch(() => ({ data: [] })),
        api.get('/banners').catch(() => ({ data: [] })),
      ]);
      setCategories(catRes?.data || []);
      setBrands(brRes?.data || []);
      setHeroBanners(bannerRes?.data || []);
      const allProds = prodRes?.data || [];
      setCatalogSample(allProds);
      setSuggestedProducts(recRes?.data || []);

      // Balance featured 12 items round-robin across categories
      const buckets = new Map();
      for (const item of allProds) {
        const key = item.categorySlug || 'other';
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(item);
      }
      const featured = [];
      const keys = [
        ...PRIORITY_CATEGORY_ORDER.filter((k) => buckets.has(k)),
        ...Array.from(buckets.keys()).filter((k) => !PRIORITY_CATEGORY_ORDER.includes(k)),
      ];
      let round = 0;
      while (featured.length < 12 && round < 10) {
        let added = false;
        for (const k of keys) {
          const arr = buckets.get(k);
          if (arr[round]) {
            featured.push(arr[round]);
            added = true;
            if (featured.length >= 12) break;
          }
        }
        if (!added) break;
        round++;
      }
      setProducts(featured);
      setFlashSales(fsRes?.data || []);
    } catch (err) {
      setError(err.message || 'Không thể tải dữ liệu trang chủ.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleWishlist = async (productId) => {
    if (!isAuthenticated || !isCustomer) {
      toast.info('Vui lòng đăng nhập bằng tài khoản khách hàng để lưu sản phẩm yêu thích.');
      return;
    }
    try {
      const added = await toggleWishlist(productId);
      toast.success(added ? 'Đã thêm vào danh sách yêu thích.' : 'Đã bỏ khỏi danh sách yêu thích.');
    } catch (err) {
      toast.error(err.message);
    }
  };

  const fallbackHeroImage = useMemo(() => {
    const preferred =
      suggestedProducts.find((p) => p.primaryImageUrl) ||
      catalogSample.find((p) => p.primaryImageUrl);
    return preferred?.primaryImageUrl || null;
  }, [suggestedProducts, catalogSample]);

  const suggestionItems = useMemo(() => {
    if (suggestedProducts.length > 0) return suggestedProducts.slice(0, 15);
    const withImages = catalogSample.filter((p) => p.primaryImageUrl);
    return (withImages.length >= 8 ? withImages : catalogSample).slice(0, 15);
  }, [suggestedProducts, catalogSample]);

  const brandSlides = useMemo(() => {
    const sorted = [...brands].sort((a, b) => {
      const aBanner = a.bannerImageUrl ? 1 : 0;
      const bBanner = b.bannerImageUrl ? 1 : 0;
      if (bBanner !== aBanner) return bBanner - aBanner;
      const aCount = Number(a.productCount || 0);
      const bCount = Number(b.productCount || 0);
      if (bCount !== aCount) return bCount - aCount;
      return String(a.name || '').localeCompare(String(b.name || ''), 'vi');
    });
    return sorted.map((b) => ({
      id: b.slug,
      label: b.name,
      eyebrow: 'Bộ sưu tập Tuyển chọn • Catalog Thực tế',
      title: b.name,
      description:
        b.description ||
        `Khám phá các mẫu thời trang thuộc thương hiệu ${b.name} đã được chuẩn hóa danh mục, SKU và hình ảnh sản phẩm thực tế.`,
      primaryCta: { label: `Khám phá ${b.name}`, to: `/products?brand=${encodeURIComponent(b.slug)}` },
      secondaryCta: { label: 'Tất cả thương hiệu', to: '/brands' },
      img: b.bannerImageUrl || null,
    }));
  }, [brands]);

  const visibleCategories = showAllCategories ? categories : categories.slice(0, 15);

  return (
    <div>
      {/* 1. Admin-Managed Landscape Hero Cover Banner Carousel */}
      <HeroBannerSlider banners={heroBanners} fallbackImage={fallbackHeroImage} />

      {/* 2. "Gợi ý cho bạn" — 15-Product Carousel (Admin / Promotion Staff Curated) */}
      <section aria-labelledby="suggestions-heading" className="mx-auto max-w-7xl px-4 pt-16 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
          <div>
            <p className="text-[11px] font-medium tracking-[0.24em] text-bronze-text uppercase">For You</p>
            <h2
              id="suggestions-heading"
              className="mt-1.5 font-serif text-3xl font-semibold text-ink sm:text-4xl"
            >
              Gợi ý cho bạn
            </h2>
            <p className="mt-1 text-xs text-muted-strong">
              Tuyển chọn tối đa 15 thiết kế nổi bật bởi quản trị viên &amp; nhân viên khuyến mãi LUCID
            </p>
          </div>
          <Link to="/products" className="text-xs font-medium tracking-wider text-ink uppercase hover:text-bronze-text">
            Xem tất cả →
          </Link>
        </div>

        <div className="mt-8">
          {loading ? (
            <ProductGridSkeleton count={4} />
          ) : error ? (
            <ErrorState message={error} onRetry={loadData} />
          ) : suggestionItems.length === 0 ? (
            <EmptyState
              title="Chưa có sản phẩm gợi ý"
              description="Quản trị viên hoặc nhân viên khuyến mãi có thể lựa chọn tối đa 15 sản phẩm trưng bày trong mục Gợi ý cho bạn."
            />
          ) : (
            <SuggestionsCarousel
              items={suggestionItems}
              wishlistIds={wishlistIds}
              onToggleWishlist={handleWishlist}
            />
          )}
        </div>
      </section>

      {/* 3. All Categories Quick Navigation Strip */}
      {categories.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 pt-14 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
            <div>
              <p className="text-[11px] font-medium tracking-[0.2em] text-bronze-text uppercase">
                Danh mục ({categories.length})
              </p>
              <h2 className="mt-1 font-serif text-2xl font-semibold text-ink sm:text-3xl">Mua sắm theo phân loại</h2>
            </div>
            <Link to="/products" className="text-xs font-medium tracking-wider text-ink uppercase hover:text-bronze-text">
              Xem tất cả →
            </Link>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {visibleCategories.map((cat) => (
              <Link
                key={cat.categoryId}
                to={`/products?category=${encodeURIComponent(cat.slug)}`}
                className="group flex items-center justify-between border border-border bg-canvas px-4 py-3.5 transition-colors hover:border-ink hover:bg-cream/60"
              >
                <span className="truncate text-sm font-medium text-ink">{cat.name}</span>
                <ArrowRight className="h-4 w-4 shrink-0 text-muted transition-transform group-hover:translate-x-1 group-hover:text-ink" />
              </Link>
            ))}
          </div>
          {categories.length > 15 && (
            <div className="mt-5 text-center">
              <button
                type="button"
                onClick={() => setShowAllCategories((v) => !v)}
                className="border border-border bg-canvas px-5 py-2 text-xs font-medium tracking-wider text-ink uppercase transition-colors hover:border-ink hover:bg-cream"
              >
                {showAllCategories ? 'Thu gọn danh mục' : `Xem toàn bộ ${categories.length} danh mục`}
              </button>
            </div>
          )}
        </section>
      )}

      {/* 4. Multi-Brand Editorial Banner Slider */}
      <BrandBannerSlider slides={brandSlides} />

      {/* 5. Active Flash Sale Strip (Dedicated flash_sales table, stackable with Vouchers) */}
      {flashSales.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 pt-16 sm:px-6 lg:px-8">
          <div className="border border-ink bg-ink p-6 text-cream sm:p-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="inline-flex items-center gap-1.5 text-[11px] font-medium tracking-[0.2em] text-bronze uppercase">
                  <Zap className="h-3.5 w-3.5" />
                  Đang diễn ra • Cộng dồn được với mã Voucher
                </p>
                <h2 className="mt-1 font-serif text-3xl font-semibold text-canvas">Flash Sale Giới Hạn</h2>
              </div>
              <ButtonLink to="/flash-sale" variant="bronze" size="sm">
                Xem tất cả suất ưu đãi
              </ButtonLink>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {flashSales.slice(0, 4).map((fs) => {
                const orig = Number(fs.sellingPrice || fs.selling_price || 0);
                const dType = fs.discountType || fs.discount_type;
                const dVal = Number(fs.discountValue || fs.discount_value || 0);
                const maxCap = fs.maxDiscount ?? fs.max_discount;
                let discountAmt = dType === 'PERCENT' ? Math.round((orig * dVal) / 100) : Math.round(dVal);
                if (maxCap != null) discountAmt = Math.min(discountAmt, Math.round(Number(maxCap)));
                const disc = Math.max(0, orig - Math.max(0, discountAmt));
                const limit = fs.quantityLimit ?? fs.quantity_limit;
                const used = Number(fs.quantityUsed ?? fs.quantity_used ?? 0);
                return (
                  <Link
                    key={`${fs.flashSaleId || fs.promotionId || 'fs'}-${fs.productId || fs.variantId}`}
                    to={`/products/${fs.slug || fs.productSlug || fs.product_slug}`}
                    className="group flex flex-col justify-between border border-white/15 bg-white/5 p-4 transition-colors hover:border-bronze"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[10px] tracking-widest text-bronze uppercase">
                          {fs.brandName || fs.sku}
                        </p>
                        <span className="bg-bronze px-1.5 py-0.5 text-[10px] font-semibold text-ink">
                          {dType === 'PERCENT' ? `-${dVal}%` : `-${formatVnd(dVal)}`}
                        </span>
                      </div>
                      <h3 className="mt-1.5 line-clamp-2 font-serif text-lg font-medium text-canvas">
                        {fs.productName || fs.product_name}
                      </h3>
                    </div>
                    <div className="mt-4 space-y-1">
                      <div className="flex items-baseline gap-2.5 tabular-nums">
                        <span className="text-base font-semibold text-bronze">{formatVnd(disc)}</span>
                        <span className="text-xs text-neutral-400 line-through">{formatVnd(orig)}</span>
                      </div>
                      {limit != null && (
                        <p className="text-[11px] text-neutral-300 tabular-nums">
                          Còn {Math.max(0, limit - used)}/{limit} suất ưu đãi
                        </p>
                      )}
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* 6. Featured Products (12 curated items) */}
      <section className="mx-auto max-w-7xl px-4 pt-16 sm:px-6 lg:px-8">
        <div className="flex items-end justify-between border-b border-border pb-4">
          <div>
            <p className="text-[11px] font-medium tracking-[0.2em] text-bronze-text uppercase">Tuyển chọn mới nhất</p>
            <h2 className="mt-1 font-serif text-3xl font-semibold text-ink">Thiết kế nổi bật</h2>
          </div>
          <Link to="/products" className="text-xs font-medium tracking-wider text-ink uppercase hover:text-bronze-text">
            Xem bộ sưu tập →
          </Link>
        </div>

        <div className="mt-8">
          {loading ? (
            <ProductGridSkeleton count={12} />
          ) : error ? (
            <ErrorState message={error} onRetry={loadData} />
          ) : products.length === 0 ? (
            <EmptyState title="Chưa có sản phẩm nổi bật" description="Vui lòng quay lại sau khi danh mục được cập nhật." />
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4">
              {products.map((product) => (
                <ProductCard
                  key={product.productId}
                  product={product}
                  isWishlisted={wishlistIds.has(String(product.productId))}
                  onToggleWishlist={handleWishlist}
                />
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 7. Multi-Brand Partners */}
      {brands.length > 0 && (
        <section className="mx-auto max-w-7xl px-4 pt-16 sm:px-6 lg:px-8">
          <div className="border-t border-border pt-12">
            <div className="text-center">
              <p className="text-[11px] font-medium tracking-[0.22em] text-bronze-text uppercase">
                Thương hiệu tại LUCID
              </p>
              <h2 className="mt-1 font-serif text-2xl font-semibold text-ink sm:text-3xl">
                {brands.length} Thương hiệu Thời trang &amp; Thể thao
              </h2>
            </div>
            <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
              {(showAllBrands ? brands : brands.slice(0, 16)).map((brand) => (
                <Link
                  key={brand.brandId}
                  to={`/products?brand=${encodeURIComponent(brand.slug)}`}
                  className="flex h-16 items-center justify-center border border-border bg-cream/40 px-3 text-center font-serif text-sm font-semibold tracking-[0.1em] text-ink transition-colors hover:border-ink hover:bg-canvas"
                >
                  {brand.name}
                </Link>
              ))}
            </div>
            {brands.length > 16 && (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-4 text-center">
                <button
                  type="button"
                  onClick={() => setShowAllBrands((v) => !v)}
                  className="border border-border bg-canvas px-4 py-2 text-xs font-medium tracking-wider text-ink uppercase transition-colors hover:border-ink hover:bg-cream"
                >
                  {showAllBrands ? 'Thu gọn danh sách thương hiệu' : `Hiện toàn bộ ${brands.length} thương hiệu`}
                </button>
                <Link to="/brands" className="text-xs font-medium tracking-wider text-bronze-text uppercase hover:underline">
                  Trang thương hiệu →
                </Link>
              </div>
            )}
          </div>
        </section>
      )}

      {/* 8. Service Philosophy Strip */}
      <section className="mt-16 border-y border-border bg-cream/40">
        <div className="mx-auto grid max-w-7xl grid-cols-1 divide-y divide-border px-4 sm:grid-cols-3 sm:divide-x sm:divide-y-0 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3.5 py-6 sm:px-4">
            <Truck className="h-5 w-5 shrink-0 text-bronze-text" />
            <div>
              <p className="text-xs font-semibold tracking-wider text-ink uppercase">Giao hàng tiêu chuẩn 30.000 ₫</p>
              <p className="text-xs text-muted-strong">Miễn phí vận chuyển cho đơn từ 1.500.000 ₫</p>
            </div>
          </div>
          <div className="flex items-center gap-3.5 py-6 sm:px-6">
            <ShieldCheck className="h-5 w-5 shrink-0 text-bronze-text" />
            <div>
              <p className="text-xs font-semibold tracking-wider text-ink uppercase">Thanh toán COD minh bạch</p>
              <p className="text-xs text-muted-strong">Kiểm tra đơn và thanh toán tiền mặt khi nhận hàng</p>
            </div>
          </div>
          <div className="flex items-center gap-3.5 py-6 sm:px-6">
            <RotateCcw className="h-5 w-5 shrink-0 text-bronze-text" />
            <div>
              <p className="text-xs font-semibold tracking-wider text-ink uppercase">Đổi trả linh hoạt 07 ngày</p>
              <p className="text-xs text-muted-strong">Hỗ trợ đổi kích cỡ hoặc hoàn tiền nhanh chóng</p>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
