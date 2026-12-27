import { memo, useEffect, useId, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import {
  Heart,
  AlertTriangle,
  RefreshCw,
  X,
  ChevronLeft,
  ChevronRight,
  PackageOpen,
} from 'lucide-react';
import { formatVnd, getStatusMeta } from '../../utils/format.js';
import {
  handleOptimizedImageError,
  isStudioCutoutUrl,
  optimizeImageUrl,
} from '../../utils/imageUrl.js';

const BUTTON_BASE =
  'inline-flex items-center justify-center gap-2 font-sans font-medium tracking-[0.07em] uppercase transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.985] cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100';
const BUTTON_VARIANTS = {
  primary:
    'bg-ink text-canvas hover:bg-neutral-800 hover:shadow-[0_10px_24px_-16px_rgba(17,17,17,0.55)] border border-ink',
  secondary: 'bg-canvas text-ink border border-ink hover:bg-cream',
  ghost: 'bg-transparent text-ink border border-transparent hover:bg-cream',
  bronze:
    'bg-bronze text-ink border border-bronze hover:bg-bronze-text hover:text-canvas hover:border-bronze-text',
  danger: 'bg-red-700 text-canvas border border-red-700 hover:bg-red-800',
  subtle: 'bg-cream text-ink border border-border hover:border-ink hover:bg-canvas',
};
const BUTTON_SIZES = {
  xs: 'min-h-[32px] px-2.5 py-1 text-[11px] whitespace-nowrap',
  sm: 'min-h-[38px] px-3.5 py-2 text-xs',
  md: 'min-h-[42px] px-5 py-2.5 text-xs',
  lg: 'min-h-[48px] px-7 py-3 text-xs',
};

// eslint-disable-next-line react-refresh/only-export-components
export function buttonClasses({ variant = 'primary', size = 'md', className = '' } = {}) {
  return `${BUTTON_BASE} ${BUTTON_VARIANTS[variant] || BUTTON_VARIANTS.primary} ${BUTTON_SIZES[size] || BUTTON_SIZES.md} ${className}`;
}

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  className = '',
  loading = false,
  disabled = false,
  type = 'button',
  ...props
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={buttonClasses({ variant, size, className })}
      {...props}
    >
      {loading && (
        <span
          className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
          aria-hidden="true"
        />
      )}
      {children}
    </button>
  );
}

export function ButtonLink({
  children,
  to,
  variant = 'primary',
  size = 'md',
  className = '',
  ...props
}) {
  return (
    <Link to={to} className={buttonClasses({ variant, size, className })} {...props}>
      {children}
    </Link>
  );
}

export function Input({ label, error, hint, id, className = '', maxLength, ...props }) {
  const effectiveMaxLength = maxLength ?? (props.type === 'password' ? 128 : undefined);
  const generatedId = useId();
  const inputId = id || generatedId;
  const descId = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined;
  return (
    <div className="space-y-1.5">
      {label && (
        <label
          htmlFor={inputId}
          className="block text-xs font-medium tracking-wider text-ink uppercase"
        >
          {label}
          {props.required && (
            <span aria-hidden="true" className="ml-0.5 text-red-700">
              *
            </span>
          )}
        </label>
      )}
      <input
        id={inputId}
        maxLength={effectiveMaxLength}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={descId}
        className={`w-full min-h-[42px] border bg-canvas px-3.5 py-2 text-sm text-ink placeholder:text-muted transition-colors duration-200 hover:border-ink/40 focus:border-ink focus:outline-none ${
          error ? 'border-red-600' : 'border-border'
        } ${className}`}
        {...props}
      />
      {error && (
        <p id={`${inputId}-error`} className="text-xs text-red-700">
          {error}
        </p>
      )}
      {!error && hint && (
        <p id={`${inputId}-hint`} className="text-xs text-muted-strong">
          {hint}
        </p>
      )}
    </div>
  );
}

