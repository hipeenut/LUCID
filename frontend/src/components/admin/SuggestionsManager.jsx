import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { api } from '../../services/apiClient.js';
import { Button, Input, LoadingSkeleton } from '../ui/UIKit.jsx';

export const MAX_SUGGESTIONS = 15;

export function SuggestionsManager({
  draft,
  onAdd,
  onMove,
  onRemove,
  layout = 'split',
  maxSlots = MAX_SUGGESTIONS,
  active = true,
}) {
  const [search, setSearch] = useState('');
  const [candidates, setCandidates] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);

  useEffect(() => {
    if (!active) return undefined;
    const controller = new AbortController();
    let cancelled = false;
    const timer = window.setTimeout(
      async () => {
        setSearchLoading(true);
        try {
          const res = await api.get('/admin/products', {
            signal: controller.signal,
            query: {
              status: 'ACTIVE',
              search: search.trim(),
              limit: layout === 'modal' ? 12 : 30,
            },
          });
          if (!cancelled) setCandidates(res?.data || []);
        } catch {
          if (!cancelled && !controller.signal.aborted) setCandidates([]);
        } finally {
          if (!cancelled && !controller.signal.aborted) setSearchLoading(false);
        }
      },
      search.trim() ? 220 : 0
    );
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [search, active, layout]);

  const isModal = layout === 'modal';

  return (
    <div className={isModal ? 'space-y-4' : 'grid grid-cols-1 gap-6 lg:grid-cols-12'}>
      <div className={isModal ? '' : 'space-y-3 lg:col-span-6'}>
        <h2 className="text-xs font-semibold tracking-wider text-ink uppercase">
          {isModal
            ? `Danh sách đang chọn (${draft.length}/${maxSlots})`
            : `Đang trưng bày theo thứ tự (${draft.length}/${maxSlots})`}
        </h2>
        {draft.length === 0 ? (
          <p className="mt-2 border border-dashed border-border bg-canvas p-5 text-xs text-muted-strong">
            Chưa chọn sản phẩm gợi ý nào. Tìm và chọn tối đa {maxSlots} sản phẩm đang bán (ACTIVE).
          </p>
        ) : (
          <ul
            className={`mt-2 divide-y divide-border border border-border bg-canvas ${
              isModal ? 'max-h-52 overflow-y-auto' : ''
            }`}
          >
            {draft.map((item, idx) => (
              <li
                key={item.productId}
                className="flex items-center justify-between gap-3 p-2.5 text-xs"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center bg-ink font-mono text-[11px] font-semibold text-canvas">
                    {idx + 1}
                  </span>
                  {item.primaryImageUrl ? (
                    <img
                      src={item.primaryImageUrl}
                      alt={item.name}
                      loading="lazy"
                      decoding="async"
                      className="h-10 w-8 shrink-0 border border-border object-cover"
                    />
                  ) : (
                    <div className="h-10 w-8 shrink-0 border border-border bg-cream" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">{item.name}</p>
                    <p className="truncate text-[11px] text-muted-strong">
                      {item.brandName} • {item.categoryName}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    size="xs"
                    variant="subtle"
                    disabled={idx === 0}
                    onClick={() => onMove(idx, -1)}
                    aria-label={`Đưa ${item.name} lên`}
                  >
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  <Button
                    size="xs"
                    variant="subtle"
                    disabled={idx === draft.length - 1}
                    onClick={() => onMove(idx, 1)}
                    aria-label={`Đưa ${item.name} xuống`}
                  >
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  <Button
                    size="xs"
                    variant="subtle"
                    onClick={() => onRemove(item.productId)}
                    aria-label={`Gỡ ${item.name}`}
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div
        className={isModal ? 'space-y-2 border-t border-border pt-3' : 'space-y-3 lg:col-span-6'}
      >
        <h2 className="text-xs font-semibold tracking-wider text-ink uppercase">
          Tìm sản phẩm đang bán (ACTIVE) để thêm
        </h2>
        <Input
          aria-label="Tìm sản phẩm đang bán để thêm vào gợi ý"
          placeholder="Nhập tên sản phẩm hoặc thương hiệu..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {searchLoading ? (
          <LoadingSkeleton rows={isModal ? 3 : 4} />
        ) : candidates.length === 0 ? (
          <p className="py-4 text-xs text-muted-strong">Không tìm thấy sản phẩm ACTIVE phù hợp.</p>
        ) : (
          <div
            className={`divide-y divide-border overflow-y-auto border border-border bg-canvas ${
              isModal ? 'max-h-40' : 'max-h-[540px]'
            }`}
          >
            {candidates.map((cand) => {
              const picked = draft.some((d) => String(d.productId) === String(cand.productId));
              const full = draft.length >= maxSlots;
              return (
                <div
                  key={cand.productId}
                  className="flex items-center justify-between gap-3 p-2.5 text-xs"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    {cand.primaryImageUrl ? (
                      <img
                        src={cand.primaryImageUrl}
                        alt={cand.name}
                        loading="lazy"
                        decoding="async"
                        className="h-10 w-8 shrink-0 border border-border object-cover"
                      />
                    ) : (
                      <div className="h-10 w-8 shrink-0 border border-border bg-cream" />
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ink">{cand.name}</p>
                      <p className="truncate text-[11px] text-muted-strong">
                        {cand.brandName} • {cand.categoryName}
                      </p>
                    </div>
                  </div>
                  <Button
                    size="xs"
                    variant={picked ? 'secondary' : 'primary'}
                    disabled={picked || full}
                    onClick={() => onAdd(cand)}
                  >
                    {picked ? 'Đã chọn' : '+ Thêm'}
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
