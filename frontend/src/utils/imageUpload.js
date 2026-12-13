const VERCEL_SAFE_MAX_BYTES = Math.floor(3.5 * 1024 * 1024); // Stay safely below Vercel 4.5 MB serverless payload cap

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality);
  });
}

function loadImageElement(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Không thể đọc dữ liệu ảnh để tối ưu tải lên.'));
    };
    img.src = url;
  });
}

/**
 * Automatically optimizes oversized PNG/JPEG images (> 3.5 MB, e.g. high-res AI PNGs)
 * into crisp WebP/JPEG in-browser so uploads never hit Vercel's 4.5 MB payload cap.
 */
export async function prepareImageFileForUpload(
  file,
  { maxBytes = VERCEL_SAFE_MAX_BYTES, maxDimension = 2400 } = {}
) {
  if (!file || typeof window === 'undefined' || file.size <= maxBytes) {
    return file;
  }

  const img = await loadImageElement(file);
  const scale = Math.min(1, maxDimension / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
  const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return file;
  ctx.drawImage(img, 0, 0, width, height);

  const baseName = String(file.name || 'image').replace(/\.[^.]+$/, '');
  const attempts = [
    { mime: 'image/webp', ext: '.webp', quality: 0.9 },
    { mime: 'image/webp', ext: '.webp', quality: 0.82 },
    { mime: 'image/jpeg', ext: '.jpg', quality: 0.86 },
    { mime: 'image/jpeg', ext: '.jpg', quality: 0.76 },
  ];

  let smallest = null;
  for (const attempt of attempts) {
    const blob = await canvasToBlob(canvas, attempt.mime, attempt.quality);
    if (!blob || blob.size === 0) continue;
    if (!smallest || blob.size < smallest.blob.size) {
      smallest = { blob, ...attempt };
    }
    if (blob.size <= maxBytes) {
      return new File([blob], `${baseName}${attempt.ext}`, { type: attempt.mime });
    }
  }

  if (smallest && smallest.blob.size < file.size) {
    return new File([smallest.blob], `${baseName}${smallest.ext}`, { type: smallest.mime });
  }
  return file;
}

export function formatFileSize(bytes) {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
