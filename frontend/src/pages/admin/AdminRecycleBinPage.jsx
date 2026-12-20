import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ArchiveRestore, Trash2 } from 'lucide-react';
import { api } from '../../services/apiClient.js';
import { useToast } from '../../contexts/ToastContext.jsx';
import { formatDateTime } from '../../utils/format.js';
import {
  Button,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  Modal,
  Pagination,
  Select,
  StatusBadge,
} from '../../components/ui/UIKit.jsx';

const labels = {
  products: 'Sản phẩm',
  variants: 'SKU',
  categories: 'Danh mục',
  brands: 'Thương hiệu',
  colors: 'Màu sắc',
  sizes: 'Kích thước',
  suppliers: 'Nhà cung cấp',
  promotions: 'Khuyến mãi',
  vouchers: 'Voucher',
  'flash-sales': 'Flash Sale',
  banners: 'Ảnh bìa',
};
const actions = { detail: 'Chi tiết lưu trữ', restore: 'Khôi phục', purge: 'Xóa vĩnh viễn' };
const results = {
  restored: 'Đã khôi phục',
  deleted: 'Đã xóa vĩnh viễn',
  blocked: 'Bị chặn',
  unknown: 'Chưa xác định',
};
const keyOf = (row) => row.kind + '-' + row.id;
const hasChildren = (row) =>
  ['products', 'brands', 'categories', 'sizes', 'colors'].includes(row.kind);

