import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { api } from '../../services/apiClient.js';
import { useAuth } from '../../contexts/AuthContext.jsx';
import {
  ButtonLink,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  Pagination,
  StatusBadge,
} from '../../components/ui/UIKit.jsx';
import { formatDateTime } from '../../utils/format.js';

const unknown = 'Chưa có dữ liệu';
// PostgreSQL returns money as decimal strings. Preserve all four cost digits
// and avoid conversion through an imprecise JS Number.
const money = (value) => {
  if (value == null) return unknown;
  const [integer, decimal = ''] = String(value).split('.');
  const fraction = decimal.replace(/0+$/, '');
  return `${BigInt(integer).toLocaleString('vi-VN')}${fraction ? ',' + fraction : ''} ₫`;
};
const date = (value) => (value == null ? unknown : formatDateTime(value));

const commonColumns = [
  ['SKU', (r) => r.sku],
  ['Sản phẩm', (r) => r.productName],
  ['Màu / Kích thước', (r) => `${r.colorName} / ${r.sizeCode}`],
];

const documents = {
  receipts: {
    label: 'Phiếu nhập kho',
    code: 'receiptCode',
    key: 'receiptItemId',
    metadata: (d) => [
      ['Nhà cung cấp', d.supplierName],
      ['Người lập', d.createdByName],
      ['Người xác nhận', d.postedByName],
      ['Ngày tạo', date(d.createdAt)],
      ['Ngày hoàn tất', date(d.postedAt)],
      ['Ghi chú', d.note],
    ],
    summary: (d) => [
      ['Tổng số lượng', d.totalQuantity],
      ['Tổng giá trị', money(d.totalCost)],
    ],
    columns: [
      ...commonColumns,
      ['Số lượng nhập', (r) => r.quantity],
      ['Đơn giá nhập', (r) => money(r.unitCost)],
      ['Thành tiền', (r) => money(r.lineTotal)],
      ['Giá vốn BQ trước', (r) => money(r.averageCostBefore)],
      ['Giá vốn BQ sau', (r) => money(r.averageCostAfter)],
    ],
  },
  issues: {
    label: 'Phiếu xuất kho',
    code: 'issueCode',
    key: 'issueItemId',
    metadata: (d) => [
      ['Loại xuất', d.issueType === 'ORDER_FULFILLMENT' ? 'Xuất theo đơn hàng' : 'Xuất ngoài đơn'],
      ['Lý do xuất', d.reason],
      ['Người lập', d.createdByName],
      ['Người xác nhận', d.postedByName],
      ['Ngày tạo', date(d.createdAt)],
      ['Thời gian xuất', date(d.postedAt)],
    ],
    summary: (d) => [
      ['Tổng số lượng', d.totalQuantity],
      ['Tổng giá trị', money(d.totalCost)],
    ],
    columns: [
      ...commonColumns,
      ['Số lượng xuất', (r) => r.quantity],
      ['Giá vốn khi xuất', (r) => money(r.historicalUnitCost)],
      ['Thành tiền', (r) => money(r.lineTotal)],
    ],
  },
  checks: {
    label: 'Phiếu kiểm kê kho',
    code: 'checkCode',
    key: 'checkItemId',
    metadata: (d) => [
      ['Lý do kiểm kê', d.reason],
      ['Người kiểm kê', d.createdByName],
      ['Người duyệt', d.approvedByName],
      ['Ngày tạo', date(d.createdAt)],
      ['Ngày kiểm kê', date(d.checkedAt)],
      ['Ngày duyệt', date(d.approvedAt)],
    ],
    summary: (d) => [
      ['Tổng SKU', d.totalSku],
      ['Tổng số lượng thừa', d.totalSurplus],
      ['Tổng số lượng thiếu', d.totalShortage],
    ],
    columns: [
      ...commonColumns,
      ['Tồn hệ thống', (r) => r.expectedQty],
      ['Thực đếm', (r) => r.countedQty],
      ['Chênh lệch', (r) => r.adjustmentQty],
      ['Lý do điều chỉnh', (r) => r.note || unknown],
    ],
  },
};

const movementColumns = [
  ['Thời gian', (r) => date(r.createdAt)],
  ['SKU', (r) => r.sku],
  [
    'Loại biến động',
    (r) =>
      ({
        RECEIPT: 'Nhập kho',
        ORDER_ISSUE: 'Xuất theo đơn',
        MANUAL_ISSUE: 'Xuất ngoài đơn',
        STOCK_ADJUST: 'Điều chỉnh kiểm kê',
        LIFECYCLE_PURGE: 'Xuất hủy khi xóa vĩnh viễn',
      })[r.movementType] || r.movementType,
  ],
  ['Δ Tồn thực', (r) => r.deltaOnHand],
  ['Δ Đang giữ', (r) => r.deltaReserved],
  ['Tồn thực sau', (r) => r.balanceOnHandAfter],
  ['Đang giữ sau', (r) => r.balanceReservedAfter],
  ['Giá vốn', (r) => money(r.unitCost)],
  ['Người thực hiện', (r) => r.actorName],
  ['Ghi chú', (r) => r.note],
];

