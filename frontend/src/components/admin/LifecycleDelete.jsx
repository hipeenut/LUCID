import { useRef, useState } from 'react';
import { api } from '../../services/apiClient.js';
import { useToast } from '../../contexts/ToastContext.jsx';
import { Button, Input, Modal } from '../ui/UIKit.jsx';

const impactLabels = {
  categories: 'Danh mục',
  products: 'Sản phẩm',
  variants: 'SKU',
  onHand: 'Tồn kho',
  reserved: 'Đang giữ chỗ',
  autoCancelOrders: 'Đơn tự động hủy',
  staffOrders: 'Đơn cần nhân viên xử lý',
  cartItems: 'Dòng giỏ hàng',
  promotions: 'Khuyến mãi',
  receiptCount: 'Phiếu nhập',
};
const actionLabels = {
  deleted: 'Đã xóa',
  archived: 'Đã lưu trữ',
  restored: 'Đã khôi phục',
  blocked: 'Bị chặn',
  DELETE: 'Xóa vĩnh viễn',
  ARCHIVE: 'Lưu trữ',
  BLOCKED: 'Bị chặn',
};

export function LifecycleDelete({ kind, id, name, records, onDone, supplier = false, label }) {
  const toast = useToast();
  const trigger = useRef(null);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState([]);
  const [impact, setImpact] = useState(null);
  const [result, setResult] = useState(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ids = records ? selected : [id];
  const warehouse = supplier || kind === 'suppliers' || kind.startsWith('stock-');
  const endpoint = `/admin/lifecycle/${kind}`;

  function finish() {
    if (busy) return;
    setOpen(false);
    if (records && result) onDone?.();
  }

  function start(event) {
    trigger.current = event.currentTarget;
    setSelected([]);
    setImpact(null);
    setResult(null);
    setError('');
    setReason('');
    setOpen(true);
    if (!records) {
      preview([id]);
    }
  }

  async function preview(targetIds) {
    setBusy(true);
    setError('');
    setImpact(null);
    try {
      const response =
        records && warehouse
          ? await api.post(`/admin/${kind}/delete-batch`, { ids: targetIds, preview: true })
          : supplier
            ? await api.get(`/admin/suppliers/${id}/delete-impact`)
            : await api.post(`${endpoint}/preview`, { ids: targetIds });
      setImpact(response.impact || response.data || response);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event) {
    event.preventDefault();
    if (busy || !impact || !reason.trim()) return;
    setBusy(true);
    setError('');
    try {
      const response =
        records && warehouse
          ? await api.post(`/admin/${kind}/delete-batch`, {
              ids,
              preview: false,
              reason: reason.trim(),
            })
          : supplier
            ? await api.delete(`/admin/suppliers/${id}`, { body: { reason: reason.trim() } })
            : await api.post(`${endpoint}/delete`, { ids, reason: reason.trim() });
      const entries = response.results || response.data?.results || [response.data || response];
      setResult(entries);
      const refused = entries.filter((entry) =>
        ['blocked', 'BLOCKED'].includes(entry.action)
      ).length;
      const summary =
        entries.length > 1
          ? `Đã xử lý ${entries.length - refused}/${entries.length} bản ghi. Bị chặn ${refused}.`
          : [actionLabels[entries[0].action] || entries[0].action, entries[0].reason]
              .filter(Boolean)
              .join(' · ');
      if (entries.every((entry) => ['blocked', 'BLOCKED'].includes(entry.action)))
        toast.error(summary);
      else toast.success(summary);
      if (!records) await onDone?.();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button
        className="admin-archive"
        variant="danger"
        size="xs"
        disabled={records && !records.length}
        onClick={start}
      >
        {label || (records ? 'Xóa hàng loạt' : 'Xóa')}
      </Button>
      <Modal
        open={open}
        title={records ? 'Xóa dữ liệu hàng loạt' : `Xóa ${name || 'bản ghi'}`}
        onClose={finish}
        returnFocusTo={trigger}
      >
        <form className="space-y-4" onSubmit={confirm}>
          {records && !result && (
            <fieldset className="max-h-48 space-y-2 overflow-auto border border-border p-3">
              <legend>Chọn bản ghi trên trang hiện tại (tối đa 100)</legend>
              {records.map((record) => (
                <label key={record.id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={selected.includes(record.id)}
                    disabled={busy || (selected.length >= 100 && !selected.includes(record.id))}
                    onChange={(e) => {
                      setSelected((previous) =>
                        e.target.checked
                          ? [...previous, record.id]
                          : previous.filter((value) => value !== record.id)
                      );
                      setImpact(null);
                    }}
                  />
                  {record.name}
                </label>
              ))}
            </fieldset>
          )}
          {!impact && !result && (
            <Button
              disabled={!ids.length}
              loading={busy}
              variant="secondary"
              onClick={() => preview(ids)}
            >
              Xem trước tác động
            </Button>
          )}
          {impact && !result && (
            <>
              <p className="text-sm">
                {kind.startsWith('stock-')
                  ? 'Chỉ xóa phiếu nháp đủ điều kiện.'
                  : kind === 'users'
                    ? 'Tài khoản bị khóa vẫn giữ lịch sử giao dịch.'
                    : 'Bản ghi sẽ chuyển vào thùng rác. Đơn đủ điều kiện sẽ bị hủy và không tự mở lại khi khôi phục.'}
              </p>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                {Object.entries(impactLabels)
                  .filter(([key]) => impact[key] !== undefined)
                  .map(([key, label]) => (
                    <div key={key} className="border border-border p-2">
                      <dt>{label}</dt>
                      <dd className="font-semibold">{impact[key]}</dd>
                    </div>
                  ))}
              </dl>
              {impact.action && (
                <p>
                  {actionLabels[impact.action]} · {impact.reason}
                </p>
              )}
              {Array.isArray(impact.results) && (
                <ul className="space-y-1 text-sm">
                  {impact.results.map((entry) => (
                    <li key={entry.id}>
                      {entry.id} · {actionLabels[entry.action]} · {entry.reason}
                    </li>
                  ))}
                </ul>
              )}
              <Input
                label="Lý do xử lý"
                required
                maxLength={300}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </>
          )}
          {result && (
            <ul className="space-y-2 text-sm" aria-live="polite">
              {result.map((entry, i) => (
                <li key={entry.id || i} className="border border-border p-2">
                  {entry.id && `${entry.id} · `}
                  {actionLabels[entry.action] || entry.action}
                  {entry.reason && ` — ${entry.reason}`}
                </li>
              ))}
            </ul>
          )}
          {error && (
            <p role="alert" className="text-sm text-red-700">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" disabled={busy} onClick={finish}>
              {result ? 'Đóng' : 'Hủy'}
            </Button>
            {!result && impact && (
              <Button
                variant="danger"
                type="submit"
                disabled={reason.trim().length < (warehouse ? 3 : 1) || impact.action === 'BLOCKED'}
                loading={busy}
              >
                Xác nhận xử lý
              </Button>
            )}
          </div>
        </form>
      </Modal>
    </>
  );
}
