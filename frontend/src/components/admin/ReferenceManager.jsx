import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../services/apiClient.js';
import { LifecycleDelete } from './LifecycleDelete.jsx';
import { useToast } from '../../contexts/ToastContext.jsx';
import {
  Button,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  Modal,
  Select,
  StatusBadge,
} from '../ui/UIKit.jsx';

export function ReferenceManager({ title, endpoint, idKey, fields, allowDelete = false }) {
  const toast = useToast();
  const [items, setItems] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const kind = endpoint.split('/').pop();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [draft, setDraft] = useState(null);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const triggerRef = useRef(null);
  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setItems((await api.get(endpoint)).data || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [endpoint]);
  useEffect(() => {
    load();
  }, [load]);
  const open = (item = null, event = null) => {
    if (event?.currentTarget instanceof HTMLElement) {
      triggerRef.current = event.currentTarget;
    }
    setEditing(item);
    setDraft(
      Object.fromEntries(
        fields
          .map((f) => [f.key, item?.[f.key] != null ? String(item[f.key]) : ''])
          .concat([['status', item?.status || 'ACTIVE']])
      )
    );
  };
  const save = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    try {
      const body = Object.fromEntries(
        fields.map((f) => {
          const raw = draft[f.key];
          if (f.type === 'number') return [f.key, Number(raw || 0)];
          if (f.type === 'select') return [f.key, raw ? raw : null];
          const trimmed = String(raw ?? '').trim();
          return [f.key, trimmed || (f.required ? '' : null)];
        })
      );
      if (editing)
        await api.patch(`${endpoint}/${editing[idKey]}`, { ...body, status: draft.status });
      else await api.post(endpoint, body);
      toast.success(editing ? 'Đã lưu thay đổi.' : 'Đã tạo dữ liệu mới.');
      setDraft(null);
      await load();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setSaving(false);
    }
  };
  const filtered = items.filter(
    (item) =>
      (!statusFilter || item.status === statusFilter) &&
      fields.some((f) => {
        const display = f.renderCell ? f.renderCell(item, items) : item[f.key];
        return String(display ?? '')
          .toLocaleLowerCase('vi')
          .includes(search.toLocaleLowerCase('vi'));
      })
  );
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <h1 className="font-serif text-3xl font-semibold text-ink">{title}</h1>
        <Button onClick={(e) => open(null, e)}>Thêm mới</Button>
      </div>
      <div className="admin-toolbar">
        <Input label="Tìm kiếm" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select
          label="Trạng thái"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="">Tất cả</option>
          <option value="ACTIVE">Hoạt động</option>
          <option value="INACTIVE">Ngừng hoạt động</option>
        </Select>
        {allowDelete && (
          <LifecycleDelete
            kind={kind}
            records={filtered.map((item) => ({ id: item[idKey], name: item.name || item[idKey] }))}
            onDone={load}
          />
        )}
      </div>
      {loading ? (
        <LoadingSkeleton rows={4} />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !filtered.length ? (
        <EmptyState title="Không có dữ liệu phù hợp" />
      ) : (
        <>
          <p className="text-xs text-muted-strong">
            {filtered.length} / {items.length} bản ghi
          </p>
          <div className="overflow-x-auto border border-border bg-canvas">
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead className="border-b border-border bg-cream">
                <tr>
                  {fields.map((f) => (
                    <th key={f.key} className="px-4 py-3">
                      {f.label}
                    </th>
                  ))}
                  <th className="px-4 py-3">Trạng thái</th>
                  <th className="px-4 py-3">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((item) => (
                  <tr key={item[idKey]}>
                    {fields.map((f) => (
                      <td
                        data-label={f.label}
                        key={f.key}
                        className="max-w-xs px-4 py-3 break-words"
                      >
                        {f.renderCell ? f.renderCell(item, items) : (item[f.key] ?? '—')}
                      </td>
                    ))}
                    <td data-label="Trạng thái" className="px-4 py-3">
                      <StatusBadge status={item.status} />
                    </td>
                    <td data-label="Thao tác" className="px-4 py-3">
                      <Button size="sm" variant="subtle" onClick={(e) => open(item, e)}>
                        Chỉnh sửa
                      </Button>
                      {allowDelete && (
                        <LifecycleDelete
                          kind={kind}
                          supplier={kind === 'suppliers'}
                          id={item[idKey]}
                          name={item.name}
                          onDone={load}
                        />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <Modal
        open={Boolean(draft)}
        onClose={() => !saving && setDraft(null)}
        title={editing ? 'Chỉnh sửa thông tin' : 'Thêm mới'}
        returnFocusTo={triggerRef}
      >
        {draft && (
          <form onSubmit={save} className="space-y-4">
            {fields.map((f) =>
              f.type === 'select' ? (
                <Select
                  key={f.key}
                  label={f.label}
                  required={f.required}
                  value={draft[f.key]}
                  onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                >
                  <option value="">{f.emptyOptionLabel || '— Không chọn —'}</option>
                  {(typeof f.options === 'function'
                    ? f.options(items, editing)
                    : f.options || []
                  ).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  key={f.key}
                  label={f.label}
                  type={f.type || 'text'}
                  required={f.required}
                  minLength={f.required ? 2 : undefined}
                  maxLength={f.maxLength}
                  min={f.type === 'number' ? 0 : undefined}
                  value={draft[f.key]}
                  onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
                />
              )
            )}
            {editing && (
              <Select
                label="Trạng thái"
                value={draft.status}
                onChange={(e) => setDraft({ ...draft, status: e.target.value })}
              >
                <option value="ACTIVE">Hoạt động</option>
                <option value="INACTIVE">Ngừng hoạt động</option>
              </Select>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setDraft(null)} disabled={saving}>
                Hủy
              </Button>
              <Button type="submit" loading={saving}>
                Lưu thông tin
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
