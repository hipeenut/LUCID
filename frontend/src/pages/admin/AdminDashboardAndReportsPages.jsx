import { dateRangeError } from '../../../../shared/dateRange.js';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight } from 'lucide-react';
import { api } from '../../services/apiClient.js';
import { useAuth } from '../../contexts/AuthContext.jsx';
import {
  Button,
  ButtonLink,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  Pagination,
  Select,
  StatusBadge,
} from '../../components/ui/UIKit.jsx';
import {
  formatDate,
  formatDateTime,
  formatVnd,
  formatVndExact,
  PROMO_TYPE_LABELS,
} from '../../utils/format.js';

const ProfitBarChart = lazy(() =>
  import('../../components/admin/ProfitBarChart.jsx').then((m) => ({ default: m.ProfitBarChart }))
);
const OrderStatusDonut = lazy(() =>
  import('../../components/admin/ProfitBarChart.jsx').then((m) => ({ default: m.OrderStatusDonut }))
);

function KpiCard({ label, value, subtext, accent = false }) {
  return (
    <div
      className={`lux-card-lift lux-editorial-shadow border bg-canvas p-5 text-ink sm:p-6 ${
        accent
          ? 'border-[#DFD5C3] border-t-2 border-t-bronze bg-gradient-to-b from-[#FCFBF7] to-canvas'
          : 'border-[#ECE9E2]'
      }`}
    >
      <p
        className={`text-[11px] font-semibold tracking-[0.16em] uppercase ${
          accent ? 'text-bronze-text' : 'text-muted-strong'
        }`}
      >
        {label}
      </p>
      <p className="mt-2.5 font-serif text-3xl font-semibold tracking-tight text-ink tabular-nums">
        {value}
      </p>
      {subtext && <p className="mt-1.5 text-xs text-muted-strong">{subtext}</p>}
    </div>
  );
}

