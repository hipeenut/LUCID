import { useCallback, useEffect, useRef, useState } from 'react';
import { Crop, Move, RotateCcw, Trash2, Upload } from 'lucide-react';
import { Button } from '../ui/UIKit.jsx';

const BANNER_TARGET_ASPECT = 16 / 9; // 16:9 horizontal spotlight banner ratio

function computeDefaultCrop(imgWidth, imgHeight, targetAspect = BANNER_TARGET_ASPECT) {
  if (!imgWidth || !imgHeight) return { x: 0, y: 0, width: 1, height: 1 };
  const imgAspect = imgWidth / imgHeight;
  const width = imgAspect >= targetAspect ? Math.min(1, targetAspect / imgAspect) : 1;
  const height = imgAspect >= targetAspect ? 1 : Math.min(1, imgAspect / targetAspect);
  return {
    x: Number(((1 - width) / 2).toFixed(4)),
    y: Number(((1 - height) / 2).toFixed(4)),
    width: Number(width.toFixed(4)),
    height: Number(height.toFixed(4)),
  };
}

function clampCrop(crop) {
  const width = Math.max(0.1, Math.min(1, Number(crop.width) || 1));
  const height = Math.max(0.1, Math.min(1, Number(crop.height) || 1));
  const x = Math.max(0, Math.min(1 - width, Number(crop.x) || 0));
  const y = Math.max(0, Math.min(1 - height, Number(crop.y) || 0));
  return {
    x: Number(x.toFixed(4)),
    y: Number(y.toFixed(4)),
    width: Number(width.toFixed(4)),
    height: Number(height.toFixed(4)),
  };
}