function DetailTable({ title, rows, columns, idKey }) {
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const matching = useMemo(() => {
    const q = search.trim().toLocaleLowerCase('vi');
    if (!q) return rows;
    return rows.filter((row) =>
      columns.some(([, render]) =>
        String(render(row) ?? '')
          .toLocaleLowerCase('vi')
          .includes(q)
      )
    );
  }, [rows, columns, search]);
  const limit = 20;
  const totalPages = Math.max(1, Math.ceil(matching.length / limit));
  const currentPage = Math.min(page, totalPages);
  const shown = matching.slice((currentPage - 1) * limit, currentPage * limit);
  const noWrapLabels = new Set([
    'SKU',
    'Thời gian',
    'Số lượng nhập',
    'Đơn giá nhập',
    'Thành tiền',
    'Giá vốn BQ trước',
    'Giá vốn BQ sau',
    'Số lượng xuất',
    'Giá vốn khi xuất',
    'Tồn hệ thống',
    'Thực đếm',
    'Chênh lệch',
    'Δ Tồn thực',
    'Δ Đang giữ',
    'Tồn thực sau',
    'Đang giữ sau',
    'Giá vốn',
  ]);
  return (
    <section className="space-y-3">
      <h2 className="font-serif text-xl font-semibold">
        {title}{' '}
        <span className="ml-2 font-sans text-xs text-muted-strong">{matching.length} dòng</span>
      </h2>
      <div className="max-w-sm">
        <Input
          label={`Tìm kiếm ${title.toLowerCase()}`}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      </div>
      {shown.length === 0 ? (
        <EmptyState title="Không có dữ liệu phù hợp" />
      ) : (
        <div
          role="region"
          aria-label={title}
          tabIndex={0}
          className="overflow-x-auto border border-border bg-canvas"
        >
          <table className="w-full min-w-[980px] text-left text-xs tabular-nums">
            <thead className="border-b border-border bg-cream/60 uppercase">
              <tr>
                {columns.map(([label]) => (
                  <th key={label} scope="col" className="whitespace-nowrap px-4 py-3">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {shown.map((row) => (
                <tr key={row[idKey]}>
                  {columns.map(([label, render]) => (
                    <td
                      data-label={label}
                      key={label}
                      className={`px-4 py-3 ${noWrapLabels.has(label) ? 'whitespace-nowrap' : ''}`}
                    >
                      {render(row) ?? unknown}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination
        pagination={{ page: currentPage, totalPages, total: matching.length }}
        onPageChange={setPage}
      />
    </section>
  );
}

export function AdminStockDocumentDetailPage({ kind }) {
  const { id } = useParams();
  const { search } = useLocation();
  const { hasRole } = useAuth();
  const config = documents[kind];
  const endpoint = `/admin/stock-${kind}`;
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setDetail(await api.get(`${endpoint}/${id}`));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [endpoint, id]);
  useEffect(() => {
    load();
  }, [load]);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-strong">{config.label}</p>
          <h1 className="font-serif text-3xl font-semibold text-ink">
            Chi tiết {detail?.[config.code] ?? config.label.toLowerCase()}
          </h1>
        </div>
        <ButtonLink to={`${endpoint}${search}`} size="sm" variant="secondary">
          Quay lại danh sách
        </ButtonLink>
      </div>
      {loading ? (
        <LoadingSkeleton rows={6} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : (
        detail && (
          <>
            <section className="space-y-4 border border-border bg-canvas p-4 sm:p-6">
              <StatusBadge status={detail.status} />
              <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {config.metadata(detail).map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-xs uppercase text-muted-strong">{label}</dt>
                    <dd className="mt-1 break-words text-sm font-medium">{value || unknown}</dd>
                  </div>
                ))}
                {kind === 'issues' && (
                  <div>
                    <dt className="text-xs uppercase text-muted-strong">Đơn hàng liên quan</dt>
                    <dd className="mt-1 text-sm">
                      {detail.orderId && hasRole('ADMIN', 'WAREHOUSE_STAFF', 'ORDER_STAFF') ? (
                        <ButtonLink
                          variant="subtle"
                          size="xs"
                          to={`/admin/orders?orderId=${detail.orderId}`}
                        >
                          {detail.orderCode}
                        </ButtonLink>
                      ) : (
                        detail.orderCode || 'Không có'
                      )}
                    </dd>
                  </div>
                )}
              </dl>
            </section>
            <div className="grid gap-3 sm:grid-cols-3">
              {config.summary(detail).map(([label, value]) => (
                <div key={label} className="border border-border bg-cream p-4">
                  <p className="text-xs uppercase text-muted-strong">{label}</p>
                  <p className="mt-2 text-lg font-semibold tabular-nums">{value}</p>
                </div>
              ))}
            </div>
            <DetailTable
              title="Chi tiết SKU"
              rows={detail.items}
              columns={config.columns}
              idKey={config.key}
            />
            <DetailTable
              title="Biến động kho"
              rows={detail.movements}
              columns={movementColumns}
              idKey="movementId"
            />
          </>
        )
      )}
    </div>
  );
}