export function Select({ label, error, id, children, className = '', ...props }) {
  const generatedId = useId();
  const selectId = id || generatedId;
  return (
    <div className="space-y-1.5">
      {label && (
        <label
          htmlFor={selectId}
          className="block text-xs font-medium tracking-wider text-ink uppercase"
        >
          {label}
          {props.required && (
            <span aria-hidden="true" className="ml-0.5 text-red-700">
              *
            </span>
          )}
        </label>
      )}
      <select
        id={selectId}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? `${selectId}-error` : undefined}
        className={`w-full min-h-[42px] border bg-canvas px-3 py-2 text-sm text-ink transition-colors duration-200 hover:border-ink/40 focus:border-ink focus:outline-none ${
          error ? 'border-red-600' : 'border-border'
        } ${className}`}
        {...props}
      >
        {children}
      </select>
      {error && (
        <p id={`${selectId}-error`} className="text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

export function Textarea({ label, error, id, className = '', ...props }) {
  const generatedId = useId();
  const textareaId = id || generatedId;
  return (
    <div className="space-y-1.5">
      {label && (
        <label
          htmlFor={textareaId}
          className="block text-xs font-medium tracking-wider text-ink uppercase"
        >
          {label}
          {props.required && (
            <span aria-hidden="true" className="ml-0.5 text-red-700">
              *
            </span>
          )}
        </label>
      )}
      <textarea
        id={textareaId}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? `${textareaId}-error` : undefined}
        className={`w-full border bg-canvas px-3.5 py-2.5 text-sm text-ink placeholder:text-muted transition-colors duration-200 hover:border-ink/40 focus:border-ink focus:outline-none ${
          error ? 'border-red-600' : 'border-border'
        } ${className}`}
        {...props}
      />
      {error && (
        <p id={`${textareaId}-error`} className="text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

const TONE_CLASSES = {
  green: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  blue: 'border-blue-200 bg-blue-50 text-blue-900',
  sky: 'border-sky-200 bg-sky-50 text-sky-900',
  indigo: 'border-indigo-200 bg-indigo-50 text-indigo-900',
  amber: 'border-amber-200 bg-amber-50 text-amber-900',
  orange: 'border-orange-200 bg-orange-50 text-orange-900',
  red: 'border-red-200 bg-red-50 text-red-900',
  neutral: 'border-border bg-cream text-muted-strong',
};

export function StatusBadge({ status, label, kind = 'auto' }) {
  const meta = getStatusMeta(status, kind);
  return (
    <span
      className={`inline-flex items-center border px-2.5 py-0.5 text-[11px] font-medium tracking-wide whitespace-nowrap ${
        TONE_CLASSES[meta.tone] || TONE_CLASSES.neutral
      }`}
    >
      {label || meta.label}
    </span>
  );
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const INTERACTIVE_TRIGGER_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [role="button"], [tabindex]:not([tabindex="-1"])';

const openOverlayStack = [];
let savedBodyOverflow = '';
let lastActivatedRef = null;
let lastActivatedAt = 0;
let triggerTrackingInstalled = false;

function ensureTriggerTracking() {
  if (triggerTrackingInstalled || typeof document === 'undefined') return;
  triggerTrackingInstalled = true;
  const record = (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const interactive = target.closest(INTERACTIVE_TRIGGER_SELECTOR);
    if (!interactive) return;
    lastActivatedRef = typeof WeakRef === 'function' ? new WeakRef(interactive) : interactive;
    lastActivatedAt = Date.now();
  };
  document.addEventListener('pointerdown', record, true);
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Enter' || event.key === ' ') record(event);
    },
    true
  );
}

ensureTriggerTracking();

function resolveReturnFocusElement(returnFocusTo, container) {
  const explicit =
    returnFocusTo && typeof returnFocusTo === 'object' && 'current' in returnFocusTo
      ? returnFocusTo.current
      : returnFocusTo;
  if (explicit instanceof HTMLElement && explicit.isConnected && !container?.contains(explicit)) {
    return explicit;
  }
  const active = document.activeElement;
  if (
    active instanceof HTMLElement &&
    active.isConnected &&
    active !== document.body &&
    active !== document.documentElement &&
    !container?.contains(active)
  ) {
    return active;
  }
  if (Date.now() - lastActivatedAt <= 2500 && lastActivatedRef) {
    const candidate =
      typeof WeakRef === 'function' && lastActivatedRef instanceof WeakRef
        ? lastActivatedRef.deref()
        : lastActivatedRef;
    if (
      candidate instanceof HTMLElement &&
      candidate.isConnected &&
      !container?.contains(candidate)
    ) {
      return candidate;
    }
  }
  return null;
}

function restoreTriggerFocus(trigger) {
  if (!(trigger instanceof HTMLElement) || !trigger.isConnected) return;
  const attempt = () => {
    if (!trigger.isConnected) return;
    const topOverlay = openOverlayStack[openOverlayStack.length - 1];
    if (topOverlay && !topOverlay.contains(trigger)) return;
    trigger.focus({ preventScroll: true });
  };
  attempt();
  // WebKit/Safari may reset focus to document.body after native <dialog>.close() completes.
  queueMicrotask(() => {
    const active = document.activeElement;
    if (active === document.body || active === document.documentElement || active === null) {
      attempt();
    }
  });
  const restoreWhenUnfocused = () => {
    const active = document.activeElement;
    if (active === document.body || active === document.documentElement || active === null)
      attempt();
  };
  requestAnimationFrame(restoreWhenUnfocused);
  setTimeout(restoreWhenUnfocused, 50);
}

function pushOverlay(el) {
  if (openOverlayStack.length === 0) {
    savedBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  openOverlayStack.push(el);
}

function popOverlay(el) {
  const idx = openOverlayStack.lastIndexOf(el);
  if (idx !== -1) openOverlayStack.splice(idx, 1);
  if (openOverlayStack.length === 0) {
    document.body.style.overflow = savedBodyOverflow;
  }
}

function getVisibleFocusables(container) {
  if (!container) return [];
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
    (el) =>
      el.offsetParent !== null &&
      !el.closest('fieldset:disabled') &&
      !el.closest('[aria-hidden="true"]')
  );
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  size = 'md',
  returnFocusTo = null,
}) {
  const dialogRef = useRef(null);
  const returnFocusToRef = useRef(returnFocusTo);
  const titleId = useId();

  useEffect(() => {
    returnFocusToRef.current = returnFocusTo;
  }, [returnFocusTo]);

  useEffect(() => {
    if (!open || !dialogRef.current) return undefined;
    ensureTriggerTracking();
    const dialog = dialogRef.current;
    const trigger = resolveReturnFocusElement(returnFocusToRef.current, dialog);
    pushOverlay(dialog);
    if (!dialog.open) dialog.showModal();
    if (document.activeElement === dialog || !dialog.contains(document.activeElement)) {
      const focusables = getVisibleFocusables(dialog);
      if (focusables.length > 0) focusables[0].focus({ preventScroll: true });
      else dialog.focus({ preventScroll: true });
    }
    return () => {
      if (dialog.open) dialog.close();
      popOverlay(dialog);
      restoreTriggerFocus(trigger);
    };
  }, [open]);

  const handleKeyDown = (e) => {
    if (!dialogRef.current || openOverlayStack[openOverlayStack.length - 1] !== dialogRef.current)
      return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose?.();
      return;
    }
    if (e.key !== 'Tab') return;
    const focusables = getVisibleFocusables(dialogRef.current);
    if (!focusables.length) {
      e.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey) {
      if (
        document.activeElement === first ||
        document.activeElement === dialogRef.current ||
        !dialogRef.current.contains(document.activeElement)
      ) {
        e.preventDefault();
        last.focus();
      }
    } else if (
      document.activeElement === last ||
      !dialogRef.current.contains(document.activeElement)
    ) {
      e.preventDefault();
      first.focus();
    }
  };
  if (!open) return null;
  const maxWidth =
    size === 'lg'
      ? 'max-w-3xl'
      : size === 'xl'
        ? 'max-w-5xl'
        : size === 'sm'
          ? 'max-w-md'
          : 'max-w-xl';
  return createPortal(
    <dialog
      ref={dialogRef}
      tabIndex={-1}
      aria-labelledby={titleId}
      aria-modal="true"
      onKeyDown={handleKeyDown}
      onCancel={(e) => {
        e.preventDefault();
        if (openOverlayStack[openOverlayStack.length - 1] === dialogRef.current) {
          onClose?.();
        }
      }}
      className="lux-modal-backdrop fixed inset-0 m-0 flex h-[100dvh] max-h-none w-screen max-w-none items-center justify-center border-0 bg-black/45 p-4 text-ink backdrop-blur-[2px] outline-none backdrop:bg-transparent"
      onClick={(e) => {
        if (
          e.target === e.currentTarget &&
          openOverlayStack[openOverlayStack.length - 1] === dialogRef.current
        ) {
          onClose?.();
        }
      }}
    >
      <div
        className={`lux-modal-panel max-h-[90dvh] w-full overflow-y-auto border border-border bg-canvas shadow-2xl ${maxWidth}`}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between border-b border-border bg-canvas px-6 py-4">
          <div>
            <h2 id={titleId} className="font-serif text-2xl font-semibold text-ink">
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 text-xs text-muted-strong">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="flex h-10 w-10 items-center justify-center text-muted hover:text-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </dialog>,
    document.body
  );
}

export function Drawer({
  open,
  onClose,
  title,
  side = 'left',
  className = '',
  children,
  returnFocusTo = null,
}) {
  const panelRef = useRef(null);
  const returnFocusToRef = useRef(returnFocusTo);
  const onCloseRef = useRef(onClose);
  const titleId = useId();

  useEffect(() => {
    returnFocusToRef.current = returnFocusTo;
    onCloseRef.current = onClose;
  }, [returnFocusTo, onClose]);

  useEffect(() => {
    if (!open || !panelRef.current) return undefined;
    ensureTriggerTracking();
    const panel = panelRef.current;
    const trigger = resolveReturnFocusElement(returnFocusToRef.current, panel);
    pushOverlay(panel);

    const focusables = getVisibleFocusables(panel);
    if (focusables.length > 0) focusables[0].focus({ preventScroll: true });
    else panel.focus({ preventScroll: true });

    const onKeyDown = (e) => {
      if (openOverlayStack[openOverlayStack.length - 1] !== panel) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current?.();
        return;
      }
      if (e.key === 'Tab') {
        const items = getVisibleFocusables(panel);
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !panel.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !panel.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      popOverlay(panel);
      restoreTriggerFocus(trigger);
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      className={`lux-modal-backdrop fixed inset-0 z-50 flex bg-black/45 backdrop-blur-[2px] ${side === 'right' ? 'justify-end' : 'justify-start'}`}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-label={title ? undefined : 'Ngăn điều hướng'}
        tabIndex={-1}
        className={`flex h-full w-full max-w-xs flex-col overflow-y-auto bg-canvas shadow-2xl outline-none ${
          side === 'right' ? 'lux-drawer-right' : 'lux-drawer-left'
        } ${className}`}
      >
        {title && (
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <h2 id={titleId} className="font-serif text-xl font-semibold text-ink">
              {title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng ngăn"
              className="flex h-10 w-10 items-center justify-center text-muted hover:text-ink"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        )}
        <div className="flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>,
    document.body
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = 'Xác nhận',
  danger = false,
  requireReason = false,
  reasonLabel = 'Lý do thực hiện',
  reasonPlaceholder = 'Nhập lý do chi tiết...',
  loading = false,
  returnFocusTo = null,
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) {
      setReason('');
      setError('');
    }
  }, [open]);

  const handleClose = () => {
    if (loading) return;
    setReason('');
    setError('');
    onClose?.();
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (loading) return;
    if (requireReason && reason.trim().length < 3) {
      setError('Vui lòng nhập lý do tối thiểu 3 ký tự.');
      return;
    }
    setError('');
    await onConfirm(reason.trim());
  };

  return (
    <Modal open={open} onClose={handleClose} title={title} size="sm" returnFocusTo={returnFocusTo}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {description && <p className="text-sm leading-relaxed text-muted-strong">{description}</p>}
        {requireReason && (
          <Textarea
            label={reasonLabel}
            required
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={reasonPlaceholder}
            error={error}
          />
        )}
        <div className="flex justify-end gap-2.5 pt-2">
          <Button variant="secondary" onClick={handleClose} disabled={loading}>
            Hủy bỏ
          </Button>
          <Button type="submit" variant={danger ? 'danger' : 'primary'} loading={loading}>
            {confirmLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function LoadingSkeleton({ rows = 4, className = '' }) {
  return (
    <div className={`space-y-3 ${className}`} role="status" aria-label="Đang tải dữ liệu">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="lux-shimmer h-12 w-full border border-border-subtle" />
      ))}
    </div>
  );
}

export function ProductGridSkeleton({
  count = 8,
  gridClassName = 'grid grid-cols-2 gap-4 sm:gap-6 lg:grid-cols-4',
}) {
  return (
    <div className={gridClassName} role="status" aria-label="Đang tải sản phẩm">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="space-y-3">
          <div className="lux-shimmer aspect-[3/4] w-full" />
          <div className="lux-shimmer h-3 w-1/3" />
          <div className="lux-shimmer h-4 w-3/4" />
          <div className="lux-shimmer h-4 w-1/2" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({ title = 'Chưa có dữ liệu', description, action }) {
  return (
    <div className="flex flex-col items-center justify-center border border-border bg-cream/40 px-6 py-14 text-center">
      <PackageOpen className="h-10 w-10 stroke-[1.2] text-muted" />
      <h3 className="mt-4 font-serif text-2xl font-medium text-ink">{title}</h3>
      {description && <p className="mt-2 max-w-md text-sm text-muted-strong">{description}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

export function ErrorState({ message = 'Không thể tải dữ liệu.', onRetry }) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center border border-red-200 bg-red-50/40 px-6 py-12 text-center"
    >
      <AlertTriangle className="h-9 w-9 stroke-[1.4] text-red-700" />
      <p className="mt-3 text-sm font-medium text-red-900">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" />
          Thử lại
        </Button>
      )}
    </div>
  );
}

export function Pagination({ pagination, onPageChange }) {
  if (!pagination || pagination.totalPages <= 1) return null;
  const { page, totalPages, total } = pagination;
  const goTo = (nextPage) => {
    onPageChange(nextPage);
    if (typeof window !== 'undefined') {
      const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
      window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
    }
  };
  return (
    <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-border pt-5 text-xs text-muted-strong">
      <span>
        Trang <strong className="text-ink">{page}</strong> / {totalPages} ({total} mục)
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          size="xs"
          disabled={page <= 1}
          onClick={() => goTo(page - 1)}
          aria-label="Trang trước"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Trước
        </Button>
        <Button
          variant="secondary"
          size="xs"
          disabled={page >= totalPages}
          onClick={() => goTo(page + 1)}
          aria-label="Trang sau"
        >
          Sau
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

export const ProductCard = memo(function ProductCard({
  product,
  isWishlisted = false,
  onToggleWishlist,
}) {
  const minP = Number(product.minPrice ?? product.min_price ?? 0);
  const maxP = Number(product.maxPrice ?? product.max_price ?? minP);
  const imgUrl = product.primaryImageUrl || product.primary_image_url;
  const optimizedImgUrl = optimizeImageUrl(imgUrl, { width: 520, quality: 75 });
  const isStudioCutout = isStudioCutoutUrl(imgUrl);
  const inStock =
    product.inStock ?? Number(product.totalAvailable ?? product.total_available ?? 0) > 0;

  return (
    <article className="lux-card-lift group flex flex-col bg-canvas">
      <div className="relative aspect-[3/4] w-full overflow-hidden border border-border-subtle bg-cream/80 transition-colors duration-300 group-hover:border-bronze/55">
        <Link to={`/products/${product.slug}`} className="block h-full w-full">
          {imgUrl ? (
            <img
              src={optimizedImgUrl}
              onError={handleOptimizedImageError(imgUrl)}
              alt={product.name}
              loading="lazy"
              decoding="async"
              className={`lux-img-zoom h-full w-full group-hover:scale-[1.045] ${
                isStudioCutout ? 'object-contain p-3 sm:p-4' : 'object-cover object-center'
              }`}
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center font-serif text-lg tracking-widest text-muted">
              LUCID
            </div>
          )}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 hidden translate-y-full items-center justify-center bg-canvas/92 py-2.5 text-[10px] font-semibold tracking-[0.22em] text-ink uppercase opacity-0 backdrop-blur-sm transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:translate-y-0 group-hover:opacity-100 sm:flex"
          >
            Xem chi tiết
          </span>
        </Link>
        {!inStock && (
          <span className="absolute top-2.5 left-2.5 bg-ink/88 px-2.5 py-1 text-[10px] tracking-[0.14em] text-canvas uppercase backdrop-blur-xs sm:top-3 sm:left-3">
            Hết hàng
          </span>
        )}
        {onToggleWishlist && (
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              onToggleWishlist(product.productId || product.product_id);
            }}
            aria-label={isWishlisted ? 'Bỏ khỏi yêu thích' : 'Thêm vào yêu thích'}
            className="absolute top-2.5 right-2.5 flex h-9 w-9 cursor-pointer items-center justify-center border border-border/70 bg-canvas/92 text-ink backdrop-blur-xs transition-all duration-200 hover:scale-105 hover:border-ink hover:bg-ink hover:text-canvas active:scale-90 sm:top-3 sm:right-3"
          >
            <Heart
              className={`h-4 w-4 transition-transform duration-200 ${isWishlisted ? 'scale-110 fill-red-600 text-red-600' : ''}`}
            />
          </button>
        )}
      </div>

      <div className="mt-3 flex flex-1 flex-col space-y-1 px-0.5 sm:mt-3.5">
        <p className="truncate text-[10px] font-medium tracking-[0.16em] text-bronze-text uppercase sm:text-[11px]">
          {product.brandName || product.brand_name}
        </p>
        <Link
          to={`/products/${product.slug}`}
          className="line-clamp-2 font-serif text-base leading-snug font-medium text-ink transition-colors duration-200 hover:text-bronze-text sm:text-lg"
        >
          {product.name}
        </Link>
        <p className="pt-1 text-xs font-semibold text-ink tabular-nums sm:text-sm">
          {minP === maxP ? formatVnd(minP) : `${formatVnd(minP)} — ${formatVnd(maxP)}`}
          {product.priceBasis === 'SIMULATED_VND' && (
            <span className="ml-2 text-[11px] font-normal text-muted-strong">Giá mô phỏng</span>
          )}
        </p>
      </div>
    </article>
  );
});