function ArchiveDialog({ dialog, close, refresh, trigger }) {
  const toast = useToast();
  const { rows, action } = dialog;
  const [detail, setDetail] = useState(null);
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [children, setChildren] = useState(false);
  const [outcome, setOutcome] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const single = rows.length === 1;
  const purge = action === 'purge';
  const blocked = detail?.[action + 'Reason'];
  useEffect(() => {
    if (!single) return;
    let active = true;
    api
      .get(`/admin/recycle-bin/${rows[0].kind}/${rows[0].id}`)
      .then((data) => {
        if (active) setDetail(data);
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [rows, single]);

  async function submit(event) {
    event.preventDefault();
    if (busy || !reason.trim() || blocked || (purge && !confirmed)) return;
    setBusy(true);
    const changes = [];
    // Parents restore first across all 11 recyclable groups.
    // Purge checks children first so a selected parent can be removed cleanly.
    const order = [
      'brands',
      'categories',
      'colors',
      'sizes',
      'products',
      'variants',
      'promotions',
      'vouchers',
      'flash-sales',
      'suppliers',
      'banners',
    ];
    if (purge) order.reverse();
    const rank = (kind) => {
      const idx = order.indexOf(kind);
      return idx === -1 ? order.length : idx;
    };
    const groups = [...new Set(rows.map((row) => row.kind))].sort((a, b) => rank(a) - rank(b));
    for (const kind of groups) {
      const ids = rows
        .filter(
          (row) =>
            row.kind === kind &&
            !changes.some(
              (change) =>
                change.kind === kind && change.id === row.id && change.action === 'restored'
            )
        )
        .map((row) => row.id);
      if (!ids.length) continue;
      try {
        const reply = await api.post(
          purge ? `/admin/recycle-bin/${kind}/purge` : `/admin/lifecycle/${kind}/restore`,
          {
            ids,
            reason: reason.trim(),
            ...(purge ? { confirmPermanent: true } : { includeChildren: children }),
          }
        );
        for (const result of reply.results) changes.push(result, ...(result.children || []));
      } catch (err) {
        changes.push(
          ...ids.map((id) => ({
            kind,
            id,
            action: 'unknown',
            reason: err.message + ' Hãy kiểm tra lại danh sách.',
          }))
        );
      }
    }
    setOutcome(changes);
    const succeeded = changes.filter((c) => c.action === (purge ? 'deleted' : 'restored')).length;
    const blockedCount = changes.length - succeeded;
    if (succeeded > 0 && blockedCount === 0) {
      toast.success(
        purge
          ? `Đã xóa vĩnh viễn ${succeeded} bản ghi.`
          : `Đã khôi phục thành công ${succeeded} bản ghi.`
      );
    } else if (succeeded > 0) {
      toast.info(`Đã xử lý ${succeeded}/${changes.length} bản ghi (${blockedCount} bản ghi bị chặn).`);
    } else if (changes.length > 0) {
      toast.error(changes[0].reason || 'Không thể xử lý bản ghi đã chọn.');
    }
    setBusy(false);
    refresh();
  }

  return (
    <Modal
      open
      title={outcome ? 'Kết quả xử lý' : actions[action]}
      onClose={() => !busy && close()}
      returnFocusTo={trigger}
    >
      {error ? (
        <ErrorState message={error} />
      ) : outcome ? (
        <ul role="status" className="divide-y divide-border text-sm">
          {outcome.map((row, i) => (
            <li key={i} className="py-2">
              <strong>
                {labels[row.kind]} #{row.id}
              </strong>{' '}
              · {results[row.action]} {row.reason}
            </li>
          ))}
        </ul>
      ) : single && !detail ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <form onSubmit={submit} className="space-y-4 text-sm">
          {detail ? (
            <div className="space-y-2 break-words bg-cream p-4">
              <p className="text-xs uppercase tracking-wide text-bronze-text">
                {labels[detail.kind]} #{detail.id} · Đợt #{detail.batchId}
              </p>
              <h3 className="text-xl font-semibold">{detail.label}</h3>
              <p>
                {detail.actor} · {formatDateTime(detail.archivedAt)}
              </p>
              <p>{detail.reason}</p>
              <p>
                Trạng thái trước khi lưu trữ{' '}
                <StatusBadge
                  status={
                    { true: 'ACTIVE', false: 'INACTIVE' }[detail.previousStatus] ||
                    detail.previousStatus
                  }
                />
              </p>
              <p>Cùng đợt lưu trữ có {detail.relatedCount} bản ghi khác.</p>
              {detail.restoreReason && (
                <p className="text-red-800">Chưa thể khôi phục. {detail.restoreReason}</p>
              )}
              {detail.purgeReason && (
                <p className="text-red-800">Chưa thể xóa vĩnh viễn. {detail.purgeReason}</p>
              )}
            </div>
          ) : (
            <ul className="max-h-40 overflow-y-auto bg-cream p-3">
              {rows.map((row) => (
                <li key={keyOf(row)}>
                  {labels[row.kind]} #{row.id} · {row.label}
                </li>
              ))}
            </ul>
          )}
          {action !== 'detail' && !blocked && (
            <>
              {purge ? (
                <label className="flex items-start gap-2 text-red-800">
                  <input
                    type="checkbox"
                    required
                    checked={confirmed}
                    onChange={(e) => setConfirmed(e.target.checked)}
                  />
                  Tôi hiểu thao tác này không thể hoàn tác, kể cả các SKU đủ điều kiện cùng đợt của
                  sản phẩm đã chọn.
                </label>
              ) : (
                <>
                  {rows.some(hasChildren) && (
                    <label className="flex gap-2">
                      <input
                        type="checkbox"
                        checked={children}
                        onChange={(e) => setChildren(e.target.checked)}
                      />
                      Khôi phục cả bản ghi con đủ điều kiện trong cùng đợt
                    </label>
                  )}
                  <p>Giữ nguyên trạng thái trước khi lưu trữ. Đơn đã hủy sẽ không được mở lại.</p>
                </>
              )}
              <Input
                required
                maxLength={300}
                label="Lý do xử lý"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <Button
                type="submit"
                variant={purge ? 'danger' : 'primary'}
                disabled={!reason.trim() || (purge && !confirmed)}
                loading={busy}
              >
                Xác nhận {actions[action].toLowerCase()}
              </Button>
            </>
          )}
        </form>
      )}
      <Button className="mt-4" variant="secondary" onClick={close} disabled={busy}>
        Đóng
      </Button>
    </Modal>
  );
}

export function AdminRecycleBinPage() {
  const trigger = useRef(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const query = {
    kind: searchParams.get('kind') || '',
    search: searchParams.get('search') || '',
    page: Math.max(1, Number(searchParams.get('page')) || 1),
  };
  const setQuery = (next) => {
    const params = new URLSearchParams();
    if (next.kind) params.set('kind', next.kind);
    if (next.search) params.set('search', next.search);
    if (next.page && next.page > 1) params.set('page', String(next.page));
    setSearchParams(params, { replace: true });
  };
  const [search, setSearch] = useState(query.search);
  const [version, setVersion] = useState(0);
  const [data, setData] = useState({ kinds: [], data: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState([]);
  const [dialog, setDialog] = useState(null);
  const refresh = () => setVersion((v) => v + 1);
  useEffect(() => {
    setSearch(query.search);
  }, [query.search]);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setError('');
    setSelected([]);
    api
      .get('/admin/recycle-bin', { query, signal: controller.signal })
      .then((response) => {
        if (!active) return;
        if (query.page > 1 && !response.data.length) setQuery({ ...query, page: 1 });
        else setData(response);
      })
      .catch((err) => {
        if (active && !controller.signal.aborted) setError(err.message);
      })
      .finally(() => {
        if (active && !controller.signal.aborted) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.kind, query.search, query.page, version]);
  function show(event, action, rows) {
    trigger.current = event.currentTarget;
    setDialog({ action, rows });
  }
  return (
    <div className="space-y-5">
      <div className="border-b border-border pb-4">
        <p className="text-xs uppercase tracking-widest text-bronze-text">Quản lý dữ liệu</p>
        <h1 className="mt-1 text-3xl font-semibold">Thùng rác &amp; Khôi phục</h1>
        <p className="mt-2 text-sm text-muted-strong">
          Chỉ hiển thị bản ghi đã đưa vào thùng rác. Dữ liệu được giữ cho đến khi bạn xử lý.
        </p>
      </div>
      <form
        className="admin-toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          setQuery({ ...query, search: search.trim(), page: 1 });
          refresh();
        }}
      >
        <Input
          type="search"
          label="Tìm trong thùng rác"
          placeholder="Tên, mã, người lưu trữ hoặc lý do"
          maxLength={150}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select
          label="Nhóm dữ liệu"
          value={query.kind}
          onChange={(e) => setQuery({ kind: e.target.value, search: search.trim(), page: 1 })}
        >
          <option value="">Tất cả nhóm</option>
          {data.kinds.map((kind) => (
            <option key={kind} value={kind}>
              {labels[kind]}
            </option>
          ))}
        </Select>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit">Tìm kiếm</Button>
          {(query.kind || query.search) && (
            <Button
              variant="secondary"
              onClick={() => {
                setSearch('');
                setQuery({ kind: '', search: '', page: 1 });
              }}
            >
              Xóa lọc
            </Button>
          )}
        </div>
      </form>
      {loading ? (
        <LoadingSkeleton rows={5} />
      ) : error ? (
        <ErrorState message={error} onRetry={refresh} />
      ) : !data.data.length ? (
        <EmptyState
          title="Không có bản ghi"
          description="Chưa có dữ liệu lưu trữ phù hợp với bộ lọc."
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span aria-live="polite" className="mr-auto">
              {data.total} bản ghi · Đã chọn {selected.length}
            </span>
            <Button
              variant="secondary"
              size="sm"
              disabled={!selected.length}
              onClick={(e) => show(e, 'restore', selected)}
            >
              <ArchiveRestore size={16} />
              Khôi phục đã chọn
            </Button>
            <Button
              variant="danger"
              size="sm"
              disabled={!selected.length}
              onClick={(e) => show(e, 'purge', selected)}
            >
              <Trash2 size={16} />
              Xóa vĩnh viễn đã chọn
            </Button>
          </div>
          <div className="overflow-x-auto border border-border bg-canvas">
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th>
                    <input
                      aria-label="Chọn cả trang"
                      type="checkbox"
                      checked={selected.length === data.data.length}
                      onChange={(e) => setSelected(e.target.checked ? data.data : [])}
                    />
                  </th>
                  <th>Bản ghi</th>
                  <th>Người lưu trữ</th>
                  <th>Lý do</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {data.data.map((row) => (
                  <tr key={keyOf(row)}>
                    <td data-label="Chọn">
                      <input
                        aria-label={'Chọn ' + row.label}
                        type="checkbox"
                        checked={selected.includes(row)}
                        onChange={(e) =>
                          setSelected(
                            e.target.checked
                              ? [...selected, row]
                              : selected.filter((r) => r !== row)
                          )
                        }
                      />
                    </td>
                    <td data-label="Bản ghi">
                      <div className="text-xs text-bronze-text">
                        {labels[row.kind]} #{row.id}
                      </div>
                      <strong>{row.label}</strong>
                    </td>
                    <td data-label="Người lưu trữ">
                      {row.actor}
                      <div className="text-xs text-muted-strong">
                        {formatDateTime(row.archivedAt)}
                      </div>
                    </td>
                    <td data-label="Lý do" className="max-w-xs break-words">
                      {row.reason}
                    </td>
                    <td data-label="Thao tác">
                      <div className="flex flex-wrap gap-2">
                        {Object.entries(actions).map(([key, title]) => (
                          <Button
                            key={key}
                            size="xs"
                            variant={key === 'purge' ? 'danger' : 'secondary'}
                            onClick={(e) => show(e, key, [row])}
                          >
                            {title}
                          </Button>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            pagination={{
              page: query.page,
              totalPages: Math.ceil(data.total / data.limit),
              total: data.total,
            }}
            onPageChange={(page) => setQuery({ ...query, page })}
          />
        </>
      )}
      {dialog && (
        <ArchiveDialog
          dialog={dialog}
          trigger={trigger}
          close={() => setDialog(null)}
          refresh={refresh}
        />
      )}
    </div>
  );
}
