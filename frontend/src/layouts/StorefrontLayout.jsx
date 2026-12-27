import { Suspense, useEffect, useRef, useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Search,
  Heart,
  ShoppingBag,
  User,
  Menu,
  ShieldCheck,
  LogOut,
  Zap,
  Gem,
} from 'lucide-react';
import { api } from '../services/apiClient.js';
import { useAuth } from '../contexts/AuthContext.jsx';
import { useCart } from '../contexts/CartContext.jsx';
import { Drawer, LoadingSkeleton } from '../components/ui/UIKit.jsx';

const HEADER_TIER_META = {
  MEMBER: {
    label: 'Thành viên',
    dotClass: 'bg-neutral-400',
    textClass: 'text-muted-strong',
  },
  SILVER: {
    label: 'Bạc',
    dotClass: 'bg-slate-400 ring-1 ring-slate-300',
    textClass: 'text-slate-600',
  },
  GOLD: {
    label: 'Vàng',
    dotClass: 'bg-amber-500 ring-1 ring-amber-300',
    textClass: 'text-amber-800',
  },
  DIAMOND: {
    label: 'Kim cương',
    diamond: true,
    badgeClass: 'bg-ink text-bronze px-1.5 py-[2px]',
  },
};

function HeaderTierTag({ tier }) {
  if (!tier) return null;
  const code = String(tier.code || 'MEMBER').toUpperCase();
  const meta = HEADER_TIER_META[code] || HEADER_TIER_META.MEMBER;
  const label = tier.name || meta.label;
  if (meta.diamond) {
    return (
      <span
        className={`mt-0.5 inline-flex items-center gap-1 whitespace-nowrap text-[9px] leading-none font-semibold tracking-[0.16em] uppercase ${meta.badgeClass}`}
      >
        <Gem className="h-2.5 w-2.5 shrink-0 text-bronze" aria-hidden="true" />
        {label}
      </span>
    );
  }
  return (
    <span
      className={`mt-0.5 inline-flex items-center gap-1 whitespace-nowrap text-[10px] leading-none font-medium tracking-[0.14em] uppercase ${meta.textClass}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${meta.dotClass}`} aria-hidden="true" />
      {label}
    </span>
  );
}

const NAV_LINKS = [
  { key: 'home', to: '/', label: 'Trang chủ' },
  { key: 'collection', to: '/products', label: 'Bộ sưu tập' },
  { key: 'women', to: '/products?gender=WOMEN', label: 'Nữ' },
  { key: 'men', to: '/products?gender=MEN', label: 'Nam' },
  { key: 'brands', to: '/brands', label: 'Thương hiệu' },
  { key: 'flash-sale', to: '/flash-sale', label: 'Flash Sale', accent: true },
];

function isNavItemActive(item, location) {
  const { pathname, search } = location;
  const params = new URLSearchParams(search);
  const gender = (params.get('gender') || '').toUpperCase();

  switch (item.key) {
    case 'home':
      return pathname === '/';
    case 'women':
      return pathname === '/products' && gender === 'WOMEN';
    case 'men':
      return pathname === '/products' && gender === 'MEN';
    case 'collection':
      return (
        (pathname === '/products' && gender !== 'WOMEN' && gender !== 'MEN') ||
        pathname.startsWith('/products/')
      );
    case 'brands':
      return pathname === '/brands' || pathname.startsWith('/brands/');
    case 'flash-sale':
      return pathname === '/flash-sale';
    default:
      return false;
  }
}

