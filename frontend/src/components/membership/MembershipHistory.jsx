import { useEffect, useState } from 'react';
import { EmptyState, ErrorState, LoadingSkeleton, Pagination } from '../ui/UIKit.jsx';
import { api } from '../../services/apiClient.js';
import { formatDateTime, formatVndExact } from '../../utils/format.js';

const REASONS = {
  FINANCIAL_CHANGE: 'Cập nhật chi tiêu',
  CUSTOMER_ROLE: 'Kích hoạt thành viên',
  MEMBERSHIP_MIGRATION: 'Đối chiếu dữ liệu khi nâng cấp',
  CUSTOMER_CREATED: 'Kích hoạt thành viên',
  POLICY_CHANGE: 'Thay đổi chính sách',
  BUSINESS_RESET: 'Khởi tạo lại thành viên',
};

export function MembershipHistory({ endpoint }) {
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState({ loading: true });

  useEffect(() => {
    let active = true;
    setResult({ loading: true });
    api
      .get(endpoint, { query: { page, limit: 10 } })
      .then((data) => {
        if (active) setResult(data);
      })
      .catch((error) => {
        if (active) setResult({ error: error.message });
      });
    return () => {
      active = false;
    };
  }, [endpoint, page, retry]);

  if (result.loading) return <LoadingSkeleton rows={3} />;
  if (result.error)
    return <ErrorState message={result.error} onRetry={() => setRetry((value) => value + 1)} />;

  return (
    <>
      {result.data.length ? (
        <ol className="divide-y divide-border border border-border bg-canvas">
          {result.data.map((entry) => (
            <li
              key={entry.historyId}
              className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 text-sm"
            >
              <div>
                <p className="font-medium">
                  {entry.oldTier ? `${entry.oldTier} → ${entry.newTier}` : entry.newTier}
                </p>
                <p className="text-xs text-muted-strong">
                  {REASONS[entry.reason] || entry.reason} · {formatVndExact(entry.spending)}
                </p>
              </div>
              <time dateTime={entry.createdAt} className="text-xs text-muted-strong">
                {formatDateTime(entry.createdAt)}
              </time>
            </li>
          ))}
        </ol>
      ) : (
        <EmptyState title="Chưa có lịch sử thay đổi hạng" />
      )}
      <Pagination pagination={result.pagination} onPageChange={setPage} />
    </>
  );
}
