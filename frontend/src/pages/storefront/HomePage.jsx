import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Zap,
  Truck,
  ShieldCheck,
  RotateCcw,
} from 'lucide-react';
import { api } from '../../services/apiClient.js';
import { useAuth } from '../../contexts/AuthContext.jsx';
import { useCart } from '../../contexts/CartContext.jsx';
import { useToast } from '../../contexts/ToastContext.jsx';
import {
  ButtonLink,
  EmptyState,
  ErrorState,
  ProductCard,
  ProductGridSkeleton,
} from '../../components/ui/UIKit.jsx';
import { Reveal } from '../../components/ui/Motion.jsx';
import { formatVnd } from '../../utils/format.js';
import { computeFlashSalePrice, isSafeInternalPath } from '../../utils/constants.js';
import { handleOptimizedImageError, optimizeImageUrl } from '../../utils/imageUrl.js';

function useResponsiveVisibleCount() {
  const [visible, setVisible] = useState(() => {
    if (typeof window === 'undefined') return 4;
    if (window.innerWidth >= 1024) return 4;
    if (window.innerWidth >= 640) return 3;
    return 2;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mqLg = window.matchMedia('(min-width: 1024px)');
    const mqSm = window.matchMedia('(min-width: 640px)');
    const update = () => {
      setVisible(mqLg.matches ? 4 : mqSm.matches ? 3 : 2);
    };
    update();
    mqLg.addEventListener('change', update);
    mqSm.addEventListener('change', update);
    return () => {
      mqLg.removeEventListener('change', update);
      mqSm.removeEventListener('change', update);
    };
  }, []);

  return visible;
}