export function BrandBannerCropper({
  imageUrl,
  brandName = '',
  crop,
  onCropChange,
  onFileSelect,
  onRemove,
  disabled = false,
  hideHeaderControls = false,
  title = 'Thêm banner ảnh thương hiệu (không bắt buộc)',
  subtitle = 'Nếu không thêm ảnh banner, thương hiệu sẽ hiển thị nền đen tối giản (tỉ lệ ngang 16:9). Khi tải ảnh, bạn có thể kéo và cắt xén phần ảnh thừa theo khung ngang 16:9 — ảnh gốc luôn được giữ lại để căn chỉnh lại sau.',
  previewLabel = 'Xem trước hiển thị thực tế trên trang chủ (tỉ lệ banner ngang 16:9):',
  previewEyebrow = 'Bộ sưu tập tuyển chọn',
  previewTitle = '',
  previewSubtitle = '',
  ariaLabel = 'Khung cắt ảnh banner',
}) {
  const fileInputRef = useRef(null);
  const stageRef = useRef(null);
  const dragRef = useRef(null);
  const [naturalSize, setNaturalSize] = useState(null);

  useEffect(() => {
    setNaturalSize(null);
  }, [imageUrl]);

  const handleImageLoad = (e) => {
    const w = e.currentTarget.naturalWidth;
    const h = e.currentTarget.naturalHeight;
    if (!w || !h) return;
    setNaturalSize({ width: w, height: h });
    if (!crop) {
      onCropChange(computeDefaultCrop(w, h), { isInitial: true });
    }
  };

  const maxFrame = naturalSize
    ? computeDefaultCrop(naturalSize.width, naturalSize.height)
    : { width: 1, height: 1 };

  const activeCrop = crop ? clampCrop(crop) : { x: 0, y: 0, width: 1, height: 1 };

  // Scale factor (0.35..1.0) relative to max 3:1 frame that fits inside the original image
  const currentScale =
    maxFrame.width > 0 ? Math.max(0.35, Math.min(1, activeCrop.width / maxFrame.width)) : 1;

  const handleScaleChange = (nextScale) => {
    const s = Math.max(0.35, Math.min(1, Number(nextScale)));
    const nextW = maxFrame.width * s;
    const nextH = maxFrame.height * s;
    const centerX = activeCrop.x + activeCrop.width / 2;
    const centerY = activeCrop.y + activeCrop.height / 2;
    onCropChange(
      clampCrop({
        x: centerX - nextW / 2,
        y: centerY - nextH / 2,
        width: nextW,
        height: nextH,
      })
    );
  };

  const handleResetCrop = () => {
    if (!naturalSize) return;
    onCropChange(computeDefaultCrop(naturalSize.width, naturalSize.height));
  };

  const handlePointerDown = (e) => {
    if (disabled || !stageRef.current) return;
    e.preventDefault();
    const rect = stageRef.current.getBoundingClientRect();
    dragRef.current = {
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: activeCrop.x,
      startY: activeCrop.y,
      stageW: rect.width,
      stageH: rect.height,
    };
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Synthetic touch/pointer events in some browsers do not register an active pointerId.
    }
  };

  const handlePointerMove = useCallback(
    (e) => {
      if (!dragRef.current) return;
      const { startClientX, startClientY, startX, startY, stageW, stageH } = dragRef.current;
      if (!stageW || !stageH) return;
      const dx = (e.clientX - startClientX) / stageW;
      const dy = (e.clientY - startClientY) / stageH;
      onCropChange(
        clampCrop({
          x: startX + dx,
          y: startY + dy,
          width: activeCrop.width,
          height: activeCrop.height,
        })
      );
    },
    [activeCrop.width, activeCrop.height, onCropChange]
  );

  const handlePointerUp = (e) => {
    if (dragRef.current) {
      dragRef.current = null;
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    }
  };

  const maxX = Math.max(0, Number((1 - activeCrop.width).toFixed(4)));
  const maxY = Math.max(0, Number((1 - activeCrop.height).toFixed(4)));

  return (
    <div className="space-y-3 border border-border bg-cream/35 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-1.5 text-xs font-semibold tracking-wider text-ink uppercase">
            <Crop className="h-3.5 w-3.5 text-bronze-text" aria-hidden="true" />
            {title}
          </p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-muted-strong">{subtitle}</p>
        </div>
        {!hideHeaderControls && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              onChange={(e) => {
                const picked = e.target.files?.[0];
                if (picked && onFileSelect) onFileSelect(picked);
                e.target.value = '';
              }}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={disabled}
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              {imageUrl ? 'Chọn ảnh khác' : 'Chọn ảnh banner'}
            </Button>
            {imageUrl && onRemove && (
              <Button
                type="button"
                variant="subtle"
                size="sm"
                disabled={disabled}
                onClick={onRemove}
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Xóa banner
              </Button>
            )}
          </div>
        )}
      </div>

      {imageUrl ? (
        <div className="space-y-3">
          {/* Interactive Crop Stage over Original Image */}
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-strong">
              <span className="inline-flex items-center gap-1 font-medium text-ink">
                <Move className="h-3.5 w-3.5 text-bronze-text" aria-hidden="true" />
                Kéo khung sáng trên ảnh gốc để chọn vùng hiển thị banner
                {naturalSize && ` (${naturalSize.width}×${naturalSize.height}px)`}
              </span>
              <button
                type="button"
                disabled={disabled || !naturalSize}
                onClick={handleResetCrop}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-bronze-text hover:underline disabled:opacity-40"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                Đặt lại mặc định
              </button>
            </div>

            <div className="flex justify-center overflow-hidden border border-border bg-neutral-950 p-2">
              <div
                ref={stageRef}
                className="relative inline-block max-h-[280px] touch-none select-none"
              >
                <img
                  src={imageUrl}
                  alt="Ảnh banner gốc để căn chỉnh cắt xén"
                  onLoad={handleImageLoad}
                  draggable={false}
                  className="block max-h-[264px] w-auto max-w-full object-contain opacity-40"
                />
                {/* Highlighted Crop Box */}
                <div
                  role="application"
                  aria-label={ariaLabel}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  style={{
                    left: `${activeCrop.x * 100}%`,
                    top: `${activeCrop.y * 100}%`,
                    width: `${activeCrop.width * 100}%`,
                    height: `${activeCrop.height * 100}%`,
                  }}
                  className="absolute cursor-grab touch-none overflow-hidden border-2 border-bronze shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] active:cursor-grabbing"
                >
                  <img
                    src={imageUrl}
                    alt=""
                    aria-hidden="true"
                    draggable={false}
                    style={{
                      width: `${100 / activeCrop.width}%`,
                      height: `${100 / activeCrop.height}%`,
                      maxWidth: 'none',
                      transform: `translate(${-activeCrop.x * 100}%, ${-activeCrop.y * 100}%)`,
                    }}
                    className="pointer-events-none block"
                  />
                  {/* Rule of thirds visual guide */}
                  <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                    <div className="border-r border-b border-white/25" />
                    <div className="border-r border-b border-white/25" />
                    <div className="border-b border-white/25" />
                    <div className="border-r border-b border-white/25" />
                    <div className="border-r border-b border-white/25" />
                    <div className="border-b border-white/25" />
                    <div className="border-r border-white/25" />
                    <div className="border-r border-white/25" />
                    <div />
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Precision Sliders for Zoom & Pan */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="block text-[11px] text-muted-strong">
              <span className="flex justify-between">
                <span>Thu phóng vùng cắt</span>
                <span className="font-mono text-ink">{Math.round(currentScale * 100)}%</span>
              </span>
              <input
                type="range"
                min={0.35}
                max={1}
                step={0.01}
                disabled={disabled || !naturalSize}
                value={currentScale}
                onChange={(e) => handleScaleChange(e.target.value)}
                className="mt-1 w-full accent-ink"
              />
            </label>

            <label className="block text-[11px] text-muted-strong">
              <span className="flex justify-between">
                <span>Dịch ngang (Trái ↔ Phải)</span>
                <span className="font-mono text-ink">
                  {maxX > 0 ? `${Math.round((activeCrop.x / maxX) * 100)}%` : 'Giữa'}
                </span>
              </span>
              <input
                type="range"
                min={0}
                max={maxX || 0.0001}
                step={0.005}
                disabled={disabled || maxX <= 0}
                value={Math.min(activeCrop.x, maxX)}
                onChange={(e) =>
                  onCropChange(clampCrop({ ...activeCrop, x: Number(e.target.value) }))
                }
                className="mt-1 w-full accent-ink disabled:opacity-40"
              />
            </label>

            <label className="block text-[11px] text-muted-strong">
              <span className="flex justify-between">
                <span>Dịch dọc (Trên ↕ Dưới)</span>
                <span className="font-mono text-ink">
                  {maxY > 0 ? `${Math.round((activeCrop.y / maxY) * 100)}%` : 'Giữa'}
                </span>
              </span>
              <input
                type="range"
                min={0}
                max={maxY || 0.0001}
                step={0.005}
                disabled={disabled || maxY <= 0}
                value={Math.min(activeCrop.y, maxY)}
                onChange={(e) =>
                  onCropChange(clampCrop({ ...activeCrop, y: Number(e.target.value) }))
                }
                className="mt-1 w-full accent-ink disabled:opacity-40"
              />
            </label>
          </div>

          {/* Exact 16:9 Live Storefront Preview */}
          <div>
            <p className="mb-1 text-[11px] font-medium text-muted-strong">{previewLabel}</p>
            <div className="relative aspect-video w-full overflow-hidden border border-border bg-[#0A0A0A] text-canvas">
              <img
                src={imageUrl}
                alt="Xem trước banner sau cắt xén"
                style={{
                  width: `${100 / activeCrop.width}%`,
                  height: `${100 / activeCrop.height}%`,
                  maxWidth: 'none',
                  transform: `translate(${-activeCrop.x * 100}%, ${-activeCrop.y * 100}%)`,
                }}
                className="pointer-events-none block opacity-45"
              />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/80 via-black/55 to-black/80" />
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
                <p className="text-[9px] tracking-[0.25em] text-bronze uppercase">
                  {previewEyebrow}
                </p>
                <p className="mt-1 font-serif text-xl font-semibold sm:text-2xl">
                  {previewTitle || brandName || 'Tên thương hiệu'}
                </p>
                {previewSubtitle && (
                  <p className="mt-1.5 max-w-md truncate text-xs text-neutral-300">
                    {previewSubtitle}
                  </p>
                )}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="relative flex aspect-video w-full flex-col items-center justify-center border border-border bg-[#0A0A0A] px-4 text-center text-canvas">
          <p className="text-[9px] tracking-[0.25em] text-bronze uppercase">Chưa chọn ảnh banner</p>
          <p className="mt-1 font-serif text-xl font-semibold sm:text-2xl">
            {brandName || 'Tên thương hiệu'}
          </p>
          <p className="mt-1 text-[11px] text-neutral-400">
            Hiển thị nền đen tối giản 16:9 (không dùng ảnh)
          </p>
        </div>
      )}
    </div>
  );
}
