import { useEffect, useState } from 'react';
import { api } from '../../services/apiClient.js';
import { ErrorState, LoadingSkeleton } from '../../components/ui/UIKit.jsx';
import { MembershipHistory } from '../../components/membership/MembershipHistory.jsx';
import { formatVndExact } from '../../utils/format.js';

const TIER_BADGE_STYLES = {
  MEMBER: 'border-neutral-300 bg-neutral-100 text-neutral-800',
  SILVER: 'border-slate-300 bg-slate-100 text-slate-800',
  GOLD: 'border-amber-300 bg-amber-50 text-amber-900',
  DIAMOND: 'border-ink bg-ink text-canvas',
};

export function AccountMembershipPage() {
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState({ loading: true });

  useEffect(() => {
    let active = true;
    setResult({ loading: true });
    api
      .get('/membership/me')
      .then((data) => {
        if (active) setResult(data);
      })
      .catch((error) => {
        if (active) setResult({ error: error.message });
      });
    return () => {
      active = false;
    };
  }, [retry]);

  const { tier, spending, nextTier } = result;
  const currentSpendNum = Number(spending || 0);
  const floorNum = Number(tier?.minimumSpend || 0);
  const targetNum = nextTier ? Number(nextTier.minimumSpend || 0) : currentSpendNum;
  const progressPct = !nextTier
    ? 100
    : targetNum <= floorNum
      ? 100
      : Math.max(
          0,
          Math.min(100, Math.round(((currentSpendNum - floorNum) / (targetNum - floorNum)) * 100))
        );

  return (
    <div className="space-y-6">
      <h2 className="border-b border-border pb-4 font-serif text-3xl font-semibold text-ink">
        Hạng thành viên
      </h2>
      {result.loading ? (
        <LoadingSkeleton rows={4} />
      ) : result.error ? (
        <ErrorState message={result.error} onRetry={() => setRetry((value) => value + 1)} />
      ) : (
        <section
          aria-label="Quyền lợi thành viên"
          className="space-y-5 border border-border bg-canvas p-5 sm:p-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs text-muted-strong">Hạng hiện tại</p>
              <div className="mt-1 flex items-center gap-3">
                <p className="font-serif text-3xl font-semibold text-ink">{tier.name}</p>
                <span
                  className={`inline-flex items-center border px-2.5 py-0.5 text-[11px] font-semibold tracking-wider uppercase ${TIER_BADGE_STYLES[tier.code] || TIER_BADGE_STYLES.MEMBER}`}
                >
                  {tier.code}
                </span>
              </div>
            </div>
            <p className="text-xs text-muted-strong tabular-nums">
              Chi tiêu tính từ đơn COD hoàn thành sau trừ hoàn tiền hàng hóa
            </p>
          </div>
          <dl className="grid gap-4 border-t border-border pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="text-xs text-muted-strong">Chi tiêu hợp lệ</dt>
              <dd className="font-medium tabular-nums">{formatVndExact(spending)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-strong">Giá trị tối đa mỗi đơn</dt>
              <dd className="font-medium tabular-nums">{formatVndExact(tier.orderValueLimit)}</dd>
            </div>
            <div>
              <dt className="text-xs text-muted-strong">Đơn chờ xác nhận tối đa</dt>
              <dd className="font-medium tabular-nums">{tier.pendingOrderLimit ?? 5} đơn</dd>
            </div>
          </dl>
          <div className="space-y-2 border-t border-border pt-4">
            <div className="flex items-center justify-between text-xs text-muted-strong">
              <span>
                {nextTier ? `Tiến độ lên hạng ${nextTier.name}` : 'Tiến độ hạng thành viên'}
              </span>
              <span className="font-medium tabular-nums">{progressPct}%</span>
            </div>
            <div
              role="progressbar"
              aria-label="Tiến độ thăng hạng"
              aria-valuenow={progressPct}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2 w-full overflow-hidden bg-cream"
            >
              <div
                className="h-full bg-ink transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <p className="text-sm text-muted-strong">
              {nextTier
                ? `Còn ${formatVndExact(nextTier.remaining)} để lên hạng ${nextTier.name}.`
                : 'Bạn đang ở hạng cao nhất.'}
            </p>
          </div>
        </section>
      )}
      <section aria-labelledby="account-membership-history" className="space-y-3">
        <h3 id="account-membership-history" className="font-serif text-xl font-semibold">
          Lịch sử thay đổi hạng
        </h3>
        <MembershipHistory endpoint="/membership/me/history" />
      </section>
    </div>
  );
}