function HeroBannerSlider({ banners, loading = false }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  const hasCustomBanners = banners.length > 0;
  const useBottomLayout = hasCustomBanners || loading;
  const total = hasCustomBanners ? banners.length : 1;
  const safeIndex = activeIndex % total;
  const current = hasCustomBanners ? banners[safeIndex] : null;

  const goPrev = () => setActiveIndex((idx) => (idx - 1 + total) % total);
  const goNext = () => setActiveIndex((idx) => (idx + 1) % total);

  useEffect(() => {
    if (paused || total <= 1) return undefined;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    ) {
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
      className="relative h-[72vh] min-h-[500px] max-h-[760px] w-full overflow-hidden bg-[#070708] text-canvas sm:h-[78vh] sm:min-h-[580px] sm:max-h-[820px] lg:h-[calc(100vh-80px)] lg:min-h-[620px] lg:max-h-[960px]"
    >
      {hasCustomBanners ? (
        <>
          {banners.map((banner, idx) => (
            <img
              key={banner.bannerId}
              src={optimizeImageUrl(banner.imageUrl, { width: 1600, quality: 82 })}
              onError={handleOptimizedImageError(banner.imageUrl)}
              alt={banner.title || `Ảnh bìa LUCID #${idx + 1}`}
              fetchPriority={idx === 0 ? 'high' : 'auto'}
              loading={idx === 0 ? 'eager' : 'lazy'}
              decoding="async"
              aria-hidden={idx !== safeIndex}
              className={`absolute inset-0 h-full w-full object-cover object-top transition-all duration-1000 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                idx === safeIndex ? 'lux-ken-burns scale-100 opacity-72' : 'scale-[1.04] opacity-0'
              }`}
            />
          ))}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-black/82 via-black/32 to-black/15"
          />
        </>
      ) : (
        /* Deep matte black with subtle whisper of warm champagne gold */
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden bg-[#060607]"
        >
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse 60% 50% at 50% 46%, rgba(196, 169, 121, 0.14) 0%, rgba(180, 155, 114, 0.04) 46%, rgba(6, 6, 7, 0) 76%)',
            }}
          />
        </div>
      )}

      {total > 1 && (
        <>
          <button
            type="button"
            onClick={goPrev}
            aria-label="Ảnh bìa trước"
            className="absolute top-1/2 left-2.5 z-20 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center border border-canvas/35 bg-black/35 text-canvas backdrop-blur-md transition-all duration-250 hover:scale-105 hover:border-bronze hover:bg-black/70 hover:text-bronze active:scale-95 sm:left-6 sm:h-11 sm:w-11"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label="Ảnh bìa tiếp theo"
            className="absolute top-1/2 right-2.5 z-20 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center border border-canvas/35 bg-black/35 text-canvas backdrop-blur-md transition-all duration-250 hover:scale-105 hover:border-bronze hover:bg-black/70 hover:text-bronze active:scale-95 sm:right-6 sm:h-11 sm:w-11"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}

      <div
        key={`${current?.title || ''}|${current?.subtitle || ''}|${current?.linkUrl || ''}`}
        className={`relative z-10 mx-auto flex h-full max-w-7xl flex-col items-center px-12 text-center sm:px-16 ${
          useBottomLayout ? 'justify-end pb-12 sm:pb-14 lg:pb-16' : 'justify-center py-14'
        }`}
      >
        <p className="lux-hero-copy text-[10px] font-medium tracking-[0.34em] text-[#D4B886] uppercase sm:text-[11px]">
          LUCID Fashion Boutique • Đa thương hiệu
        </p>
        <h1 className="lux-hero-copy-delay-1 mt-3.5 max-w-3xl font-serif text-4xl leading-[1.08] font-semibold tracking-tight text-canvas sm:mt-4 sm:text-6xl lg:text-7xl">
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
        {current?.subtitle && (
          <p className="lux-hero-copy-delay-2 mt-3.5 max-w-xl text-sm leading-relaxed text-neutral-200 sm:mt-4 sm:text-base">
            {current.subtitle}
          </p>
        )}

        <div className="lux-hero-copy-delay-2 mt-7 flex w-full max-w-md flex-col items-stretch justify-center gap-3 sm:mt-9 sm:w-auto sm:max-w-none sm:flex-row sm:items-center sm:gap-3.5">
          {current?.linkUrl && isSafeInternalPath(current.linkUrl) ? (
            <Link
              to={current.linkUrl.trim()}
              className="inline-flex min-h-[46px] min-w-[180px] items-center justify-center bg-canvas px-7 text-xs font-semibold tracking-[0.16em] text-ink uppercase transition-all duration-200 hover:bg-cream active:scale-[0.985]"
            >
              Khám phá ngay
            </Link>
          ) : (
            <>
              <Link
                to="/products?gender=WOMEN"
                className={`inline-flex min-h-[46px] min-w-[168px] items-center justify-center px-7 text-xs font-semibold tracking-[0.16em] uppercase transition-all duration-200 active:scale-[0.985] ${
                  useBottomLayout
                    ? 'bg-canvas text-ink hover:bg-cream'
                    : 'bg-[#C4A979] text-[#070708] hover:bg-[#D4B886]'
                }`}
              >
                Mua sắm Nữ
              </Link>
              <Link
                to="/products?gender=MEN"
                className={`inline-flex min-h-[46px] min-w-[168px] items-center justify-center border px-7 text-xs font-semibold tracking-[0.16em] uppercase backdrop-blur-sm transition-all duration-200 active:scale-[0.985] ${
                  useBottomLayout
                    ? 'border-canvas/85 bg-black/35 text-canvas hover:bg-canvas hover:text-ink'
                    : 'border-[#C4A979]/75 bg-transparent text-[#F3E7D0] hover:border-[#D4B886] hover:bg-[#C4A979]/15'
                }`}
              >
                Mua sắm Nam
              </Link>
            </>
          )}
        </div>

        <Link
          to="/products"
          className={`lux-hero-copy-delay-3 group mt-5 inline-flex items-center gap-1.5 border-b pb-0.5 text-[11px] font-medium tracking-[0.22em] uppercase transition-colors sm:mt-6 ${
            useBottomLayout
              ? 'border-canvas/60 text-cream hover:border-bronze hover:text-bronze'
              : 'border-[#C4A979]/55 text-[#E5D3B3] hover:border-[#D4B886] hover:text-[#D4B886]'
          }`}
        >
          Khám phá toàn bộ bộ sưu tập
          <ArrowRight className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-1" />
        </Link>

        {useBottomLayout && (
          <div className="mt-5 flex h-6 items-center justify-center gap-1">
            {total > 1 &&
              banners.map((b, idx) => (
                <button
                  key={b.bannerId}
                  type="button"
                  aria-label={`Chuyển đến ảnh bìa ${idx + 1}`}
                  aria-current={idx === safeIndex ? 'true' : undefined}
                  onClick={() => setActiveIndex(idx)}
                  className="inline-flex h-6 min-w-[24px] cursor-pointer items-center justify-center px-1"
                >
                  <span
                    aria-hidden="true"
                    className={`relative block h-1.5 overflow-hidden transition-all duration-300 ${
                      idx === safeIndex
                        ? 'w-10 bg-canvas/30'
                        : 'w-3 bg-canvas/45 hover:bg-canvas/80'
                    }`}
                  >
                    {idx === safeIndex && (
                      <span
                        key={`${safeIndex}-${paused}`}
                        className={`block h-full w-full bg-bronze ${paused ? '' : 'lux-hero-progress'}`}
                      />
                    )}
                  </span>
                </button>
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
      className="relative"
    >
      {canSlide && (
        <>
          <button
            type="button"
            onClick={goPrev}
            aria-label="Sản phẩm gợi ý trước"
            className="absolute top-[38%] left-1 z-20 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center border border-ink/20 bg-canvas/95 text-ink shadow-md backdrop-blur-sm transition-all duration-200 hover:scale-105 hover:border-ink hover:bg-ink hover:text-canvas active:scale-95 sm:-left-5 sm:h-11 sm:w-11"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label="Sản phẩm gợi ý tiếp theo"
            className="absolute top-[38%] right-1 z-20 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center border border-ink/20 bg-canvas/95 text-ink shadow-md backdrop-blur-sm transition-all duration-200 hover:scale-105 hover:border-ink hover:bg-ink hover:text-canvas active:scale-95 sm:-right-5 sm:h-11 sm:w-11"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}

      <div
        key={safeStart}
        className="lux-stagger grid grid-cols-2 gap-3.5 sm:grid-cols-3 sm:gap-6 lg:grid-cols-4"
      >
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
        <div className="mt-5 flex flex-wrap items-center justify-center gap-0.5">
          {items.map((item, idx) => (
            <button
              key={item.productId}
              type="button"
              aria-label={`Xem sản phẩm gợi ý số ${idx + 1}`}
              aria-current={idx === safeStart ? 'true' : undefined}
              onClick={() => setStartIndex(idx)}
              className="inline-flex h-6 min-w-[24px] items-center justify-center px-1"
            >
              <span
                aria-hidden="true"
                className={`block h-1.5 transition-all ${
                  idx === safeStart ? 'w-6 bg-ink' : 'w-2 bg-border hover:bg-muted'
                }`}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function BrandBannerSlider({ slides }) {
  const [activeIndex, setActiveIndex] = useState(0);

  const total = slides.length;
  const safeIndex = total > 0 ? activeIndex % total : 0;
  const goPrev = () => setActiveIndex((idx) => (idx - 1 + total) % total);
  const goNext = () => setActiveIndex((idx) => (idx + 1) % total);

  if (total === 0) return null;
  const current = slides[safeIndex];

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Banner thương hiệu thời trang tại LUCID"
      className="relative mt-16 flex w-full items-center justify-center overflow-hidden bg-[#0A0A0A] text-canvas md:aspect-video"
    >
      {/* Pure solid black 16:9 backdrop when brand has no banner image; 16:9 cropped banner image when provided */}
      {current.img ? (
        <div className="absolute inset-0 overflow-hidden">
          <img
            key={current.id}
            src={optimizeImageUrl(current.img, { width: 1920, quality: 84 })}
            onError={handleOptimizedImageError(current.img)}
            alt={`Banner thương hiệu ${current.title} tại LUCID`}
            loading="lazy"
            decoding="async"
            className="lux-ken-burns lux-modal-backdrop h-full w-full object-cover object-center opacity-50"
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
            className="absolute top-1/2 left-3 z-20 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center border border-canvas/35 bg-black/40 text-canvas backdrop-blur-sm transition-all duration-200 hover:scale-105 hover:border-bronze hover:bg-black/70 hover:text-bronze active:scale-95 sm:left-6"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={goNext}
            aria-label="Banner thương hiệu tiếp theo"
            className="absolute top-1/2 right-3 z-20 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center border border-canvas/35 bg-black/40 text-canvas backdrop-blur-sm transition-all duration-200 hover:scale-105 hover:border-bronze hover:bg-black/70 hover:text-bronze active:scale-95 sm:right-6"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </>
      )}

      <div className="relative z-10 mx-auto flex h-full w-full max-w-7xl flex-col items-center justify-center px-14 py-12 text-center sm:px-20 lg:py-14">
        <div key={current.id} className="lux-hero-copy flex flex-col items-center">
          <p className="text-[11px] font-medium tracking-[0.28em] text-bronze uppercase">
            {current.eyebrow}
          </p>
          <h2 className="mt-2.5 flex min-h-[3.25rem] max-w-2xl items-center justify-center font-serif text-4xl font-semibold text-canvas sm:min-h-[3.75rem] sm:text-5xl lg:min-h-[4.25rem] lg:text-6xl">
            {current.title}
          </h2>
          <p className="mt-3 flex min-h-[3.25rem] max-w-xl items-center justify-center text-sm leading-relaxed text-neutral-200 sm:min-h-[3.5rem] sm:text-base">
            <span className="line-clamp-2">{current.description}</span>
          </p>

          <div className="mt-6 flex flex-wrap justify-center gap-3">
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
        </div>

        <div className="mt-8 flex w-full max-w-4xl flex-wrap items-center justify-center gap-2">
          {slides.map((slide, idx) => {
            const active = idx === safeIndex;
            return (
              <button
                key={slide.id}
                type="button"
                aria-label={`Xem banner ${slide.label}`}
                aria-current={active ? 'true' : undefined}
                onClick={() => setActiveIndex(idx)}
                className={`shrink-0 cursor-pointer border px-2.5 py-1 text-[10px] font-medium tracking-[0.12em] uppercase transition-all duration-200 hover:-translate-y-0.5 active:scale-95 sm:px-3 sm:py-1.5 sm:text-[11px] ${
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
        api.get('/products/featured', { query: { limit: 12 } }),
        api.get('/flash-sales'),
        api.get('/products/recommended').catch(() => ({ data: [] })),
        api.get('/banners').catch(() => ({ data: [] })),
      ]);
      setCategories(catRes?.data || []);
      setBrands(brRes?.data || []);
      setHeroBanners(bannerRes?.data || []);
      setProducts(prodRes?.data || []);
      setSuggestedProducts(recRes?.data || []);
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

  const handleWishlist = useCallback(
    async (productId) => {
      if (!isAuthenticated || !isCustomer) {
        toast.info('Vui lòng đăng nhập bằng tài khoản khách hàng để lưu sản phẩm yêu thích.');
        return;
      }
      try {
        const added = await toggleWishlist(productId);
        toast.success(
          added ? 'Đã thêm vào danh sách yêu thích.' : 'Đã bỏ khỏi danh sách yêu thích.'
        );
      } catch (err) {
        toast.error(err.message);
      }
    },
    [isAuthenticated, isCustomer, toggleWishlist, toast]
  );

  const suggestionItems = useMemo(() => {
    if (suggestedProducts.length > 0) return suggestedProducts.slice(0, 15);
    const withImages = products.filter((p) => p.primaryImageUrl);
    return (withImages.length >= 4 ? withImages : products).slice(0, 12);
  }, [suggestedProducts, products]);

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
      primaryCta: {
        label: `Khám phá ${b.name}`,
        to: `/products?brand=${encodeURIComponent(b.slug)}`,
      },
      secondaryCta: { label: 'Tất cả thương hiệu', to: '/brands' },
      img: b.bannerImageUrl || null,
    }));
  }, [brands]);

  const visibleCategories = showAllCategories ? categories : categories.slice(0, 15);

  return (
    <div>
      {/* 1. Admin-Managed Landscape Hero Cover Banner Carousel (or Black & Gold Luxury Backdrop) */}
      <HeroBannerSlider banners={heroBanners} loading={loading} />

      {/* 2. "Gợi ý cho bạn" — 15-Product Carousel (Admin / Promotion Staff Curated) */}
      <Reveal
        as="section"
        aria-labelledby="suggestions-heading"
        className="mx-auto max-w-7xl px-4 pt-14 sm:px-6 sm:pt-16 lg:px-8"
      >
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
          <div>
            <p className="text-[11px] font-medium tracking-[0.24em] text-bronze-text uppercase">
              For You
            </p>
            <h2
              id="suggestions-heading"
              className="mt-1.5 font-serif text-3xl font-semibold text-ink sm:text-4xl"
            >
              Gợi ý cho bạn
            </h2>
          </div>
          <Link
            to="/products"
            className="text-xs font-medium tracking-wider text-ink uppercase hover:text-bronze-text"
          >
            Xem tất cả →
          </Link>
        </div>

        <div className="mt-8">
          {loading ? (
            <div>
              <ProductGridSkeleton
                count={4}
                gridClassName="grid grid-cols-2 gap-3.5 sm:grid-cols-3 sm:gap-6 lg:grid-cols-4"
              />
              <div className="mt-5 h-6" aria-hidden="true" />
            </div>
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
      </Reveal>

      {/* 3. All Categories Quick Navigation Strip (with CLS-safe skeleton while loading) */}
      {loading ? (
        <section aria-hidden="true" className="mx-auto max-w-7xl px-4 pt-14 sm:px-6 lg:px-8">
          <div className="border-b border-border pb-4">
            <div className="lux-shimmer h-3 w-28" />
            <div className="lux-shimmer mt-2 h-8 w-64" />
          </div>
          <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-5">
            {Array.from({ length: 15 }).map((_, idx) => (
              <div key={idx} className="lux-shimmer h-[48px] w-full border border-border-subtle" />
            ))}
          </div>
          <div className="mt-5 h-10" />
        </section>
      ) : (
        categories.length > 0 && (
          <Reveal as="section" className="mx-auto max-w-7xl px-4 pt-14 sm:px-6 lg:px-8">
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border pb-4">
              <div>
                <p className="text-[11px] font-medium tracking-[0.2em] text-bronze-text uppercase">
                  Danh mục ({categories.length})
                </p>
                <h2 className="mt-1 font-serif text-2xl font-semibold text-ink sm:text-3xl">
                  Mua sắm theo phân loại
                </h2>
              </div>
              <Link
                to="/products"
                className="text-xs font-medium tracking-wider text-ink uppercase hover:text-bronze-text"
              >
                Xem tất cả →
              </Link>
            </div>
            <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-5">
              {visibleCategories.map((cat) => (
                <Link
                  key={cat.categoryId}
                  to={`/products?category=${encodeURIComponent(cat.slug)}`}
                  className="lux-card-lift group relative flex min-h-[48px] items-center justify-between overflow-hidden border border-border bg-canvas px-3.5 py-3 transition-colors hover:border-bronze hover:bg-cream/55 sm:px-4 sm:py-3.5"
                >
                  <span className="truncate text-xs font-medium text-ink sm:text-sm">
                    {cat.name}
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-muted transition-transform duration-200 group-hover:translate-x-1 group-hover:text-bronze-text" />
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] origin-left scale-x-0 bg-bronze transition-transform duration-300 group-hover:scale-x-100"
                  />
                </Link>
              ))}
            </div>
            {categories.length > 15 && (
              <div className="mt-5 text-center">
                <button
                  type="button"
                  onClick={() => setShowAllCategories((v) => !v)}
                  className="cursor-pointer border border-border bg-canvas px-5 py-2.5 text-xs font-medium tracking-wider text-ink uppercase transition-all duration-200 hover:border-ink hover:bg-cream active:scale-[0.98]"
                >
                  {showAllCategories
                    ? 'Thu gọn danh mục'
                    : `Xem toàn bộ ${categories.length} danh mục`}
                </button>
              </div>
            )}
          </Reveal>
        )
      )}

      {/* 4. Multi-Brand Editorial Banner Slider (with CLS-safe dark placeholder while loading) */}
      {loading ? (
        <section
          aria-hidden="true"
          className="mt-16 min-h-[380px] w-full bg-[#0A0A0A] md:aspect-video"
        />
      ) : (
        <BrandBannerSlider slides={brandSlides} />
      )}

      {/* 5. Active Flash Sale Strip (Dedicated flash_sales table, stackable with Vouchers) */}
      {flashSales.length > 0 && (
        <Reveal as="section" className="mx-auto max-w-7xl px-4 pt-16 sm:px-6 lg:px-8">
          <div className="border border-ink bg-ink p-5 text-cream sm:p-8">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="inline-flex items-center gap-1.5 text-[11px] font-medium tracking-[0.2em] text-bronze uppercase">
                  <Zap className="h-3.5 w-3.5" />
                  Đang diễn ra • Cộng dồn được với mã Voucher
                </p>
                <h2 className="mt-1 font-serif text-3xl font-semibold text-canvas">
                  Flash Sale Giới Hạn
                </h2>
              </div>
              <ButtonLink to="/flash-sale" variant="bronze" size="sm">
                Xem tất cả suất ưu đãi
              </ButtonLink>
            </div>

            <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {flashSales.slice(0, 4).map((fs) => {
                const price = computeFlashSalePrice(fs);
                const limit = fs.quantityLimit ?? fs.quantity_limit;
                const used = Number(fs.quantityUsed ?? fs.quantity_used ?? 0);
                return (
                  <Link
                    key={`${fs.flashSaleId || fs.promotionId || 'fs'}-${fs.productId || fs.variantId}`}
                    to={`/products/${fs.slug || fs.productSlug || fs.product_slug}`}
                    className="group flex flex-col justify-between border border-white/15 bg-white/5 p-4 transition-all duration-300 hover:-translate-y-0.5 hover:border-bronze hover:bg-white/[0.08]"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[10px] tracking-widest text-bronze uppercase">
                          {fs.brandName || fs.sku}
                        </p>
                        <span className="bg-bronze px-1.5 py-0.5 text-[10px] font-semibold text-ink">
                          {price.discountLabel}
                        </span>
                      </div>
                      <h3 className="mt-1.5 line-clamp-2 font-serif text-lg font-medium text-canvas">
                        {fs.productName || fs.product_name}
                      </h3>
                    </div>
                    <div className="mt-4 space-y-1">
                      <div className="flex items-baseline gap-2.5 tabular-nums">
                        <span className="text-base font-semibold text-bronze">
                          {formatVnd(price.final)}
                        </span>
                        <span className="text-xs text-neutral-400 line-through">
                          {formatVnd(price.original)}
                        </span>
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
        </Reveal>
      )}

      {/* 6. Featured Products (12 curated items) */}
      <Reveal as="section" className="mx-auto max-w-7xl px-4 pt-16 sm:px-6 lg:px-8">
        <div className="flex items-end justify-between border-b border-border pb-4">
          <div>
            <p className="text-[11px] font-medium tracking-[0.2em] text-bronze-text uppercase">
              Tuyển chọn mới nhất
            </p>
            <h2 className="mt-1 font-serif text-3xl font-semibold text-ink">Thiết kế nổi bật</h2>
          </div>
          <Link
            to="/products"
            className="text-xs font-medium tracking-wider text-ink uppercase hover:text-bronze-text"
          >
            Xem bộ sưu tập →
          </Link>
        </div>

        <div className="mt-8">
          {loading ? (
            <ProductGridSkeleton count={12} />
          ) : error ? (
            <ErrorState message={error} onRetry={loadData} />
          ) : products.length === 0 ? (
            <EmptyState
              title="Chưa có sản phẩm nổi bật"
              description="Vui lòng quay lại sau khi danh mục được cập nhật."
            />
          ) : (
            <div className="grid grid-cols-2 gap-3.5 sm:gap-6 lg:grid-cols-4">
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
      </Reveal>

      {/* 7. Multi-Brand Partners */}
      {brands.length > 0 && (
        <Reveal as="section" className="mx-auto max-w-7xl px-4 pt-16 sm:px-6 lg:px-8">
          <div className="border-t border-border pt-12">
            <div className="text-center">
              <p className="text-[11px] font-medium tracking-[0.22em] text-bronze-text uppercase">
                Thương hiệu tại LUCID
              </p>
              <h2 className="mt-1 font-serif text-2xl font-semibold text-ink sm:text-3xl">
                {brands.length} Thương hiệu Thời trang &amp; Thể thao
              </h2>
            </div>
            <div className="mt-8 grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3 lg:grid-cols-8">
              {(showAllBrands ? brands : brands.slice(0, 16)).map((brand) => (
                <Link
                  key={brand.brandId}
                  to={`/products?brand=${encodeURIComponent(brand.slug)}`}
                  className="lux-card-lift group relative flex h-16 items-center justify-center overflow-hidden border border-border bg-cream/35 px-3 text-center font-serif text-sm font-semibold tracking-[0.1em] text-ink transition-colors hover:border-bronze hover:bg-canvas hover:text-bronze-text"
                >
                  <span className="truncate">{brand.name}</span>
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 bottom-0 h-[1.5px] origin-left scale-x-0 bg-bronze transition-transform duration-300 group-hover:scale-x-100"
                  />
                </Link>
              ))}
            </div>
            {brands.length > 16 && (
              <div className="mt-5 flex flex-wrap items-center justify-center gap-4 text-center">
                <button
                  type="button"
                  onClick={() => setShowAllBrands((v) => !v)}
                  className="cursor-pointer border border-border bg-canvas px-4 py-2.5 text-xs font-medium tracking-wider text-ink uppercase transition-all duration-200 hover:border-ink hover:bg-cream active:scale-[0.98]"
                >
                  {showAllBrands
                    ? 'Thu gọn danh sách thương hiệu'
                    : `Hiện toàn bộ ${brands.length} thương hiệu`}
                </button>
                <Link
                  to="/brands"
                  className="text-xs font-medium tracking-wider text-bronze-text uppercase hover:underline"
                >
                  Trang thương hiệu →
                </Link>
              </div>
            )}
          </div>
        </Reveal>
      )}

      {/* 8. Service Philosophy Strip */}
      <Reveal as="section" className="mt-16 border-y border-border bg-cream/40">
        <div className="mx-auto grid max-w-7xl grid-cols-1 divide-y divide-border px-4 sm:grid-cols-3 sm:divide-x sm:divide-y-0 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3.5 py-6 sm:px-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-bronze/40 bg-canvas text-bronze-text">
              <Truck className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xs font-semibold tracking-wider text-ink uppercase">
                Giao hàng tiêu chuẩn 30.000 ₫
              </p>
              <p className="text-xs text-muted-strong">
                Miễn phí vận chuyển cho đơn từ 1.500.000 ₫
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3.5 py-6 sm:px-6">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-bronze/40 bg-canvas text-bronze-text">
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xs font-semibold tracking-wider text-ink uppercase">
                Thanh toán COD minh bạch
              </p>
              <p className="text-xs text-muted-strong">
                Kiểm tra đơn và thanh toán tiền mặt khi nhận hàng
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3.5 py-6 sm:px-6">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-bronze/40 bg-canvas text-bronze-text">
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-xs font-semibold tracking-wider text-ink uppercase">
                Đổi trả linh hoạt 07 ngày
              </p>
              <p className="text-xs text-muted-strong">
                Hỗ trợ đổi kích cỡ hoặc hoàn tiền nhanh chóng
              </p>
            </div>
          </div>
        </div>
      </Reveal>
    </div>
  );
}