// ==================== AD-01: ROLE-SCOPED DASHBOARD ====================
export function AdminDashboardPage() {
  const { hasRole } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get('/admin/dashboard');
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  if (loading) return <LoadingSkeleton rows={6} />;
  if (error || !data) return <ErrorState message={error} onRetry={load} />;

  const profitSeries = (data.profit?.series || []).map((row) => ({
    month: row.report_month,
    revenue: Number(row.net_merchandise_revenue),
    cogs: Number(row.net_cogs),
    grossCogs: Number(row.gross_cogs || row.net_cogs),
    reversedCogs: Number(row.reversed_cogs || 0),
    profit: Number(row.gross_profit),
  }));

  const totalOrders = (data.orderStatus || []).reduce(
    (acc, s) => acc + Number(s.order_count || 0),
    0
  );
  const pendingOrders =
    (data.orderStatus || []).find((s) => s.status === 'PENDING')?.order_count || 0;

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <p className="text-[11px] font-medium tracking-[0.2em] text-bronze-text uppercase">
            Vận hành thời gian thực
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold text-ink">Bảng điều khiển LUCID</h1>
        </div>
        <ButtonLink to="/admin/reports" variant="secondary" size="sm">
          Mở Trung tâm Báo cáo
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </ButtonLink>
      </div>

      {/* Role-scoped KPI cards */}
      <div className="lux-stagger grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {hasRole('ADMIN') && data.revenue && (
          <>
            <KpiCard
              accent
              label="Doanh thu hàng thuần"
              value={formatVnd(data.revenue.summary.netMerchandiseRevenue)}
              subtext={`${data.revenue.summary.orderCount} đơn đã ghi nhận COD`}
            />
            <KpiCard
              label="Lợi nhuận gộp"
              value={formatVnd(data.profit?.summary?.grossProfit || 0)}
              subtext={`Giá vốn ròng: ${formatVnd(data.profit?.summary?.netCogs || 0)}`}
            />
          </>
        )}

        {data.orderStatus && (
          <KpiCard
            label="Tổng đơn hàng"
            value={String(totalOrders)}
            subtext={`${pendingOrders} đơn đang chờ xác nhận`}
          />
        )}

        {data.inventory && (
          <KpiCard
            label="Giá trị tồn kho"
            value={formatVnd(data.inventory.summary.total_inventory_value)}
            subtext={`${data.inventory.summary.total_on_hand} SP • ${data.inventory.summary.low_stock_count} SKU sắp hết`}
          />
        )}

        {data.promotions && !hasRole('ADMIN') && (
          <KpiCard
            label="Chương trình khuyến mãi"
            value={String(data.promotions.length)}
            subtext="Theo dõi hiệu quả các chương trình đang hoạt động"
          />
        )}
      </div>

      {/* Revenue & Profit Executive Chart (ADMIN) */}
      {hasRole('ADMIN') && profitSeries.length > 0 && (
        <section className="lux-editorial-shadow border border-[#ECE9E2] bg-canvas p-5 sm:p-6">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-3 border-b border-[#EFECE6] pb-4">
            <div>
              <p className="text-[11px] font-semibold tracking-[0.16em] text-bronze-text uppercase">
                Phân tích tài chính điều hành • UTC+7
              </p>
              <h2 className="mt-1 font-serif text-2xl font-semibold text-ink">
                Doanh thu thuần — Giá vốn — Lợi nhuận gộp
              </h2>
            </div>
            <Link
              to="/admin/reports"
              className="text-xs font-medium text-bronze-text hover:underline"
            >
              Xem báo cáo chi tiết →
            </Link>
          </div>
          <Suspense fallback={<LoadingSkeleton rows={5} />}>
            <ProfitBarChart
              data={profitSeries}
              revenueSummary={data.revenue?.summary}
              profitSummary={data.profit?.summary}
            />
          </Suspense>
        </section>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Order Status Breakdown */}
        {data.orderStatus && (
          <section className="lux-editorial-shadow border border-[#ECE9E2] bg-canvas p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-serif text-2xl font-semibold text-ink">Trạng thái đơn hàng</h2>
              <Link
                to="/admin/orders"
                className="shrink-0 whitespace-nowrap text-xs font-medium text-bronze-text hover:underline"
              >
                Xem đơn hàng →
              </Link>
            </div>
            {data.pendingQueue?.summary && (
              <p className="mt-2 text-xs text-muted-strong tabular-nums">
                Hàng đợi PENDING: <strong>{data.pendingQueue.summary.totalPendingOrders}</strong>{' '}
                đơn từ <strong>{data.pendingQueue.summary.customersWithPending}</strong> khách
                {data.pendingQueue.summary.customersAtLimit > 0 && (
                  <span className="ml-1 font-semibold text-red-700">
                    ({data.pendingQueue.summary.customersAtLimit} khách đạt trần 5/5)
                  </span>
                )}
              </p>
            )}
            {data.orderStatus.length === 0 ? (
              <p className="mt-4 text-sm text-muted-strong">Chưa có đơn hàng nào trong hệ thống.</p>
            ) : (
              <div className="mt-5 flex flex-col items-center gap-6 sm:flex-row sm:items-start">
                <Suspense fallback={<div className="h-36 w-36 shrink-0" />}>
                  <OrderStatusDonut rows={data.orderStatus} totalOrders={totalOrders} />
                </Suspense>
                <div className="w-full flex-1 divide-y divide-border">
                  {data.orderStatus.map((row) => {
                    const share =
                      totalOrders > 0
                        ? Math.round((Number(row.order_count || 0) / totalOrders) * 100)
                        : 0;
                    return (
                      <div key={row.status} className="space-y-1.5 py-2.5 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <StatusBadge status={row.status} />
                          <div className="text-right tabular-nums">
                            <span className="font-semibold text-ink">{row.order_count} đơn</span>
                            <span className="ml-2 text-xs text-muted-strong">({share}%)</span>
                            <span className="ml-3 text-xs text-muted-strong">
                              {formatVnd(row.total_amount)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        )}

        {/* Membership Tier Breakdown (ADMIN) */}
        {hasRole('ADMIN') && data.membership?.tiers && (
          <section className="lux-editorial-shadow border border-[#ECE9E2] bg-canvas p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-serif text-2xl font-semibold text-ink">
                Phân bổ hạng thành viên
              </h2>
              <Link
                to="/admin/membership"
                className="shrink-0 whitespace-nowrap text-xs font-medium text-bronze-text hover:underline"
              >
                Quản lý hạng →
              </Link>
            </div>
            <div className="mt-4 divide-y divide-border">
              {(() => {
                const maxSpend = Math.max(
                  ...data.membership.tiers.map((t) => Number(t.total_net_spend || 0)),
                  1
                );
                return data.membership.tiers.map((tier) => {
                  const spendPct = Math.round((Number(tier.total_net_spend || 0) / maxSpend) * 100);
                  return (
                    <div key={tier.tier_code} className="space-y-1.5 py-3 text-sm">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                        <div className="min-w-0">
                          <span className="font-medium text-ink">{tier.tier_name}</span>
                          <span className="ml-2 whitespace-nowrap text-xs text-muted-strong">
                            (trần {formatVndExact(tier.order_value_limit)})
                          </span>
                        </div>
                        <div className="shrink-0 whitespace-nowrap text-right tabular-nums">
                          <span className="font-semibold text-ink">
                            {tier.customer_count} khách
                          </span>
                          <span className="ml-2.5 text-xs text-muted-strong">
                            {formatVndExact(tier.total_net_spend)}
                          </span>
                        </div>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden bg-[#F2EFE9]">
                        <div
                          className="h-full bg-[#B49B72] transition-all duration-500"
                          style={{
                            width: `${Number(tier.total_net_spend || 0) > 0 ? Math.max(4, spendPct) : 0}%`,
                          }}
                        />
                      </div>
                    </div>
                  );
                });
              })()}
            </div>
          </section>
        )}

        {/* Low Stock Alert */}
        {data.inventory && (
          <section className="lux-editorial-shadow border border-[#ECE9E2] bg-canvas p-5 sm:p-6">
            <div className="flex items-center justify-between gap-2">
              <h2 className="inline-flex items-center gap-2 font-serif text-2xl font-semibold text-ink">
                <AlertTriangle className="h-5 w-5 shrink-0 text-amber-700" />
                Cảnh báo sắp hết hàng ({data.inventory.summary.low_stock_count})
              </h2>
              <Link
                to="/admin/inventory"
                className="shrink-0 whitespace-nowrap text-xs font-medium text-bronze-text hover:underline"
              >
                Quản lý kho →
              </Link>
            </div>
            {data.inventory.lowStock.length === 0 ? (
              <p className="mt-4 text-sm text-muted-strong">
                Toàn bộ SKU đang có tồn khả dụng trên ngưỡng cảnh báo.
              </p>
            ) : (
              <div className="mt-4 divide-y divide-border">
                {data.inventory.lowStock.map((item) => (
                  <div
                    key={item.variant_id}
                    className="flex items-center justify-between py-2.5 text-sm"
                  >
                    <div>
                      <p className="font-medium text-ink">{item.product_name}</p>
                      <p className="font-mono text-xs text-muted-strong">
                        {item.sku} • {item.color_name}/{item.size_code}
                      </p>
                    </div>
                    <span className="font-semibold text-red-700 tabular-nums">
                      Còn {item.quantity_available} (ngưỡng {item.low_stock_threshold})
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {data?.promotions && (
          <section className="lux-editorial-shadow border border-[#ECE9E2] bg-canvas p-5 sm:p-6 lg:col-span-2">
            <div className="flex items-center justify-between">
              <h2 className="font-serif text-xl font-semibold text-ink">
                Hiệu suất Khuyến mãi đang theo dõi ({data.promotions.length})
              </h2>
              <Link
                to="/admin/promotions"
                className="text-xs font-medium text-bronze-text hover:underline"
              >
                Quản lý khuyến mãi →
              </Link>
            </div>
            {data.promotions.length === 0 ? (
              <p className="mt-4 text-sm text-muted-strong">Chưa có chương trình khuyến mãi nào.</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[600px] text-left text-xs">
                  <thead className="border-b border-border bg-cream/60 uppercase">
                    <tr>
                      <th className="px-3 py-2.5">Chương trình</th>
                      <th className="px-3 py-2.5">Loại</th>
                      <th className="px-3 py-2.5">Trạng thái</th>
                      <th className="px-3 py-2.5 text-right">Lượt dùng</th>
                      <th className="px-3 py-2.5 text-right">Tổng giảm</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular-nums">
                    {data.promotions.map((p) => (
                      <tr key={p.promotion_id}>
                        <td data-label="Chương trình" className="px-3 py-2.5 font-medium">
                          {p.name}
                        </td>
                        <td data-label="Loại" className="px-3 py-2.5">
                          {PROMO_TYPE_LABELS[p.type] || p.type}
                        </td>
                        <td data-label="Trạng thái" className="px-3 py-2.5">
                          <StatusBadge status={p.status} />
                        </td>
                        <td data-label="Lượt dùng" className="px-3 py-2.5 text-right">
                          {p.active_usage_count}
                          {p.usage_limit ? ` / ${p.usage_limit}` : ''}
                        </td>
                        <td
                          data-label="Tổng giảm"
                          className="px-3 py-2.5 text-right text-bronze-text"
                        >
                          {formatVnd(p.total_discount_amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

// ==================== AD-17: REPORTS CENTER (9 TABS BY RBAC) ====================
const REPORT_TAB_DEFS = [
  { key: 'revenue', label: 'Doanh thu', roles: ['ADMIN'] },
  { key: 'profit', label: 'Lợi nhuận & Giá vốn', roles: ['ADMIN'] },
  { key: 'best-sellers', label: 'Bán chạy', roles: ['ADMIN'] },
  { key: 'inventory', label: 'Tồn kho & Định giá', roles: ['ADMIN', 'WAREHOUSE_STAFF'] },
  { key: 'customers', label: 'Khách hàng', roles: ['ADMIN'] },
  { key: 'membership', label: 'Hạng thành viên', roles: ['ADMIN'] },
  { key: 'promotions', label: 'Khuyến mãi', roles: ['ADMIN', 'PROMOTION_STAFF'] },
  { key: 'order-status', label: 'Trạng thái đơn', roles: ['ADMIN', 'ORDER_STAFF'] },
  { key: 'pending-orders', label: 'Đơn chờ xác nhận', roles: ['ADMIN', 'ORDER_STAFF'] },
];
const DATE_FILTER_TABS = new Set([
  'revenue',
  'profit',
  'best-sellers',
  'customers',
  'promotions',
  'order-status',
]);

export function AdminReportsPage() {
  const { hasRole } = useAuth();

  const availableTabs = useMemo(
    () => REPORT_TAB_DEFS.filter((t) => hasRole(...t.roles)),
    [hasRole]
  );

  const [tab, setTab] = useState(availableTabs[0]?.key || 'inventory');
  const [granularity, setGranularity] = useState('day');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [custPage, setCustPage] = useState(1);
  const [custTier, setCustTier] = useState('');
  const [reportState, setReportState] = useState({ tab: null, data: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const reqSeqRef = useRef(0);

  const reportData = reportState.tab === tab ? reportState.data : null;

  useEffect(() => {
    if (availableTabs.length > 0 && !availableTabs.some((t) => t.key === tab)) {
      setTab(availableTabs[0].key);
    }
  }, [availableTabs, tab]);

  const handleSelectTab = (nextTab) => {
    if (nextTab === tab) return;
    setLoading(true);
    setError(null);
    setReportState({ tab: null, data: null });
    setTab(nextTab);
  };

  const loadReport = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setReportState({ tab: null, data: null });
    setError(null);
    try {
      const usesDate = DATE_FILTER_TABS.has(tab);
      if (usesDate) {
        const rangeError = dateRangeError(from, to);
        if (rangeError) throw new Error(rangeError);
      }
      const query = {};
      if (usesDate && from) query.from = from;
      if (usesDate && to) query.to = to;
      if (tab === 'revenue') query.granularity = granularity;
      if (tab === 'customers') {
        query.page = custPage;
        query.limit = 20;
        if (custTier) query.tier = custTier;
      }
      const res = await api.get(`/admin/reports/${tab}`, { query });
      if (seq !== reqSeqRef.current) return;
      setReportState({ tab, data: res });
    } catch (err) {
      if (seq !== reqSeqRef.current) return;
      setError(err.message);
    } finally {
      if (seq === reqSeqRef.current) setLoading(false);
    }
  }, [tab, granularity, from, to, custPage, custTier]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  return (
    <div className="space-y-6">
      <div className="border-b border-border pb-4">
        <p className="text-[11px] font-medium tracking-[0.2em] text-bronze-text uppercase">
          Báo cáo kinh doanh • Múi giờ Việt Nam (UTC+7)
        </p>
        <h1 className="mt-1 font-serif text-3xl font-semibold text-ink">
          Trung tâm Báo cáo &amp; Thống kê
        </h1>
      </div>

      {/* Role-scoped Tabs */}
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
        {availableTabs.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => handleSelectTab(t.key)}
            className={`shrink-0 cursor-pointer border px-4 py-2 text-xs transition-all duration-200 active:scale-[0.98] ${
              tab === t.key
                ? 'border-[#DFD5C3] border-b-2 border-b-bronze bg-canvas font-semibold text-ink shadow-[0_6px_16px_-14px_rgba(17,17,17,0.22)]'
                : 'border-[#ECE9E2] bg-canvas font-medium text-[#555048] hover:border-bronze/60 hover:bg-[#FAF8F4] hover:text-ink'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Date Filters where applicable */}
      {DATE_FILTER_TABS.has(tab) && (
        <div className="flex flex-wrap items-end gap-3 border border-border bg-canvas p-4">
          {tab === 'revenue' && (
            <div className="w-40">
              <Select
                label="Kỳ gộp"
                value={granularity}
                onChange={(e) => setGranularity(e.target.value)}
              >
                <option value="day">Theo ngày</option>
                <option value="month">Theo tháng</option>
                <option value="year">Theo năm</option>
              </Select>
            </div>
          )}
          {tab === 'customers' && (
            <div className="w-44">
              <Select
                label="Lọc theo hạng"
                value={custTier}
                onChange={(e) => {
                  setCustTier(e.target.value);
                  setCustPage(1);
                }}
              >
                <option value="">Tất cả hạng</option>
                <option value="MEMBER">Thành viên</option>
                <option value="SILVER">Bạc</option>
                <option value="GOLD">Vàng</option>
                <option value="DIAMOND">Kim cương</option>
              </Select>
            </div>
          )}
          <div className="w-44">
            <Input
              label="Từ ngày"
              type="date"
              value={from}
              onChange={(e) => {
                setFrom(e.target.value);
                setCustPage(1);
              }}
            />
          </div>
          <div className="w-44">
            <Input
              label="Đến ngày"
              type="date"
              value={to}
              onChange={(e) => {
                setTo(e.target.value);
                setCustPage(1);
              }}
            />
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              setFrom('');
              setTo('');
              setCustTier('');
              setCustPage(1);
            }}
          >
            Đặt lại
          </Button>
        </div>
      )}

      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={loadReport} />
      ) : !reportData ? null : (
        <div className="space-y-6">
          {/* REVENUE TAB */}
          {tab === 'revenue' && reportData.summary && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard
                  accent
                  label="Doanh thu hàng thuần"
                  value={formatVnd(reportData.summary.netMerchandiseRevenue)}
                />
                <KpiCard
                  label="Doanh thu hàng gộp"
                  value={formatVnd(reportData.summary.grossMerchandiseRevenue)}
                />
                <KpiCard
                  label="Hoàn tiền hàng"
                  value={formatVnd(reportData.summary.merchandiseRefunded)}
                />
                <KpiCard
                  label="Phí vận chuyển ròng"
                  value={formatVnd(reportData.summary.netShippingRevenue)}
                />
              </div>
              <div className="overflow-x-auto border border-border bg-canvas">
                {(reportData.series || []).length === 0 ? (
                  <div className="p-6">
                    <EmptyState title="Chưa có dữ liệu doanh thu trong kỳ đã chọn" />
                  </div>
                ) : (
                  <table className="w-full min-w-[700px] text-left text-xs">
                    <thead className="border-b border-border bg-cream/60 uppercase">
                      <tr>
                        <th className="px-4 py-3">Kỳ</th>
                        <th className="px-4 py-3 text-right">Số đơn</th>
                        <th className="px-4 py-3 text-right">Hàng gộp</th>
                        <th className="px-4 py-3 text-right">Hoàn tiền hàng</th>
                        <th className="px-4 py-3 text-right">Doanh thu thuần</th>
                        <th className="px-4 py-3 text-right">Ship ròng</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border tabular-nums">
                      {(reportData.series || []).map((r, i) => (
                        <tr key={i}>
                          <td data-label="Kỳ" className="px-4 py-3 font-medium">
                            {r.report_year || r.report_month || formatDate(r.report_date)}
                          </td>
                          <td data-label="Số đơn" className="px-4 py-3 text-right">
                            {r.order_count}
                          </td>
                          <td data-label="Hàng gộp" className="px-4 py-3 text-right">
                            {formatVnd(r.gross_merchandise_revenue)}
                          </td>
                          <td
                            data-label="Hoàn tiền hàng"
                            className="px-4 py-3 text-right text-red-700"
                          >
                            {formatVnd(r.merchandise_refunded)}
                          </td>
                          <td
                            data-label="Doanh thu thuần"
                            className="px-4 py-3 text-right font-semibold"
                          >
                            {formatVnd(r.net_merchandise_revenue)}
                          </td>
                          <td data-label="Ship ròng" className="px-4 py-3 text-right">
                            {formatVnd(r.net_shipping_revenue)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}

          {/* PROFIT TAB */}
          {tab === 'profit' && reportData.summary && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard
                  accent
                  label="Lợi nhuận gộp"
                  value={formatVnd(reportData.summary.grossProfit)}
                />
                <KpiCard
                  label="Doanh thu hàng thuần"
                  value={formatVnd(reportData.summary.netMerchandiseRevenue)}
                />
                <KpiCard label="Giá vốn xuất bán" value={formatVnd(reportData.summary.grossCogs)} />
                <KpiCard
                  label="Hoàn nhập giá vốn"
                  value={formatVnd(reportData.summary.reversedCogs)}
                />
              </div>
              {(reportData.series || []).length > 0 && (
                <section className="border border-[#ECE9E2] bg-canvas p-5 sm:p-6">
                  <Suspense fallback={<LoadingSkeleton rows={4} />}>
                    <ProfitBarChart
                      data={(reportData.series || []).map((row) => ({
                        month: row.report_month,
                        revenue: Number(row.net_merchandise_revenue),
                        cogs: Number(row.net_cogs),
                        grossCogs: Number(row.gross_cogs || row.net_cogs),
                        reversedCogs: Number(row.reversed_cogs || 0),
                        profit: Number(row.gross_profit),
                      }))}
                      profitSummary={reportData.summary}
                    />
                  </Suspense>
                </section>
              )}
              <div className="overflow-x-auto border border-border bg-canvas">
                {(reportData.series || []).length === 0 ? (
                  <div className="p-6">
                    <EmptyState title="Chưa có dữ liệu lợi nhuận & giá vốn trong kỳ đã chọn" />
                  </div>
                ) : (
                  <table className="w-full min-w-[700px] text-left text-xs">
                    <thead className="border-b border-border bg-cream/60 uppercase">
                      <tr>
                        <th className="px-4 py-3">Tháng</th>
                        <th className="px-4 py-3 text-right">Doanh thu thuần</th>
                        <th className="px-4 py-3 text-right">Giá vốn xuất</th>
                        <th className="px-4 py-3 text-right">Hoàn giá vốn</th>
                        <th className="px-4 py-3 text-right">Giá vốn ròng</th>
                        <th className="px-4 py-3 text-right">Lợi nhuận gộp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border tabular-nums">
                      {(reportData.series || []).map((r, idx) => (
                        <tr key={r.report_month || idx}>
                          <td data-label="Tháng" className="px-4 py-3 font-medium">
                            {r.report_month}
                          </td>
                          <td data-label="Doanh thu thuần" className="px-4 py-3 text-right">
                            {formatVnd(r.net_merchandise_revenue)}
                          </td>
                          <td data-label="Giá vốn xuất" className="px-4 py-3 text-right">
                            {formatVnd(r.gross_cogs)}
                          </td>
                          <td
                            data-label="Hoàn giá vốn"
                            className="px-4 py-3 text-right text-emerald-800"
                          >
                            {formatVnd(r.reversed_cogs)}
                          </td>
                          <td data-label="Giá vốn ròng" className="px-4 py-3 text-right">
                            {formatVnd(r.net_cogs)}
                          </td>
                          <td
                            data-label="Lợi nhuận gộp"
                            className="px-4 py-3 text-right font-semibold"
                          >
                            {formatVnd(r.gross_profit)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}

          {/* BEST SELLERS TAB */}
          {tab === 'best-sellers' && (
            <div className="overflow-x-auto border border-border bg-canvas">
              {(reportData.data || []).length === 0 ? (
                <div className="p-6">
                  <EmptyState title="Chưa có dữ liệu bán hàng hoàn tất" />
                </div>
              ) : (
                <table className="w-full min-w-[640px] text-left text-xs">
                  <thead className="border-b border-border bg-cream/60 uppercase">
                    <tr>
                      <th className="px-4 py-3">SKU</th>
                      <th className="px-4 py-3">Sản phẩm</th>
                      <th className="px-4 py-3 text-right">SL bán ròng</th>
                      <th className="px-4 py-3 text-right">SL quà tặng</th>
                      <th className="px-4 py-3 text-right">Doanh số ròng</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular-nums">
                    {reportData.data.map((r, idx) => (
                      <tr key={r.variant_id || `${r.sku}-${idx}`}>
                        <td data-label="SKU" className="px-4 py-3 font-mono">
                          {r.sku}
                        </td>
                        <td data-label="Sản phẩm" className="px-4 py-3 font-medium">
                          {r.product_name}
                        </td>
                        <td data-label="SL bán ròng" className="px-4 py-3 text-right font-semibold">
                          {r.net_sold_qty}
                        </td>
                        <td
                          data-label="SL quà tặng"
                          className="px-4 py-3 text-right text-bronze-text"
                        >
                          {r.gift_qty}
                        </td>
                        <td
                          data-label="Doanh số ròng"
                          className="px-4 py-3 text-right font-semibold"
                        >
                          {formatVnd(r.net_sales_amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* INVENTORY TAB */}
          {tab === 'inventory' && reportData.summary && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard
                  accent
                  label="Tổng giá trị tồn kho"
                  value={formatVnd(reportData.summary.total_inventory_value)}
                />
                <KpiCard
                  label="Tổng tồn thực tế"
                  value={String(reportData.summary.total_on_hand)}
                  subtext={`${reportData.summary.total_skus} SKU`}
                />
                <KpiCard
                  label="Đang giữ cho đơn"
                  value={String(reportData.summary.total_reserved)}
                />
                <KpiCard
                  label="SKU dưới ngưỡng"
                  value={String(reportData.summary.low_stock_count)}
                />
              </div>
              <div className="overflow-x-auto border border-border bg-canvas">
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead className="border-b border-border bg-cream/60 uppercase">
                    <tr>
                      <th className="px-4 py-3">SKU</th>
                      <th className="px-4 py-3">Sản phẩm</th>
                      <th className="px-4 py-3 text-right">Tồn thực</th>
                      <th className="px-4 py-3 text-right">Đang giữ</th>
                      <th className="px-4 py-3 text-right">Khả dụng</th>
                      <th className="px-4 py-3 text-right">Giá vốn BQ</th>
                      <th className="px-4 py-3 text-right">Giá trị tồn</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular-nums">
                    {(reportData.topValuation || []).map((r) => (
                      <tr key={r.variant_id}>
                        <td data-label="SKU" className="px-4 py-3 font-mono">
                          {r.sku}
                        </td>
                        <td data-label="Sản phẩm" className="px-4 py-3">
                          {r.product_name} ({r.color_name}/{r.size_code})
                        </td>
                        <td data-label="Tồn thực" className="px-4 py-3 text-right">
                          {r.quantity_on_hand}
                        </td>
                        <td data-label="Đang giữ" className="px-4 py-3 text-right">
                          {r.quantity_reserved}
                        </td>
                        <td data-label="Khả dụng" className="px-4 py-3 text-right font-semibold">
                          {r.quantity_available}
                        </td>
                        <td data-label="Giá vốn BQ" className="px-4 py-3 text-right">
                          {formatVnd(r.average_cost)}
                        </td>
                        <td data-label="Giá trị tồn" className="px-4 py-3 text-right font-semibold">
                          {formatVnd(r.inventory_value)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* CUSTOMERS TAB */}
          {tab === 'customers' && (
            <>
              <div className="overflow-x-auto border border-border bg-canvas">
                {(reportData.data || []).length === 0 ? (
                  <div className="p-6">
                    <EmptyState title="Chưa có dữ liệu thống kê khách hàng trong kỳ đã chọn" />
                  </div>
                ) : (
                  <table className="w-full min-w-[640px] text-left text-xs">
                    <thead className="border-b border-border bg-cream/60 uppercase">
                      <tr>
                        <th className="px-4 py-3">Khách hàng</th>
                        <th className="px-4 py-3">Email</th>
                        <th className="px-4 py-3">Hạng</th>
                        <th className="px-4 py-3 text-right">Đơn hoàn tất</th>
                        <th className="px-4 py-3 text-right">Đơn chờ</th>
                        <th className="px-4 py-3 text-right">Chi tiêu thuần</th>
                        <th className="px-4 py-3">Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border tabular-nums">
                      {(reportData.data || []).map((c) => (
                        <tr key={c.user_id}>
                          <td data-label="Khách hàng" className="px-4 py-3 font-medium">
                            {c.full_name}
                          </td>
                          <td data-label="Email" className="px-4 py-3">
                            {c.email}
                          </td>
                          <td data-label="Hạng" className="px-4 py-3 font-medium">
                            {c.tier_name || 'Thành viên'}
                          </td>
                          <td data-label="Đơn hoàn tất" className="px-4 py-3 text-right">
                            {c.completed_order_count}
                          </td>
                          <td data-label="Đơn chờ" className="px-4 py-3 text-right">
                            {c.pending_order_count ?? 0}
                          </td>
                          <td
                            data-label="Chi tiêu thuần"
                            className="px-4 py-3 text-right font-semibold"
                          >
                            {formatVndExact(c.net_spend)}
                          </td>
                          <td data-label="Trạng thái" className="px-4 py-3">
                            <StatusBadge status={c.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              <Pagination pagination={reportData.pagination} onPageChange={setCustPage} />
            </>
          )}

          {/* PROMOTIONS TAB */}
          {tab === 'promotions' && (
            <div className="overflow-x-auto border border-border bg-canvas">
              {(reportData.data || []).length === 0 ? (
                <div className="p-6">
                  <EmptyState title="Chưa có dữ liệu hiệu suất khuyến mãi trong kỳ đã chọn" />
                </div>
              ) : (
                <table className="w-full min-w-[740px] text-left text-xs">
                  <thead className="border-b border-border bg-cream/60 uppercase">
                    <tr>
                      <th className="px-4 py-3">Chương trình</th>
                      <th className="px-4 py-3">Loại</th>
                      <th className="px-4 py-3">Trạng thái</th>
                      <th className="px-4 py-3 text-right">Lượt dùng</th>
                      <th className="px-4 py-3 text-right">Tổng tiền giảm</th>
                      <th className="px-4 py-3 text-right">Doanh thu liên quan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular-nums">
                    {(reportData.data || []).map((p) => (
                      <tr key={p.promotion_id}>
                        <td data-label="Chương trình" className="px-4 py-3 font-medium">
                          {p.name}
                        </td>
                        <td data-label="Loại" className="px-4 py-3">
                          {PROMO_TYPE_LABELS[p.type] || p.type}
                        </td>
                        <td data-label="Trạng thái" className="px-4 py-3">
                          <StatusBadge status={p.status} />
                        </td>
                        <td data-label="Lượt dùng" className="px-4 py-3 text-right">
                          {p.active_usage_count}
                          {p.usage_limit ? ` / ${p.usage_limit}` : ''}
                        </td>
                        <td
                          data-label="Tổng tiền giảm"
                          className="px-4 py-3 text-right text-bronze-text"
                        >
                          {formatVnd(p.total_discount_amount)}
                        </td>
                        <td
                          data-label="Doanh thu liên quan"
                          className="px-4 py-3 text-right font-semibold"
                        >
                          {formatVnd(p.related_merchandise_revenue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* MEMBERSHIP TAB */}
          {tab === 'membership' && reportData.summary && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard
                  accent
                  label="Tổng chi tiêu tích lũy"
                  value={formatVndExact(reportData.summary.totalNetSpend)}
                />
                <KpiCard
                  label="Tổng khách hàng"
                  value={String(reportData.summary.totalCustomers)}
                />
                <KpiCard
                  label="Đơn COD hoàn thành"
                  value={String(reportData.summary.totalCompletedOrders)}
                />
                <KpiCard
                  label="Đơn đang chờ xác nhận"
                  value={String(reportData.summary.totalPendingOrders)}
                />
              </div>
              <div className="overflow-x-auto border border-border bg-canvas">
                <table className="w-full min-w-[740px] text-left text-xs">
                  <thead className="border-b border-border bg-cream/60 uppercase">
                    <tr>
                      <th className="px-4 py-3">Hạng thành viên</th>
                      <th className="px-4 py-3 text-right">Ngưỡng chi tiêu</th>
                      <th className="px-4 py-3 text-right">Hạn mức đơn</th>
                      <th className="px-4 py-3 text-right">Số khách</th>
                      <th className="px-4 py-3 text-right">Tổng chi tiêu ròng</th>
                      <th className="px-4 py-3 text-right">TB / khách</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular-nums">
                    {(reportData.tiers || []).map((t) => (
                      <tr key={t.tier_code}>
                        <td data-label="Hạng thành viên" className="px-4 py-3 font-medium">
                          {t.tier_name} ({t.tier_code})
                        </td>
                        <td data-label="Ngưỡng chi tiêu" className="px-4 py-3 text-right">
                          {formatVndExact(t.minimum_spend)}
                        </td>
                        <td data-label="Hạn mức đơn" className="px-4 py-3 text-right">
                          {formatVndExact(t.order_value_limit)}
                        </td>
                        <td data-label="Số khách" className="px-4 py-3 text-right font-semibold">
                          {t.customer_count}
                        </td>
                        <td
                          data-label="Tổng chi tiêu ròng"
                          className="px-4 py-3 text-right font-semibold"
                        >
                          {formatVndExact(t.total_net_spend)}
                        </td>
                        <td data-label="TB / khách" className="px-4 py-3 text-right">
                          {formatVndExact(t.avg_net_spend)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {/* PENDING ORDERS TAB */}
          {tab === 'pending-orders' && reportData.summary && (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <KpiCard
                  accent
                  label="Tổng đơn PENDING"
                  value={String(reportData.summary.totalPendingOrders)}
                />
                <KpiCard
                  label="Tổng giá trị COD chờ"
                  value={formatVnd(reportData.summary.totalPendingAmount)}
                />
                <KpiCard
                  label="Khách có đơn chờ"
                  value={String(reportData.summary.customersWithPending)}
                />
                <KpiCard
                  label="Khách đạt trần 5/5"
                  value={String(reportData.summary.customersAtLimit)}
                />
              </div>
              <div className="overflow-x-auto border border-border bg-canvas">
                {(reportData.data || []).length === 0 ? (
                  <div className="p-6">
                    <EmptyState title="Hiện không có đơn hàng nào đang chờ xác nhận" />
                  </div>
                ) : (
                  <table className="w-full min-w-[740px] text-left text-xs">
                    <thead className="border-b border-border bg-cream/60 uppercase">
                      <tr>
                        <th className="px-4 py-3">Khách hàng</th>
                        <th className="px-4 py-3">Hạng</th>
                        <th className="px-4 py-3 text-right">Đơn PENDING</th>
                        <th className="px-4 py-3 text-right">Còn lại</th>
                        <th className="px-4 py-3 text-right">Tổng COD chờ</th>
                        <th className="px-4 py-3">Đơn cũ nhất</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border tabular-nums">
                      {(reportData.data || []).map((row) => (
                        <tr key={row.user_id}>
                          <td data-label="Khách hàng" className="px-4 py-3">
                            <p className="font-medium">{row.full_name}</p>
                            <p className="text-[11px] text-muted-strong">{row.email}</p>
                          </td>
                          <td data-label="Hạng" className="px-4 py-3">
                            {row.tier_name}
                          </td>
                          <td
                            data-label="Đơn PENDING"
                            className={`px-4 py-3 text-right font-semibold ${row.is_at_limit ? 'text-red-700' : ''}`}
                          >
                            {row.pending_order_count}/{row.pending_order_limit}
                          </td>
                          <td data-label="Còn lại" className="px-4 py-3 text-right">
                            {row.remaining_slots}
                          </td>
                          <td
                            data-label="Tổng COD chờ"
                            className="px-4 py-3 text-right font-semibold"
                          >
                            {formatVnd(row.total_pending_amount)}
                          </td>
                          <td data-label="Đơn cũ nhất" className="px-4 py-3 text-muted-strong">
                            {formatDateTime(row.oldest_pending_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}

          {/* ORDER STATUS TAB */}
          {tab === 'order-status' && (
            <div className="overflow-x-auto border border-border bg-canvas">
              {(reportData.data || []).length === 0 ? (
                <div className="p-6">
                  <EmptyState title="Chưa có đơn hàng nào trong kỳ đã chọn" />
                </div>
              ) : (
                <table className="w-full min-w-[500px] text-left text-xs">
                  <thead className="border-b border-border bg-cream/60 uppercase">
                    <tr>
                      <th className="px-4 py-3">Trạng thái đơn</th>
                      <th className="px-4 py-3 text-right">Số lượng đơn</th>
                      <th className="px-4 py-3 text-right">Tổng giá trị COD</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border tabular-nums">
                    {(reportData.data || []).map((r) => (
                      <tr key={r.status}>
                        <td data-label="Trạng thái đơn" className="px-4 py-3">
                          <StatusBadge status={r.status} />
                        </td>
                        <td
                          data-label="Số lượng đơn"
                          className="px-4 py-3 text-right font-semibold"
                        >
                          {r.order_count}
                        </td>
                        <td
                          data-label="Tổng giá trị COD"
                          className="px-4 py-3 text-right font-semibold"
                        >
                          {formatVnd(r.total_amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
