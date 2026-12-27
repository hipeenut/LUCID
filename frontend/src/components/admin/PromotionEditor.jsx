import { useEffect, useState } from 'react';
import { api } from '../../services/apiClient.js';
import { useToast } from '../../contexts/ToastContext.jsx';
import {
  Button,
  ErrorState,
  Input,
  LoadingSkeleton,
  Modal,
  Select,
  Textarea,
} from '../ui/UIKit.jsx';
import { PROMO_TYPE_LABELS, getStatusMeta } from '../../utils/format.js';

const localDate = (value) => {
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const initial = () => ({
  name: '',
  description: '',
  type: 'PERCENTAGE',
  discountType: 'PERCENT',
  discountValue: '15',
  minOrderValue: '0',
  maxDiscount: '',
  startAt: localDate(Date.now()),
  endAt: localDate(Date.now() + 30 * 86400000),
  usageLimit: '',
  perUserLimit: '',
  priority: 10,
  status: 'DRAFT',
  products: [],
  gifts: [],
  voucherCode: '',
});

export function PromotionEditor({ promotionId, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState(null);
  const [initialStatus, setInitialStatus] = useState('DRAFT');
  const [locked, setLocked] = useState(false);
  const [skus, setSkus] = useState([]);
  const [skuCache, setSkuCache] = useState(() => new Map());
  const [search, setSearch] = useState('');
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const mergeSkuCache = (list) => {
    setSkuCache((prev) => {
      const next = new Map(prev);
      for (const s of list || []) next.set(String(s.variantId), s);
      return next;
    });
  };

  useEffect(() => {
    let active = true;
    Promise.all([
      promotionId ? api.get(`/admin/promotions/${promotionId}`) : Promise.resolve(null),
      api.get('/admin/variants/search', { query: { limit: 80 } }),
    ])
      .then(([p, s]) => {
        if (!active) return;
        setLocked(Boolean(p?.hasHistory));
        setInitialStatus(p?.status || 'DRAFT');
        setForm(
          p
            ? {
                ...p,
                description: p.description || '',
                maxDiscount: p.maxDiscount ?? '',
                usageLimit: p.usageLimit ?? '',
                perUserLimit: p.perUserLimit ?? '',
                startAt: localDate(p.startAt),
                endAt: localDate(p.endAt),
                voucherCode: p.vouchers?.[0]?.code || '',
              }
            : initial()
        );
        const list = s.data || [];
        setSkus(list);
        mergeSkuCache(list);
      })
      .catch((err) => {
        if (active) setError(err.message);
      });
    return () => {
      active = false;
    };
  }, [promotionId]);
  const change = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));
  const changeType = (type) =>
    setForm((prev) => ({
      ...prev,
      type,
      discountType:
        type === 'BUY_X_GET_Y' ? 'GIFT' : type === 'FREE_SHIPPING' ? 'FREE_SHIP' : 'PERCENT',
      discountValue: type === 'BUY_X_GET_Y' ? '0' : type === 'FREE_SHIPPING' ? '30000' : '15',
    }));
  useEffect(() => {
    if (!search.trim()) return undefined;
    const controller = new AbortController();
    let active = true;
    const timer = window.setTimeout(async () => {
      try {
        const list =
          (
            await api.get('/admin/variants/search', {
              signal: controller.signal,
              query: { q: search.trim(), limit: 80 },
            })
          ).data || [];
        if (active) {
          setSkus(list);
          mergeSkuCache(list);
        }
      } catch (err) {
        if (active && !controller.signal.aborted) toast.error(err.message);
      }
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);
  const skuSelect = (label, value, onChange) => {
    const cached = value ? skuCache.get(String(value)) : null;
    const missing = value && !skus.some((s) => String(s.variantId) === String(value));
    return (
      <Select label={label} required value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Chọn SKU</option>
        {missing && (
          <option value={value}>
            {cached ? `${cached.sku} — ${cached.productName}` : `SKU #${value}`}
          </option>
        )}
        {skus.map((s) => (
          <option key={s.variantId} value={s.variantId}>
            {s.sku} — {s.productName}
          </option>
        ))}
      </Select>
    );
  };
  const updateRow = (kind, index, key, value) =>
    change(
      kind,
      form[kind].map((r, i) => (i === index ? { ...r, [key]: value } : r))
    );
  const submit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      if (new Date(form.startAt) >= new Date(form.endAt))
        throw new Error('Thời điểm kết thúc phải sau thời điểm bắt đầu.');
      const body = {
        name: form.name.trim(),
        description: form.description.trim() || null,
        endAt: new Date(form.endAt).toISOString(),
        usageLimit: form.usageLimit === '' ? null : Number(form.usageLimit),
        perUserLimit: form.perUserLimit === '' ? null : Number(form.perUserLimit),
        priority: Number(form.priority),
        status: form.status,
      };
      if (!locked)
        Object.assign(body, {
          type: form.type,
          discountType: form.discountType,
          discountValue: String(form.discountValue),
          minOrderValue: String(form.minOrderValue),
          maxDiscount: form.maxDiscount === '' ? null : String(form.maxDiscount),
          startAt: new Date(form.startAt).toISOString(),
          products: ['PERCENTAGE', 'FLASH_SALE'].includes(form.type)
            ? form.products.map((r) => ({
                variantId: r.variantId,
                quantityLimit:
                  r.quantityLimit === '' || r.quantityLimit == null
                    ? null
                    : Number(r.quantityLimit),
              }))
            : [],
          gifts:
            form.type === 'BUY_X_GET_Y'
              ? form.gifts.map((r) => ({
                  buyVariantId: r.buyVariantId,
                  giftVariantId: r.giftVariantId,
                  buyQty: Number(r.buyQty),
                  giftQty: Number(r.giftQty),
                  maxGiftPerOrder:
                    r.maxGiftPerOrder === '' || r.maxGiftPerOrder == null
                      ? null
                      : Number(r.maxGiftPerOrder),
                }))
              : [],
          ...(form.type === 'VOUCHER' && form.voucherCode
            ? { voucherCode: form.voucherCode.trim().toUpperCase() }
            : {}),
        });
      if (promotionId) await api.patch(`/admin/promotions/${promotionId}`, body);
      else await api.post('/admin/promotions', body);
      toast.success('Đã lưu chương trình khuyến mãi.');
      await onSaved();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open
      onClose={() => !saving && onClose()}
      title={promotionId ? 'Chỉnh sửa khuyến mãi' : 'Tạo chương trình khuyến mãi'}
      size="lg"
    >
      {error && (
        <div role="alert">
          <ErrorState message={error} />
        </div>
      )}
      {!form ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <Input
            label="Tên chương trình"
            required
            minLength={2}
            maxLength={180}
            value={form.name}
            onChange={(e) => change('name', e.target.value)}
          />
          <Textarea
            label="Mô tả"
            value={form.description}
            onChange={(e) => change('description', e.target.value)}
          />
          {locked && (
            <p className="text-sm text-muted-strong">
              Đã có lịch sử sử dụng. Các điều kiện giảm giá và SKU được khóa để bảo toàn giao dịch
              cũ.
            </p>
          )}
          <fieldset disabled={locked} className="space-y-4 disabled:opacity-70">
            <Select
              label="Loại khuyến mãi"
              value={form.type}
              onChange={(e) => changeType(e.target.value)}
            >
              {Object.entries(PROMO_TYPE_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
            {!['BUY_X_GET_Y', 'FREE_SHIPPING'].includes(form.type) && (
              <Select
                label="Kiểu giảm"
                value={form.discountType}
                onChange={(e) => change('discountType', e.target.value)}
              >
                <option value="PERCENT">Phần trăm</option>
                {form.type !== 'PERCENTAGE' && (
                  <option value="FIXED_AMOUNT">Số tiền cố định</option>
                )}
              </Select>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Giá trị giảm"
                type="number"
                min="0"
                step="0.01"
                required
                value={form.discountValue}
                onChange={(e) => change('discountValue', e.target.value)}
              />
              <Input
                label="Đơn tối thiểu (VND)"
                type="number"
                min="0"
                required
                value={form.minOrderValue}
                onChange={(e) => change('minOrderValue', e.target.value)}
              />
              <Input
                label="Giảm tối đa (VND)"
                type="number"
                min="0"
                value={form.maxDiscount}
                onChange={(e) => change('maxDiscount', e.target.value)}
              />
              <Input
                label="Bắt đầu"
                type="datetime-local"
                required
                value={form.startAt}
                onChange={(e) => change('startAt', e.target.value)}
              />
            </div>
            {form.type === 'VOUCHER' && (
              <Input
                label="Mã voucher"
                required
                value={form.voucherCode}
                onChange={(e) => change('voucherCode', e.target.value)}
              />
            )}
            {['PERCENTAGE', 'FLASH_SALE', 'BUY_X_GET_Y'].includes(form.type) && (
              <Input label="Tìm SKU" value={search} onChange={(e) => setSearch(e.target.value)} />
            )}
            {['PERCENTAGE', 'FLASH_SALE'].includes(form.type) && (
              <div className="space-y-3">
                {form.products.map((r, i) => (
                  <div key={i} className="space-y-2 border border-border p-3">
                    {skuSelect(`SKU áp dụng ${i + 1}`, r.variantId, (v) =>
                      updateRow('products', i, 'variantId', v)
                    )}
                    {form.type === 'FLASH_SALE' && (
                      <Input
                        label={`Giới hạn SKU ${i + 1}`}
                        type="number"
                        min="1"
                        value={r.quantityLimit ?? ''}
                        onChange={(e) => updateRow('products', i, 'quantityLimit', e.target.value)}
                      />
                    )}
                    <Button
                      variant="ghost"
                      onClick={() =>
                        change(
                          'products',
                          form.products.filter((_, j) => j !== i)
                        )
                      }
                    >
                      Bỏ SKU
                    </Button>
                  </div>
                ))}
                <Button
                  variant="secondary"
                  onClick={() =>
                    change('products', [...form.products, { variantId: '', quantityLimit: '' }])
                  }
                >
                  Thêm SKU áp dụng
                </Button>
              </div>
            )}
            {form.type === 'BUY_X_GET_Y' && (
              <div className="space-y-3">
                {form.gifts.map((r, i) => (
                  <div key={i} className="space-y-2 border border-border p-3">
                    {skuSelect(`SKU mua ${i + 1}`, r.buyVariantId, (v) =>
                      updateRow('gifts', i, 'buyVariantId', v)
                    )}
                    {skuSelect(`SKU tặng ${i + 1}`, r.giftVariantId, (v) =>
                      updateRow('gifts', i, 'giftVariantId', v)
                    )}
                    {['buyQty', 'giftQty', 'maxGiftPerOrder'].map((key, j) => (
                      <Input
                        key={key}
                        label={['Số lượng mua', 'Số lượng tặng', 'Tối đa quà mỗi đơn'][j]}
                        type="number"
                        min="1"
                        required={j < 2}
                        value={r[key] ?? ''}
                        onChange={(e) => updateRow('gifts', i, key, e.target.value)}
                      />
                    ))}
                    <Button
                      variant="ghost"
                      onClick={() =>
                        change(
                          'gifts',
                          form.gifts.filter((_, j) => j !== i)
                        )
                      }
                    >
                      Bỏ cặp quà
                    </Button>
                  </div>
                ))}
                <Button
                  variant="secondary"
                  onClick={() =>
                    change('gifts', [
                      ...form.gifts,
                      {
                        buyVariantId: '',
                        giftVariantId: '',
                        buyQty: 1,
                        giftQty: 1,
                        maxGiftPerOrder: '',
                      },
                    ])
                  }
                >
                  Thêm cặp quà
                </Button>
              </div>
            )}
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Kết thúc"
              type="datetime-local"
              required
              value={form.endAt}
              onChange={(e) => change('endAt', e.target.value)}
            />
            <Input
              label="Giới hạn tổng lượt"
              type="number"
              min="1"
              value={form.usageLimit}
              onChange={(e) => change('usageLimit', e.target.value)}
            />
            <Input
              label="Giới hạn mỗi khách"
              type="number"
              min="1"
              value={form.perUserLimit}
              onChange={(e) => change('perUserLimit', e.target.value)}
            />
            <Input
              label="Độ ưu tiên"
              type="number"
              min="0"
              required
              value={form.priority}
              onChange={(e) => change('priority', e.target.value)}
            />
          </div>
          <Select
            label="Trạng thái"
            value={form.status}
            onChange={(e) => change('status', e.target.value)}
          >
            {(initialStatus === 'ENDED'
              ? ['ENDED']
              : !promotionId || initialStatus === 'DRAFT'
                ? ['DRAFT', 'ACTIVE', 'PAUSED', 'ENDED']
                : ['ACTIVE', 'PAUSED', 'ENDED']
            ).map((s) => (
              <option key={s} value={s}>
                {getStatusMeta(s).label}
              </option>
            ))}
          </Select>
          <Button type="submit" loading={saving}>
            Lưu chương trình
          </Button>
        </form>
      )}
    </Modal>
  );
}
