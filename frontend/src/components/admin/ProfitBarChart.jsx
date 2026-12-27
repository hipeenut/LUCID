import { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  AreaChart,
  Area,
  Bar,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  LabelList,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { formatVnd, formatVndExact, getStatusMeta } from '../../utils/format.js';

function usePrefersReducedMotion() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function formatVndAxis(value) {
  const num = Number(value || 0);
  const abs = Math.abs(num);
  if (abs >= 1_000_000_000) {
    const v = (num / 1_000_000_000)
      .toFixed(abs >= 10_000_000_000 ? 0 : 1)
      .replace(/\.0$/, '')
      .replace('.', ',');
    return `${v} tỷ`;
  }
  if (abs >= 1_000_000) {
    const v = (num / 1_000_000)
      .toFixed(abs >= 10_000_000 ? 0 : 1)
      .replace(/\.0$/, '')
      .replace('.', ',');
    return `${v} tr`;
  }
  if (abs >= 1_000) {
    return `${Math.round(num / 1_000)} k`;
  }
  return String(Math.round(num));
}

function formatMonthLabel(monthStr) {
  if (!monthStr || typeof monthStr !== 'string') return String(monthStr || '');
  const parts = monthStr.split('-');
  if (parts.length === 2) {
    return `T${Number(parts[1])}/${parts[0]}`;
  }
  return monthStr;
}

function formatPercent(val) {
  const num = Number(val || 0);
  return `${num.toFixed(1).replace('.', ',')}%`;
}

const SERIES_META = [
  { key: 'revenue', label: 'Doanh thu thuần', color: '#18181B', swatch: 'bg-[#18181B]' },
  { key: 'cogs', label: 'Giá vốn ròng', color: '#8C8478', swatch: 'bg-[#8C8478]' },
  { key: 'profit', label: 'Lợi nhuận gộp', color: '#B49B72', swatch: 'bg-[#B49B72]' },
  { key: 'margin', label: 'Biên LN (%)', color: '#7D633A', swatch: 'bg-[#7D633A]' },
];

function ExecutiveTooltip({ active, payload, label }) {
  if (!active || !payload || payload.length === 0) return null;
  const row = payload[0]?.payload;
  return (
    <div className="min-w-[240px] border border-[#E2DDD3] bg-white/98 p-3.5 text-xs shadow-[0_18px_42px_-18px_rgba(17,17,17,0.22)] backdrop-blur-sm">
      <div className="mb-2.5 flex items-center justify-between border-b border-[#EFECE6] pb-2">
        <span className="font-serif text-sm font-semibold text-ink">
          Tháng {label?.replace(/^T/, '') || row?.month}
        </span>
        {row && (
          <span className="bg-[#FAF6EE] px-2 py-0.5 text-[11px] font-semibold text-[#7D633A] tabular-nums">
            Biên LN {formatPercent(row.margin)}
          </span>
        )}
      </div>
      <div className="space-y-1.5 tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-2 text-[#524E47]">
            <span className="h-2 w-2 rounded-full bg-[#18181B]" />
            Doanh thu thuần
          </span>
          <span className="font-semibold text-ink">{formatVndExact(row?.revenue || 0)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-2 text-[#524E47]">
            <span className="h-2 w-2 rounded-full bg-[#8C8478]" />
            Giá vốn ròng
          </span>
          <span className="font-medium text-ink">{formatVndExact(row?.cogs || 0)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-2 text-[#524E47]">
            <span className="h-2 w-2 rounded-full bg-[#B49B72]" />
            Lợi nhuận gộp
          </span>
          <span className="font-semibold text-[#7D633A]">{formatVndExact(row?.profit || 0)}</span>
        </div>
        {Number(row?.reversedCogs || 0) > 0 && (
          <div className="mt-1.5 flex items-center justify-between gap-4 border-t border-[#F3F0EA] pt-1.5 text-[11px] text-emerald-800">
            <span>Hoàn nhập giá vốn</span>
            <span className="font-medium">{formatVndExact(row.reversedCogs)}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function ProfitBarChart({
  data = [],
  revenueSummary = null,
  profitSummary = null,
  compact = false,
}) {
  const reducedMotion = usePrefersReducedMotion();
  const [mode, setMode] = useState('compare'); // 'compare' | 'waterfall' | 'trend'
  const [visible, setVisible] = useState({
    revenue: true,
    cogs: true,
    profit: true,
    margin: true,
  });

  const enriched = useMemo(
    () =>
      (data || []).map((row) => {
        const rev = Number(row.revenue || 0);
        const cogs = Number(row.cogs || 0);
        const profit = Number(row.profit || 0);
        const margin = rev > 0 ? Number(((profit / rev) * 100).toFixed(1)) : 0;
        return {
          ...row,
          monthLabel: formatMonthLabel(row.month),
          revenue: rev,
          cogs,
          profit,
          grossCogs: Number(row.grossCogs ?? cogs),
          reversedCogs: Number(row.reversedCogs ?? 0),
          margin,
        };
      }),
    [data]
  );

  const totals = useMemo(() => {
    const rev = profitSummary
      ? Number(profitSummary.netMerchandiseRevenue || 0)
      : enriched.reduce((s, r) => s + r.revenue, 0);
    const cogs = profitSummary
      ? Number(profitSummary.netCogs || 0)
      : enriched.reduce((s, r) => s + r.cogs, 0);
    const profit = profitSummary
      ? Number(profitSummary.grossProfit || 0)
      : enriched.reduce((s, r) => s + r.profit, 0);
    const grossCogs = profitSummary
      ? Number(profitSummary.grossCogs || cogs)
      : enriched.reduce((s, r) => s + r.grossCogs, 0);
    const reversedCogs = profitSummary
      ? Number(profitSummary.reversedCogs || 0)
      : enriched.reduce((s, r) => s + r.reversedCogs, 0);
    const grossRev = revenueSummary ? Number(revenueSummary.grossMerchandiseRevenue || rev) : rev;
    const refunded = revenueSummary ? Number(revenueSummary.merchandiseRefunded || 0) : 0;
    const marginPct = rev > 0 ? (profit / rev) * 100 : 0;
    const cogsPct = rev > 0 ? (cogs / rev) * 100 : 0;
    const refundPct = grossRev > 0 ? (refunded / grossRev) * 100 : 0;

    return {
      rev,
      cogs,
      profit,
      grossCogs,
      reversedCogs,
      grossRev,
      refunded,
      marginPct,
      cogsPct,
      refundPct,
    };
  }, [enriched, profitSummary, revenueSummary]);

  const donutData = useMemo(() => {
    const posProfit = Math.max(0, totals.profit);
    const posCogs = Math.max(0, totals.cogs);
    if (posProfit === 0 && posCogs === 0) return [];
    return [
      { name: 'Lợi nhuận gộp', value: posProfit, color: '#B49B72' },
      { name: 'Giá vốn ròng', value: posCogs, color: '#1C1917' },
    ];
  }, [totals.profit, totals.cogs]);

  const pnlRows = useMemo(() => {
    const base = Math.max(totals.grossRev, totals.rev, 1);
    const rows = [
      ...(totals.refunded > 0
        ? [
            {
              label: 'Doanh thu hàng gộp',
              value: totals.grossRev,
              pct: 100,
              barColor: 'bg-[#27272A]',
            },
            {
              label: 'Trừ hoàn tiền hàng',
              value: -totals.refunded,
              pct: Math.min(100, (totals.refunded / base) * 100),
              barColor: 'bg-[#B91C1C]/75',
              isNegative: true,
            },
          ]
        : []),
      {
        label: 'Doanh thu thuần',
        value: totals.rev,
        pct: Math.min(100, (totals.rev / base) * 100),
        barColor: 'bg-[#18181B]',
        emphasis: true,
      },
      {
        label: 'Giá vốn xuất bán',
        value: totals.grossCogs,
        pct: Math.min(100, (totals.grossCogs / base) * 100),
        barColor: 'bg-[#78716C]',
      },
      ...(totals.reversedCogs > 0
        ? [
            {
              label: 'Hoàn nhập giá vốn (hàng trả)',
              value: totals.reversedCogs,
              pct: Math.min(100, (totals.reversedCogs / base) * 100),
              barColor: 'bg-emerald-700/80',
              isPositiveNote: true,
            },
          ]
        : []),
      {
        label: 'Giá vốn ròng',
        value: totals.cogs,
        pct: Math.min(100, (totals.cogs / base) * 100),
        barColor: 'bg-[#A8A29E]',
      },
      {
        label: 'Lợi nhuận gộp',
        value: totals.profit,
        pct: Math.min(100, (Math.max(0, totals.profit) / base) * 100),
        barColor: 'bg-[#B49B72]',
        highlight: true,
      },
    ];
    return rows;
  }, [totals]);

  const toggleSeries = (key) => {
    setVisible((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      if (!next.revenue && !next.cogs && !next.profit && !next.margin) return prev;
      return next;
    });
  };

  const showDirectLabels = enriched.length <= 4;

  return (
    <div className={compact ? 'space-y-4' : 'grid grid-cols-1 gap-6 xl:grid-cols-12'}>
      {/* Main Chart Surface */}
      <div className={compact ? 'space-y-4' : 'space-y-4 xl:col-span-8'}>
        {/* Toolbar: Mode Switcher + Interactive Legend Pills */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Chế độ xem biểu đồ tài chính"
            className="inline-flex border border-[#E5E2DC] bg-[#FAF8F4] p-0.5 text-xs"
          >
            {[
              { id: 'compare', label: 'Cột so sánh' },
              { id: 'waterfall', label: 'Cơ cấu P&L' },
              { id: 'trend', label: 'Xu hướng' },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={mode === tab.id}
                onClick={() => setMode(tab.id)}
                className={`cursor-pointer px-3 py-1.5 font-medium transition-all ${
                  mode === tab.id ? 'bg-ink text-white shadow-xs' : 'text-[#57534E] hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {mode !== 'waterfall' && (
            <div className="flex flex-wrap items-center gap-1.5">
              {SERIES_META.filter((s) => mode === 'compare' || s.key !== 'margin').map((s) => {
                const active = visible[s.key];
                return (
                  <button
                    key={s.key}
                    type="button"
                    onClick={() => toggleSeries(s.key)}
                    aria-pressed={active}
                    className={`inline-flex cursor-pointer items-center gap-1.5 border px-2.5 py-1 text-[11px] font-medium transition-all ${
                      active
                        ? 'border-[#DFD5C3] bg-white text-ink'
                        : 'border-[#ECE9E2] bg-[#FAF8F4] text-[#8E887F] line-through opacity-70'
                    }`}
                  >
                    <span className={`h-2 w-2 rounded-full ${s.swatch}`} aria-hidden="true" />
                    {s.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Visualization Canvas */}
        {mode === 'waterfall' ? (
          <div className="space-y-3 border border-[#EFECE6] bg-[#FDFCFA] p-4 sm:p-5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#EFECE6] pb-2.5">
              <p className="text-[11px] font-semibold tracking-[0.14em] text-bronze-text uppercase">
                Cơ cấu Doanh thu — Giá vốn — Lợi nhuận gộp
              </p>
              <span className="text-xs text-muted-strong tabular-nums">
                Biên LN gộp:{' '}
                <strong className="font-semibold text-[#7D633A]">
                  {formatPercent(totals.marginPct)}
                </strong>
              </span>
            </div>
            <div className="space-y-3">
              {pnlRows.map((item) => (
                <div key={item.label} className="space-y-1">
                  <div className="flex items-baseline justify-between gap-3 text-xs tabular-nums">
                    <span
                      className={
                        item.highlight
                          ? 'font-semibold text-[#7D633A]'
                          : item.emphasis
                            ? 'font-semibold text-ink'
                            : 'text-[#524E47]'
                      }
                    >
                      {item.label}
                    </span>
                    <div className="flex items-baseline gap-2.5">
                      <span className="text-[11px] text-muted-strong">
                        {formatPercent(item.pct)}
                      </span>
                      <span
                        className={`min-w-[110px] text-right font-semibold ${
                          item.isNegative
                            ? 'text-red-700'
                            : item.isPositiveNote
                              ? 'text-emerald-800'
                              : item.highlight
                                ? 'text-[#7D633A]'
                                : 'text-ink'
                        }`}
                      >
                        {item.value < 0
                          ? `-${formatVnd(Math.abs(item.value))}`
                          : formatVnd(item.value)}
                      </span>
                    </div>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden bg-[#F2EFE9]">
                    <div
                      className={`h-full transition-all duration-500 ${item.barColor}`}
                      style={{ width: `${Math.max(2, item.pct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div
            role="img"
            aria-label={`Biểu đồ tài chính theo tháng: Doanh thu thuần ${formatVnd(totals.rev)}, Lợi nhuận gộp ${formatVnd(totals.profit)}`}
            className="h-[310px] w-full sm:h-[330px]"
          >
            <ResponsiveContainer width="100%" height="100%">
              {mode === 'compare' ? (
                <ComposedChart
                  data={enriched}
                  margin={{ top: 24, right: visible.margin ? 16 : 12, left: 4, bottom: 8 }}
                  barGap={8}
                  barCategoryGap="26%"
                >
                  <defs>
                    <linearGradient id="lucidRevGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#18181B" stopOpacity={0.98} />
                      <stop offset="100%" stopColor="#3F3F46" stopOpacity={0.86} />
                    </linearGradient>
                    <linearGradient id="lucidCogsGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#8C8478" stopOpacity={0.92} />
                      <stop offset="100%" stopColor="#BEB7AA" stopOpacity={0.78} />
                    </linearGradient>
                    <linearGradient id="lucidProfitGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#B49B72" stopOpacity={1} />
                      <stop offset="100%" stopColor="#D7C39F" stopOpacity={0.85} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="#EFECE6" strokeDasharray="3 4" />
                  <XAxis
                    dataKey="monthLabel"
                    axisLine={{ stroke: '#E5E2DC' }}
                    tickLine={false}
                    tick={{ fontSize: 12, fill: '#524E47', fontWeight: 500 }}
                    dy={6}
                  />
                  <YAxis
                    yAxisId="vnd"
                    width={68}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: '#6B665D' }}
                    tickFormatter={formatVndAxis}
                  />
                  {visible.margin && (
                    <YAxis
                      yAxisId="pct"
                      orientation="right"
                      width={46}
                      domain={[0, 100]}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 11, fill: '#7D633A' }}
                      tickFormatter={(v) => `${v}%`}
                    />
                  )}
                  <Tooltip
                    content={<ExecutiveTooltip />}
                    cursor={{ fill: '#FAF8F4', opacity: 0.7 }}
                  />
                  {visible.revenue && (
                    <Bar
                      yAxisId="vnd"
                      dataKey="revenue"
                      name="Doanh thu thuần"
                      fill="url(#lucidRevGrad)"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={44}
                      isAnimationActive={!reducedMotion}
                    >
                      {showDirectLabels && (
                        <LabelList
                          dataKey="revenue"
                          position="top"
                          formatter={formatVndAxis}
                          style={{ fontSize: 10.5, fill: '#18181B', fontWeight: 600 }}
                        />
                      )}
                    </Bar>
                  )}
                  {visible.cogs && (
                    <Bar
                      yAxisId="vnd"
                      dataKey="cogs"
                      name="Giá vốn ròng"
                      fill="url(#lucidCogsGrad)"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={44}
                      isAnimationActive={!reducedMotion}
                    >
                      {showDirectLabels && (
                        <LabelList
                          dataKey="cogs"
                          position="top"
                          formatter={formatVndAxis}
                          style={{ fontSize: 10.5, fill: '#6B665D', fontWeight: 500 }}
                        />
                      )}
                    </Bar>
                  )}
                  {visible.profit && (
                    <Bar
                      yAxisId="vnd"
                      dataKey="profit"
                      name="Lợi nhuận gộp"
                      fill="url(#lucidProfitGrad)"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={44}
                      isAnimationActive={!reducedMotion}
                    >
                      {showDirectLabels && (
                        <LabelList
                          dataKey="profit"
                          position="top"
                          formatter={formatVndAxis}
                          style={{ fontSize: 10.5, fill: '#7D633A', fontWeight: 600 }}
                        />
                      )}
                    </Bar>
                  )}
                  {visible.margin && (
                    <Line
                      yAxisId="pct"
                      type="monotone"
                      dataKey="margin"
                      name="Biên LN (%)"
                      stroke="#7D633A"
                      strokeWidth={2.2}
                      isAnimationActive={!reducedMotion}
                      dot={{ r: 4.5, fill: '#FFFFFF', stroke: '#7D633A', strokeWidth: 2.2 }}
                      activeDot={{ r: 6, fill: '#B49B72', stroke: '#18181B', strokeWidth: 1.5 }}
                    />
                  )}
                </ComposedChart>
              ) : (
                <AreaChart data={enriched} margin={{ top: 20, right: 16, left: 4, bottom: 8 }}>
                  <defs>
                    <linearGradient id="lucidAreaRev" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#18181B" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#18181B" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="lucidAreaCogs" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#8C8478" stopOpacity={0.2} />
                      <stop offset="95%" stopColor="#8C8478" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="lucidAreaProfit" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#B49B72" stopOpacity={0.34} />
                      <stop offset="95%" stopColor="#B49B72" stopOpacity={0.03} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="#EFECE6" strokeDasharray="3 4" />
                  <XAxis
                    dataKey="monthLabel"
                    axisLine={{ stroke: '#E5E2DC' }}
                    tickLine={false}
                    tick={{ fontSize: 12, fill: '#524E47', fontWeight: 500 }}
                    dy={6}
                  />
                  <YAxis
                    width={68}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: '#6B665D' }}
                    tickFormatter={formatVndAxis}
                  />
                  <Tooltip content={<ExecutiveTooltip />} />
                  {visible.revenue && (
                    <Area
                      type="monotone"
                      dataKey="revenue"
                      name="Doanh thu thuần"
                      stroke="#18181B"
                      strokeWidth={2.2}
                      fill="url(#lucidAreaRev)"
                      isAnimationActive={!reducedMotion}
                      dot={{ r: 4.5, fill: '#18181B', stroke: '#FFFFFF', strokeWidth: 2 }}
                      activeDot={{ r: 6 }}
                    />
                  )}
                  {visible.cogs && (
                    <Area
                      type="monotone"
                      dataKey="cogs"
                      name="Giá vốn ròng"
                      stroke="#8C8478"
                      strokeWidth={2}
                      fill="url(#lucidAreaCogs)"
                      isAnimationActive={!reducedMotion}
                      dot={{ r: 4, fill: '#8C8478', stroke: '#FFFFFF', strokeWidth: 2 }}
                      activeDot={{ r: 5.5 }}
                    />
                  )}
                  {visible.profit && (
                    <Area
                      type="monotone"
                      dataKey="profit"
                      name="Lợi nhuận gộp"
                      stroke="#B49B72"
                      strokeWidth={2.4}
                      fill="url(#lucidAreaProfit)"
                      isAnimationActive={!reducedMotion}
                      dot={{ r: 4.5, fill: '#B49B72', stroke: '#FFFFFF', strokeWidth: 2 }}
                      activeDot={{ r: 6 }}
                    />
                  )}
                </AreaChart>
              )}
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Companion Margin Donut & Financial Ratios */}
      {!compact && (
        <div className="flex flex-col justify-between border border-[#EFECE6] bg-[#FCFBF8] p-4 sm:p-5 xl:col-span-4">
          <div>
            <p className="text-[11px] font-semibold tracking-[0.14em] text-bronze-text uppercase">
              Cơ cấu biên lợi nhuận
            </p>
            <p className="mt-1 text-xs text-muted-strong">
              Tỷ trọng Lợi nhuận gộp trên Doanh thu hàng thuần
            </p>
          </div>

          <div className="relative mx-auto my-3 h-44 w-44">
            {donutData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={donutData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius="66%"
                    outerRadius="90%"
                    startAngle={90}
                    endAngle={-270}
                    paddingAngle={3}
                    strokeWidth={0}
                    isAnimationActive={!reducedMotion}
                  >
                    {donutData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(val) => formatVndExact(val)} />
                </PieChart>
              </ResponsiveContainer>
            ) : (
              <div className="flex h-full items-center justify-center rounded-full border-4 border-[#EFECE6] text-xs text-muted-strong">
                0%
              </div>
            )}
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="font-serif text-2xl font-semibold text-ink tabular-nums">
                {formatPercent(totals.marginPct)}
              </span>
              <span className="text-[10px] font-medium tracking-[0.12em] text-bronze-text uppercase">
                Biên LN gộp
              </span>
            </div>
          </div>

          <div className="space-y-2 border-t border-[#ECE8DF] pt-3 text-xs tabular-nums">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-[#524E47]">
                <span className="h-2 w-2 rounded-full bg-[#B49B72]" />
                Lợi nhuận gộp
              </span>
              <span className="font-semibold text-[#7D633A]">{formatVnd(totals.profit)}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-[#524E47]">
                <span className="h-2 w-2 rounded-full bg-[#1C1917]" />
                Giá vốn ròng ({formatPercent(totals.cogsPct)})
              </span>
              <span className="font-semibold text-ink">{formatVnd(totals.cogs)}</span>
            </div>
            {totals.reversedCogs > 0 && (
              <div className="flex items-center justify-between text-[11px] text-emerald-800">
                <span>Hoàn nhập giá vốn</span>
                <span className="font-medium">{formatVnd(totals.reversedCogs)}</span>
              </div>
            )}
            {totals.refunded > 0 && (
              <div className="flex items-center justify-between text-[11px] text-red-700">
                <span>Hoàn tiền hàng ({formatPercent(totals.refundPct)})</span>
                <span className="font-medium">{formatVnd(totals.refunded)}</span>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const ORDER_STATUS_COLORS = {
  COMPLETED: '#166534',
  DELIVERED: '#047857',
  SHIPPING: '#0369A1',
  PACKING: '#4338CA',
  CONFIRMED: '#1D4ED8',
  PENDING: '#B45309',
  DELIVERY_FAILED: '#C2410C',
  CANCELLED: '#991B1B',
};

export function OrderStatusDonut({ rows = [], totalOrders = 0 }) {
  const reducedMotion = usePrefersReducedMotion();
  const chartData = useMemo(
    () =>
      (rows || [])
        .map((r) => ({
          status: r.status,
          name: getStatusMeta(r.status, 'order').label,
          value: Number(r.order_count || 0),
          color: ORDER_STATUS_COLORS[r.status] || '#78716C',
        }))
        .filter((r) => r.value > 0),
    [rows]
  );

  if (chartData.length === 0) return null;

  return (
    <div
      role="img"
      aria-label={`Biểu đồ phân bổ ${totalOrders} đơn hàng theo trạng thái`}
      className="relative h-36 w-36 shrink-0"
    >
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={chartData}
            dataKey="value"
            nameKey="name"
            cx="50%"
            cy="50%"
            innerRadius="64%"
            outerRadius="90%"
            paddingAngle={2.5}
            strokeWidth={0}
            isAnimationActive={!reducedMotion}
          >
            {chartData.map((entry) => (
              <Cell key={entry.status} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip formatter={(val, name) => [`${val} đơn`, name]} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-serif text-xl font-semibold text-ink tabular-nums">
          {totalOrders}
        </span>
        <span className="text-[10px] tracking-[0.1em] text-muted-strong uppercase">Tổng đơn</span>
      </div>
    </div>
  );
}
