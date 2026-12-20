import { useRef, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  ArchiveRestore, PanelLeft, LayoutDashboard,
  Package,
  FolderTree,
  Award,
  Crown,
  Layers,
  Warehouse,
  ArrowDownToLine,
  ArrowUpFromLine,
  ClipboardCheck,
  Truck,
  ShoppingCart,
  RotateCcw,
  Percent,
  Ticket,
  Zap,
  Sparkles,
  Image as ImageIcon,
  Users,
  UserCog,
  MessageSquare,
  BarChart3,
  Store,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.jsx';
import { ROLE_LABELS } from '../utils/format.js';
import { Drawer } from '../components/ui/UIKit.jsx';

const ADMIN_NAV_GROUPS = [
  {
    title: 'Tổng quan',
    items: [
      {
        to: '/admin',
        label: 'Bảng điều khiển',
        icon: LayoutDashboard,
        end: true,
        roles: ['ADMIN', 'WAREHOUSE_STAFF', 'ORDER_STAFF', 'PROMOTION_STAFF'],
      },
      {
        to: '/admin/reports',
        label: 'Trung tâm Báo cáo',
        icon: BarChart3,
        roles: ['ADMIN', 'WAREHOUSE_STAFF', 'ORDER_STAFF', 'PROMOTION_STAFF'],
      },
    ],
  },
  {
    title: 'Đơn hàng & Đổi trả',
    items: [
      {
        to: '/admin/orders',
        label: 'Quản lý Đơn hàng',
        icon: ShoppingCart,
        roles: ['ADMIN', 'ORDER_STAFF', 'WAREHOUSE_STAFF'],
      },
      {
        to: '/admin/returns',
        label: 'Đổi trả & Hoàn tiền',
        icon: RotateCcw,
        roles: ['ADMIN', 'ORDER_STAFF', 'WAREHOUSE_STAFF'],
      },
    ],
  },
  {
    title: 'Kho & Tồn kho',
    items: [
      { to: '/admin/inventory', label: 'Tồn kho & Biến động', icon: Warehouse, roles: ['ADMIN', 'WAREHOUSE_STAFF'] },
      { to: '/admin/stock-receipts', label: 'Phiếu nhập kho', icon: ArrowDownToLine, roles: ['ADMIN', 'WAREHOUSE_STAFF'] },
      { to: '/admin/stock-issues', label: 'Phiếu xuất kho', icon: ArrowUpFromLine, roles: ['ADMIN', 'WAREHOUSE_STAFF'] },
      { to: '/admin/stock-checks', label: 'Kiểm kê kho', icon: ClipboardCheck, roles: ['ADMIN', 'WAREHOUSE_STAFF'] },
      { to: '/admin/suppliers', label: 'Nhà cung cấp', icon: Truck, roles: ['ADMIN', 'WAREHOUSE_STAFF'] },
    ],
  },
  {
    title: 'Khuyến mãi',
    items: [
      { to: '/admin/flash-sales', label: 'Flash Sale', icon: Zap, roles: ['ADMIN', 'PROMOTION_STAFF'] },
      { to: '/admin/promotions', label: 'Chương trình KM', icon: Percent, roles: ['ADMIN', 'PROMOTION_STAFF'] },
      { to: '/admin/vouchers', label: 'Mã Voucher', icon: Ticket, roles: ['ADMIN', 'PROMOTION_STAFF'] },
      { to: '/admin/suggestions', label: 'Gợi ý cho bạn', icon: Sparkles, roles: ['ADMIN', 'PROMOTION_STAFF'] },
    ],
  },
  {
    title: 'Danh mục & Sản phẩm',
    items: [
      { to: '/admin/banners', label: 'Ảnh bìa trang chủ', icon: ImageIcon, roles: ['ADMIN'] },
      { to: '/admin/products', label: 'Sản phẩm', icon: Package, roles: ['ADMIN'] },
      { to: '/admin/variants', label: 'Biến thể & SKU', icon: Layers, roles: ['ADMIN'] },
      { to: '/admin/categories', label: 'Danh mục', icon: FolderTree, roles: ['ADMIN'] },
      { to: '/admin/brands', label: 'Thương hiệu', icon: Award, roles: ['ADMIN'] },
      { to: '/admin/reviews', label: 'Kiểm duyệt Đánh giá', icon: MessageSquare, roles: ['ADMIN'] },
    ],
  },
  {
    title: 'Quản lý dữ liệu',
    items: [{ to: '/admin/recycle-bin', label: 'Thùng rác & Khôi phục', icon: ArchiveRestore, roles: ['ADMIN', 'WAREHOUSE_STAFF', 'PROMOTION_STAFF'] }],
  },
  {
    title: 'Người dùng & Phân quyền',
    items: [
      { to: '/admin/customers', label: 'Khách hàng', icon: Users, roles: ['ADMIN'] },
      { to: '/admin/membership', label: 'Hạng thành viên', icon: Crown, roles: ['ADMIN'] },
      { to: '/admin/staff', label: 'Nhân viên & Vai trò', icon: UserCog, roles: ['ADMIN'] },
    ],
  },
];

function SidebarContent({ groups, onNavigate, compact = false }) {
  return (
    <div className="flex h-full flex-col bg-ink text-cream">
      <div className="flex h-16 items-center justify-between border-b border-white/10 px-5">
        <Link to="/admin" onClick={onNavigate} className="font-serif text-xl font-semibold tracking-[0.28em]">
          {compact ? 'L' : 'LUCID'} <span className={compact ? 'sr-only' : "font-sans text-[10px] font-normal tracking-widest text-bronze uppercase"}>QUẢN TRỊ</span>
        </Link>
      </div>

      <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5" aria-label="Menu quản trị">
        {groups.map((group) => (
          <div key={group.title}>
            <p className={compact ? 'sr-only' : "px-3 text-[10px] font-semibold tracking-[0.18em] text-neutral-400 uppercase"}>
              {group.title}
            </p>
            <ul className="mt-2 space-y-0.5">
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <li key={item.to}>
                    <NavLink
                      title={compact ? item.label : undefined}
                      to={item.to}
                      end={item.end}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        `flex items-center gap-3 px-3 py-2.5 text-xs font-medium transition-colors ${
                          isActive
                            ? 'bg-bronze/20 text-cream border-l-2 border-bronze'
                            : 'text-neutral-300 hover:bg-white/5 hover:text-canvas'
                        }`
                      }
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span className={compact ? 'sr-only' : ''}>{item.label}</span>
                    </NavLink>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className={compact ? 'border-t border-white/10 p-2' : 'space-y-1 border-t border-white/10 p-4'}>
        <Link
          title="Hồ sơ và đổi mật khẩu"
          to="/admin/profile"
          onClick={onNavigate}
          className="flex items-center gap-2.5 px-3 py-2 text-xs text-neutral-300 transition-colors hover:text-canvas"
        >
          <UserCog className="h-4 w-4" />
          <span className={compact ? 'sr-only' : ''}>Hồ sơ &amp; Đổi mật khẩu</span>
        </Link>
        <Link
          title="Về cửa hàng"
          to="/"
          className="flex items-center gap-2.5 px-3 py-2 text-xs text-neutral-300 transition-colors hover:text-canvas"
        >
          <Store className="h-4 w-4" />
          <span className={compact ? 'sr-only' : ''}>Về cửa hàng</span>
        </Link>
      </div>
    </div>
  );
}

export function AdminLayout() {
  const { user, roles, hasRole, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const menuButtonRef = useRef(null);
  const navigate = useNavigate();
  const [compact, setCompact] = useState(() => localStorage.getItem('lucid.sidebar.compact') === 'true');

  const visibleGroups = ADMIN_NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((item) => hasRole(...item.roles)),
  })).filter((g) => g.items.length > 0);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="admin-shell flex min-h-screen bg-cream/50 text-ink">
      <a href="#admin-main" className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:bg-canvas focus:p-4">Đến nội dung chính</a>
      {/* Desktop Sidebar */}
      <aside id="desktop-menu" className={`hidden shrink-0 lg:block ${compact ? 'w-[72px]' : 'w-64'}`}>
        <div className="sticky top-0 h-screen">
          <SidebarContent groups={visibleGroups} compact={compact} />
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      <Drawer
        open={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        returnFocusTo={menuButtonRef}
        className="w-64 max-w-[85vw] bg-ink text-cream lg:hidden"
      >
        <div className="relative h-full">
          <SidebarContent groups={visibleGroups} onNavigate={() => setSidebarOpen(false)} />
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            aria-label="Đóng menu quản trị"
            className="absolute top-3.5 right-3 flex h-9 w-9 items-center justify-center text-cream"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      </Drawer>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between border-b border-border bg-canvas px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              aria-expanded={!compact} aria-controls="desktop-menu"
              aria-label={compact ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
              className="hidden h-10 w-10 items-center justify-center border border-border hover:bg-cream lg:flex"
              onClick={() => { localStorage.setItem('lucid.sidebar.compact', String(!compact)); setCompact(!compact); }}
            ><PanelLeft size={18} aria-hidden="true" /></button>
            <button
              ref={menuButtonRef}
              type="button"
              aria-expanded={sidebarOpen}
              onClick={() => setSidebarOpen(true)}
              aria-label="Mở menu quản trị"
              className="flex h-10 w-10 items-center justify-center text-ink lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex flex-wrap items-center gap-1.5">
              {roles.map((r) => (
                <span
                  key={r}
                  className="border border-bronze/50 bg-cream px-2 py-0.5 text-[10px] font-medium tracking-wider text-bronze-text uppercase"
                >
                  {ROLE_LABELS[r] || r}
                </span>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="hidden text-right sm:block">
              <p className="text-xs font-medium text-ink">{user?.fullName || user?.full_name}</p>
              <p className="text-[11px] text-muted-strong">{user?.email}</p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Đăng xuất"
              className="inline-flex min-h-[38px] items-center gap-1.5 border border-border px-3 text-xs font-medium text-ink hover:border-ink"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Đăng xuất</span>
            </button>
          </div>
        </header>

        <main id="admin-main" tabIndex={-1} className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