export function StorefrontLayout() {
  const { user, isAuthenticated, isStaff, isCustomer, logout } = useAuth();
  const { cartCount, wishlistCount } = useCart();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [liveTier, setLiveTier] = useState(null);
  const [scrolled, setScrolled] = useState(false);
  const searchButtonRef = useRef(null);
  const searchBoxRef = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    if (!searchOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setSearchOpen(false);
        searchButtonRef.current?.focus();
      }
    };
    const onPointerDown = (e) => {
      if (
        searchBoxRef.current &&
        !searchBoxRef.current.contains(e.target) &&
        !searchButtonRef.current?.contains(e.target)
      ) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [searchOpen]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const topRouteKey = location.pathname.split('/')[1] || 'home';

  const userId = user?.userId || user?.user_id || null;

  useEffect(() => {
    if (!isAuthenticated || !isCustomer || !userId) {
      setLiveTier(null);
      return undefined;
    }
    let cancelled = false;
    const fetchTier = () => {
      api
        .get('/membership/me')
        .then((res) => {
          if (!cancelled && res?.tier) {
            setLiveTier({ code: res.tier.code, name: res.tier.name });
          }
        })
        .catch(() => {});
    };
    fetchTier();
    window.addEventListener('focus', fetchTier);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', fetchTier);
    };
  }, [isAuthenticated, isCustomer, userId]);

  const activeTier = isCustomer
    ? liveTier || user?.membershipTier || { code: 'MEMBER', name: 'Thành viên' }
    : null;

  const handleSearch = (e) => {
    e.preventDefault();
    const q = searchQuery.trim();
    setSearchOpen(false);
    setMobileMenuOpen(false);
    navigate(q ? `/products?search=${encodeURIComponent(q)}` : '/products');
  };

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      <a
        href="#storefront-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:border focus:border-ink focus:bg-canvas focus:px-4 focus:py-2.5 focus:text-xs focus:font-medium focus:text-ink"
      >
        Đến nội dung chính
      </a>
      {/* Main Sticky Header */}
      <header
        className={`sticky top-0 z-40 border-b transition-all duration-300 ${
          scrolled
            ? 'border-border/90 bg-canvas/94 shadow-[0_8px_28px_-22px_rgba(17,17,17,0.3)] backdrop-blur-md'
            : 'border-border bg-canvas/98 backdrop-blur-sm'
        }`}
      >
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:h-20 lg:px-8">
          {/* Left: Mobile toggle + Desktop nav */}
          <div className="flex items-center gap-4 lg:gap-6">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Mở menu điều hướng"
              className="flex h-10 w-10 items-center justify-center text-ink lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <nav
              aria-label="Điều hướng chính"
              className="hidden h-full items-center gap-5 lg:flex xl:gap-6"
            >
              {NAV_LINKS.map((item) => {
                const active = isNavItemActive(item, location);
                return (
                  <Link
                    key={item.key}
                    to={item.to}
                    aria-current={active ? 'page' : undefined}
                    className={`group relative inline-flex items-center gap-1 py-2 text-xs tracking-[0.12em] uppercase transition-colors duration-200 ${
                      active
                        ? item.accent
                          ? 'font-semibold text-bronze-text'
                          : 'font-semibold text-ink'
                        : item.accent
                          ? 'font-medium text-bronze-text hover:text-ink'
                          : 'font-medium text-ink/80 hover:text-ink'
                    }`}
                  >
                    {item.accent && <Zap className="h-3.5 w-3.5" aria-hidden="true" />}
                    <span>{item.label}</span>
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute right-0 bottom-0 left-0 h-[1.5px] origin-center transition-transform duration-200 ease-out ${
                        item.accent ? 'bg-bronze-text' : 'bg-ink'
                      } ${active ? 'scale-x-100 opacity-100' : 'scale-x-0 opacity-60 group-hover:scale-x-100'}`}
                    />
                  </Link>
                );
              })}
            </nav>
          </div>

          {/* Center: Editorial Wordmark */}
          <Link
            to="/"
            className="shrink-0 font-serif text-2xl font-semibold tracking-[0.34em] text-ink transition-opacity duration-200 hover:opacity-80 sm:text-3xl"
            aria-label="LUCID Trang chủ"
          >
            LUCID
          </Link>

          {/* Right: Utility Icons */}
          <div className="flex shrink-0 items-center gap-0.5 sm:gap-2">
            <button
              ref={searchButtonRef}
              type="button"
              onClick={() => setSearchOpen((v) => !v)}
              aria-label="Tìm kiếm sản phẩm"
              aria-expanded={searchOpen}
              className="flex h-10 w-10 cursor-pointer items-center justify-center text-ink transition-all duration-200 hover:text-bronze-text active:scale-95"
            >
              <Search className="h-[18px] w-[18px]" />
            </button>

            {isStaff && (
              <Link
                to="/admin"
                className="hidden items-center gap-1.5 border border-ink px-3 py-1.5 text-[11px] font-medium tracking-wider text-ink uppercase transition-all duration-200 hover:bg-ink hover:text-canvas active:scale-[0.98] sm:inline-flex"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Quản trị
              </Link>
            )}

            {(!isAuthenticated || isCustomer) && (
              <>
                <Link
                  to="/wishlist"
                  aria-label="Danh sách yêu thích"
                  className="relative flex h-10 w-10 items-center justify-center text-ink transition-all duration-200 hover:text-bronze-text active:scale-95"
                >
                  <Heart className="h-[18px] w-[18px]" />
                  {wishlistCount > 0 && (
                    <span
                      key={wishlistCount}
                      className="lux-badge-pop absolute top-1.5 right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-bronze-text px-1 text-[10px] font-medium text-canvas"
                    >
                      {wishlistCount}
                    </span>
                  )}
                </Link>

                <Link
                  to="/cart"
                  aria-label="Giỏ hàng"
                  className="relative flex h-10 w-10 items-center justify-center text-ink transition-all duration-200 hover:text-bronze-text active:scale-95"
                >
                  <ShoppingBag className="h-[18px] w-[18px]" />
                  {cartCount > 0 && (
                    <span
                      key={cartCount}
                      className="lux-badge-pop absolute top-1.5 right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-ink px-1 text-[10px] font-medium text-canvas"
                    >
                      {cartCount}
                    </span>
                  )}
                </Link>
              </>
            )}

            {isAuthenticated ? (
              <div className="flex items-center gap-1">
                <Link
                  to={isCustomer ? '/account' : '/admin'}
                  aria-label="Tài khoản của tôi"
                  className="group flex min-h-[40px] items-center gap-2 px-2 py-1 text-ink transition-colors hover:text-bronze-text"
                >
                  <User className="h-[18px] w-[18px] shrink-0" aria-hidden="true" />
                  <span className="hidden flex-col items-start md:flex">
                    <span className="whitespace-nowrap text-xs leading-tight font-medium text-ink transition-colors group-hover:text-bronze-text">
                      {user?.fullName || user?.full_name}
                    </span>
                    {isCustomer && <HeaderTierTag tier={activeTier} />}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  aria-label="Đăng xuất"
                  className="hidden h-10 w-9 shrink-0 items-center justify-center text-muted hover:text-ink sm:flex"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <Link
                to="/login"
                aria-label="Đăng nhập"
                className="flex h-10 items-center gap-1.5 px-2.5 text-xs font-medium tracking-wider text-ink uppercase hover:text-bronze-text"
              >
                <User className="h-[18px] w-[18px]" aria-hidden="true" />
                <span className="hidden sm:inline">Đăng nhập</span>
              </Link>
            )}
          </div>
        </div>

        {/* Expandable Search Bar */}
        {searchOpen && (
          <div
            ref={searchBoxRef}
            className="lux-search-drop border-t border-border bg-cream/75 px-4 py-3.5 backdrop-blur-sm"
          >
            <form onSubmit={handleSearch} className="mx-auto flex max-w-2xl items-center gap-2">
              <label htmlFor="header-search-input" className="sr-only">
                Tìm kiếm sản phẩm
              </label>
              <input
                id="header-search-input"
                type="search"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm kiếm áo sơ mi, áo khoác, thương hiệu..."
                className="min-h-[42px] flex-1 border border-border bg-canvas px-4 text-sm text-ink placeholder:text-muted transition-colors duration-200 focus:border-ink focus:outline-none"
              />
              <button
                type="submit"
                className="min-h-[42px] cursor-pointer bg-ink px-5 text-xs font-medium tracking-widest text-canvas uppercase transition-all duration-200 hover:bg-neutral-800 active:scale-[0.98]"
              >
                Tìm
              </button>
            </form>
          </div>
        )}
      </header>

      {/* Mobile Drawer */}
      <Drawer
        open={mobileMenuOpen}
        onClose={() => setMobileMenuOpen(false)}
        title="LUCID"
        className="lg:hidden"
      >
        <nav aria-label="Menu di động" className="flex flex-col gap-1 p-6">
          {NAV_LINKS.map((item) => {
            const active = isNavItemActive(item, location);
            return (
              <Link
                key={item.key}
                to={item.to}
                aria-current={active ? 'page' : undefined}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center justify-between border-l-2 py-3 pl-3 text-sm tracking-[0.12em] uppercase transition-colors ${
                  active
                    ? item.accent
                      ? 'border-bronze-text font-semibold text-bronze-text'
                      : 'border-ink font-semibold text-ink'
                    : 'border-transparent font-medium text-ink/80 hover:border-border hover:text-bronze-text'
                }`}
              >
                <span className="inline-flex items-center gap-1.5">
                  {item.accent && <Zap className="h-3.5 w-3.5" aria-hidden="true" />}
                  {item.label}
                </span>
              </Link>
            );
          })}
          <div className="my-3 border-t border-border" />
          {isStaff && (
            <Link
              to="/admin"
              onClick={() => setMobileMenuOpen(false)}
              className="py-3 text-sm font-medium tracking-wider text-bronze-text uppercase"
            >
              Khu vực Quản trị (Admin)
            </Link>
          )}
          {isAuthenticated ? (
            <>
              <div className="mb-2 border-b border-border pb-3">
                <p className="text-sm font-semibold text-ink">
                  {user?.fullName || user?.full_name}
                </p>
                {isCustomer && (
                  <div className="mt-1">
                    <HeaderTierTag tier={activeTier} />
                  </div>
                )}
              </div>
              {isCustomer && (
                <Link
                  to="/account"
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-3 text-sm text-ink"
                >
                  Tài khoản &amp; Đơn hàng
                </Link>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleLogout();
                }}
                className="py-3 text-left text-sm text-red-700"
              >
                Đăng xuất
              </button>
            </>
          ) : (
            <Link
              to="/login"
              onClick={() => setMobileMenuOpen(false)}
              className="py-3 text-sm font-medium text-ink"
            >
              Đăng nhập / Đăng ký
            </Link>
          )}
        </nav>
      </Drawer>

      {/* Page Content */}
      <main id="storefront-main" tabIndex={-1} className="flex-1 outline-none">
        <div key={topRouteKey} className="lux-page-enter">
          <Suspense
            fallback={
              <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
                <LoadingSkeleton rows={6} />
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </div>
      </main>

      {/* Editorial Luxury Dark Footer */}
      <footer className="mt-20 border-t border-bronze/35 bg-ink text-cream">
        <div className="mx-auto grid max-w-7xl grid-cols-2 gap-x-6 gap-y-10 px-4 pt-14 pb-12 sm:px-6 lg:grid-cols-4 lg:gap-10 lg:px-8 lg:pt-16">
          <div className="col-span-2 space-y-4 lg:col-span-1">
            <p className="text-[11px] font-medium tracking-[0.22em] text-bronze uppercase">
              Maison &amp; Curation
            </p>
            <p className="text-sm leading-relaxed text-neutral-300">
              Không gian thời trang nam nữ đa thương hiệu theo tinh thần tối giản đương đại. Tuyển
              chọn thiết kế tinh xảo từ các nhà mốt và thương hiệu thể thao hàng đầu.
            </p>
          </div>

          <div>
            <h3 className="font-sans text-[11px] font-semibold tracking-[0.2em] text-neutral-400 uppercase">
              Khám phá
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm text-neutral-300">
              <li>
                <Link to="/products" className="transition-colors hover:text-canvas">
                  Tất cả sản phẩm
                </Link>
              </li>
              <li>
                <Link to="/products?gender=WOMEN" className="transition-colors hover:text-canvas">
                  Thời trang Nữ
                </Link>
              </li>
              <li>
                <Link to="/products?gender=MEN" className="transition-colors hover:text-canvas">
                  Thời trang Nam
                </Link>
              </li>
              <li>
                <Link to="/flash-sale" className="transition-colors hover:text-canvas">
                  Chương trình Flash Sale
                </Link>
              </li>
              <li>
                <Link to="/brands" className="transition-colors hover:text-canvas">
                  Thương hiệu đối tác
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="font-sans text-[11px] font-semibold tracking-[0.2em] text-neutral-400 uppercase">
              Dịch vụ khách hàng
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm text-neutral-300">
              <li>Thanh toán khi nhận hàng (COD)</li>
              <li>Phí giao hàng tiêu chuẩn: 30.000 ₫</li>
              <li>Đổi trả linh hoạt trong 07 ngày</li>
              <li>
                <Link to="/account/orders" className="transition-colors hover:text-canvas">
                  Tra cứu đơn hàng
                </Link>
              </li>
            </ul>
          </div>

          <div className="col-span-2 lg:col-span-1">
            <h3 className="font-sans text-[11px] font-semibold tracking-[0.2em] text-neutral-400 uppercase">
              Boutique &amp; Liên hệ
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm text-neutral-300">
              <li>ĐC: 22/115/1 Bùi Xương Trạch, Khương Đình, Hà Nội</li>
              <li>Mở cửa: 24/7</li>
              <li>
                Email:{' '}
                <a
                  href="mailto:lam75dcht21338@st.utt.edu.vn"
                  className="transition-colors hover:text-canvas"
                >
                  lam75dcht21338@st.utt.edu.vn
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mx-auto max-w-7xl border-t border-white/10 px-4 py-6 sm:px-6 lg:px-8">
          <div className="flex flex-col items-center justify-between gap-2 text-center text-xs text-neutral-400 sm:flex-row sm:text-left">
            <span>© {new Date().getFullYear()} LUCID Fashion. All rights reserved.</span>
            <span>Hình ảnh &amp; dữ liệu minh họa sử dụng cho phiên bản trình diễn.</span>
          </div>
        </div>

        {/* Monumental Editorial Wordmark */}
        <div className="overflow-hidden border-t border-white/10 px-4 py-8 text-center sm:py-10">
          <span
            aria-hidden="true"
            className="block select-none font-serif text-[clamp(3.25rem,13vw,9.5rem)] leading-none font-semibold tracking-[0.42em] text-cream/95 uppercase"
          >
            LUCID
          </span>
        </div>
      </footer>
    </div>
  );
}
