import { useEffect, useState } from 'react';
import { api } from '../../services/apiClient.js';
import { useToast } from '../../contexts/ToastContext.jsx';
import {
  Button,
  EmptyState,
  ErrorState,
  Input,
  LoadingSkeleton,
  Modal,
  Pagination,
  Select,
} from '../../components/ui/UIKit.jsx';
import { MembershipHistory } from '../../components/membership/MembershipHistory.jsx';
import { formatVndExact } from '../../utils/format.js';

function normalizeMoneyInput(raw) {
  return String(raw ?? '')
    .trim()
    .replace(/\s+/g, '');
}

const MONEY_PATTERN = /^(0|[1-9][0-9]{0,12})(\.[0-9]{1,2})?$/;

export function AdminMembershipPage() {
  const toast = useToast();
  const [tiers, setTiers] = useState({ loading: true });
  const [customers, setCustomers] = useState({ loading: true });
  const [reload, setReload] = useState(0);
  const [filter, setFilter] = useState({ search: '', tier: '', page: 1 });
  const [searchInput, setSearchInput] = useState('');
  const [edit, setEdit] = useState(null);
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState(null);

  useEffect(() => {
    let active = true;
    setTiers({ loading: true });
    api
      .get('/admin/membership/tiers')
      .then((data) => {
        if (active) setTiers(data);
      })
      .catch((error) => {
        if (active) setTiers({ error: error.message });
      });
    return () => {
      active = false;
    };
  }, [reload]);

  useEffect(() => {
    let active = true;
    setCustomers({ loading: true });
    api
      .get('/admin/membership/customers', {
        query: { ...filter, tier: filter.tier || undefined, limit: 15 },
      })
      .then((data) => {
        if (active) setCustomers(data);
      })
      .catch((error) => {
        if (active) setCustomers({ error: error.message });
      });
    return () => {
      active = false;
    };
  }, [filter, reload]);

  function refresh() {
    setReload((value) => value + 1);
  }

  async function saveTier(event) {
    event.preventDefault();
    const minimumSpend = normalizeMoneyInput(edit.minimumSpend);
    const orderValueLimit = normalizeMoneyInput(edit.orderValueLimit);
    if (!MONEY_PATTERN.test(minimumSpend) || !MONEY_PATTERN.test(orderValueLimit)) {
      toast.error(
        'Số tiền phải là số không âm viết liền (không dùng dấu phân tách hàng nghìn), tối đa 2 chữ số thập phân.'
      );
      return;
    }
    setSaving(true);
    try {
      await api.patch(`/admin/membership/tiers/${edit.code}`, {
        minimumSpend,
        orderValueLimit,
      });
      toast.success('Đã lưu chính sách hạng.');
      setEdit(null);
      refresh();
    } catch (error) {
      toast.error(error.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-8">
      <h1 className="border-b border-border pb-4 font-serif text-3xl font-semibold text-ink">
        Quản lý hạng thành viên
      </h1>

      <section aria-labelledby="membership-policy-title" className="space-y-3">
        <h2 id="membership-policy-title" className="font-serif text-xl font-semibold">
          Chính sách và số khách theo hạng
        </h2>
        {tiers.loading ? (
          <LoadingSkeleton rows={4} />
        ) : tiers.error ? (
          <ErrorState message={tiers.error} onRetry={refresh} />
        ) : (
          <div className="overflow-x-auto border border-border bg-canvas">
            <table className="w-full min-w-[620px] text-left text-sm">
              <thead className="bg-cream/60 text-xs">
                <tr>
                  <th className="p-3">Hạng</th>
                  <th className="p-3">Chi tiêu tối thiểu</th>
                  <th className="p-3">Giá trị đơn tối đa</th>
                  <th className="p-3">Số khách</th>
                  <th className="p-3">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {tiers.data.map((tier) => (
                  <tr key={tier.code}>
                    <th scope="row" data-label="Hạng" className="p-3 font-medium">
                      {tier.name}
                    </th>
                    <td data-label="Chi tiêu tối thiểu" className="p-3">
                      {formatVndExact(tier.minimumSpend)}
                    </td>
                    <td data-label="Giá trị đơn tối đa" className="p-3">
                      {formatVndExact(tier.orderValueLimit)}
                    </td>
                    <td data-label="Số khách" className="p-3">
                      {tier.customerCount}
                    </td>
                    <td data-label="Thao tác" className="p-3">
                      <Button size="xs" variant="subtle" onClick={() => setEdit({ ...tier })}>
                        Chỉnh sửa
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="membership-customers-title" className="space-y-3">
        <h2 id="membership-customers-title" className="font-serif text-xl font-semibold">
          Khách hàng theo hạng
        </h2>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            setFilter((current) => ({ ...current, search: searchInput.trim(), page: 1 }));
          }}
        >
          <Input
            label="Tên hoặc email"
            value={searchInput}
            maxLength={120}
            onChange={(event) => setSearchInput(event.target.value)}
          />
          <Select
            label="Hạng"
            value={filter.tier}
            onChange={(event) =>
              setFilter((current) => ({ ...current, tier: event.target.value, page: 1 }))
            }
          >
            <option value="">Tất cả hạng</option>
            {tiers.data?.map((tier) => (
              <option key={tier.code} value={tier.code}>
                {tier.name}
              </option>
            ))}
          </Select>
          <Button type="submit" variant="subtle">
            Tìm khách hàng
          </Button>
        </form>
        {customers.loading ? (
          <LoadingSkeleton rows={4} />
        ) : customers.error ? (
          <ErrorState message={customers.error} onRetry={refresh} />
        ) : customers.data.length ? (
          <div className="overflow-x-auto border border-border bg-canvas">
            <table className="w-full min-w-[590px] text-left text-sm">
              <thead className="bg-cream/60 text-xs">
                <tr>
                  <th className="p-3">Khách hàng</th>
                  <th className="p-3">Hạng</th>
                  <th className="p-3">Chi tiêu hợp lệ</th>
                  <th className="p-3">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border tabular-nums">
                {customers.data.map((customer) => (
                  <tr key={customer.userId}>
                    <td data-label="Khách hàng" className="p-3">
                      <p className="font-medium">{customer.fullName}</p>
                      <p className="text-xs text-muted-strong">{customer.email}</p>
                    </td>
                    <td data-label="Hạng" className="p-3">
                      {customer.tierName}
                    </td>
                    <td data-label="Chi tiêu hợp lệ" className="p-3">
                      {formatVndExact(customer.spending)}
                    </td>
                    <td data-label="Thao tác" className="p-3">
                      <Button size="xs" variant="subtle" onClick={() => setHistory(customer)}>
                        Lịch sử hạng
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="Không tìm thấy khách hàng phù hợp" />
        )}
        <Pagination
          pagination={customers.pagination}
          onPageChange={(page) => setFilter((current) => ({ ...current, page }))}
        />
      </section>

      <Modal
        open={Boolean(edit)}
        onClose={() => {
          if (!saving) setEdit(null);
        }}
        title={edit ? `Chính sách hạng ${edit.name}` : ''}
      >
        {edit && (
          <form className="space-y-4" onSubmit={saveTier}>
            <Input
              label="Chi tiêu tối thiểu (₫)"
              inputMode="decimal"
              required
              value={edit.minimumSpend}
              readOnly={edit.code === 'MEMBER'}
              hint={
                edit.code === 'MEMBER'
                  ? 'Hạng mặc định cố định ở 0 ₫.'
                  : 'Nhập số liền không dấu phẩy/chấm hàng nghìn, ví dụ 10000000.'
              }
              className={edit.code === 'MEMBER' ? 'bg-cream/60 text-muted-strong' : ''}
              onChange={(event) => setEdit({ ...edit, minimumSpend: event.target.value })}
            />
            <Input
              label="Giá trị tối đa mỗi đơn (₫)"
              inputMode="decimal"
              required
              value={edit.orderValueLimit}
              hint="Nhập số liền, ví dụ 40000000."
              onChange={(event) => setEdit({ ...edit, orderValueLimit: event.target.value })}
            />
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" disabled={saving} onClick={() => setEdit(null)}>
                Hủy
              </Button>
              <Button type="submit" loading={saving} disabled={saving}>
                Lưu chính sách
              </Button>
            </div>
          </form>
        )}
      </Modal>
      <Modal
        open={Boolean(history)}
        onClose={() => setHistory(null)}
        title={history ? `Lịch sử hạng của ${history.fullName}` : ''}
      >
        {history && (
          <MembershipHistory
            key={history.userId}
            endpoint={`/admin/membership/customers/${history.userId}/history`}
          />
        )}
      </Modal>
    </div>
  );
}
