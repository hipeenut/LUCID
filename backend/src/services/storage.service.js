import sharp from 'sharp';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

/** Kiểm tra magic bytes thực tế (không tin phần mở rộng hay header client gửi lên) */
function detectImageType(buffer) {
  if (!buffer || buffer.length < 12) return null;
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: '.png' };
  }
  // WebP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp', ext: '.webp' };
  }
  return null;
}

async function uploadToCloudinary(buffer, detected) {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  const folder = process.env.CLOUDINARY_FOLDER || 'lucid/products';

  if (!cloudName || !apiKey || !apiSecret) {
    throw new AppError(
      500,
      'STORAGE_NOT_CONFIGURED',
      'Thiếu biến môi trường Cloudinary cho chế độ STORAGE_DRIVER=cloudinary.'
    );
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const signaturePayload = `folder=${folder}&timestamp=${timestamp}${apiSecret}`;
  const signature = crypto.createHash('sha1').update(signaturePayload).digest('hex');

  const form = new FormData();
  form.append(
    'file',
    new Blob([buffer], { type: detected.mime }),
    `${crypto.randomUUID()}${detected.ext}`
  );
  form.append('folder', folder);
  form.append('timestamp', String(timestamp));
  form.append('api_key', apiKey);
  form.append('signature', signature);

  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(15000),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.secure_url) {
    throw new AppError(502, 'STORAGE_UPLOAD_FAILED', 'Tải ảnh lên Cloudinary thất bại.');
  }
  return {
    url: payload.secure_url,
    mime: detected.mime,
  };
}

const NETLIFY_BLOB_STORE_NAME = 'lucid-product-uploads';
const SAFE_UPLOAD_KEY_REGEX = /^[a-f0-9-]{8,64}\.(jpg|png|webp)$/i;

async function getNetlifyBlobStore() {
  const { getStore } = await import('@netlify/blobs');
  return getStore({ name: NETLIFY_BLOB_STORE_NAME });
}

async function uploadToNetlifyBlobs(buffer, detected) {
  const store = await getNetlifyBlobStore();
  const key = `${crypto.randomUUID()}${detected.ext}`;
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  await store.set(key, arrayBuffer, {
    metadata: { contentType: detected.mime },
  });
  return {
    url: `/api/v1/uploads/${key}`,
    mime: detected.mime,
  };
}

async function uploadToVercelBlob(buffer, detected) {
  const { put } = await import('@vercel/blob');
  const pathname = `products/${crypto.randomUUID()}${detected.ext}`;
  const blob = await put(pathname, buffer, {
    access: 'public',
    contentType: detected.mime,
  });
  return {
    url: blob.url,
    mime: detected.mime,
  };
}

function getSupabaseStorageConfig() {
  const baseUrl = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'lucid-uploads';
  if (!baseUrl || !serviceKey) {
    throw new AppError(
      500,
      'STORAGE_NOT_CONFIGURED',
      'Thiếu SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY cho chế độ STORAGE_DRIVER=supabase.'
    );
  }
  return { baseUrl, serviceKey, bucket };
}

async function uploadToSupabaseStorage(buffer, detected) {
  const { baseUrl, serviceKey, bucket } = getSupabaseStorageConfig();
  const key = `${crypto.randomUUID()}${detected.ext}`;
  const response = await fetch(`${baseUrl}/storage/v1/object/${bucket}/${key}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${serviceKey}`,
      apikey: serviceKey,
      'Content-Type': detected.mime,
      'x-upsert': 'true',
    },
    body: buffer,
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    throw new AppError(502, 'STORAGE_UPLOAD_FAILED', 'Tải ảnh lên Supabase Storage thất bại.');
  }
  return {
    url: `/api/v1/uploads/${key}`,
    mime: detected.mime,
  };
}

export async function readUploadedImage(key) {
  if (!key || !SAFE_UPLOAD_KEY_REGEX.test(key)) {
    return null;
  }
  if (env.storage.driver === 'supabase') {
    const { baseUrl, serviceKey, bucket } = getSupabaseStorageConfig();
    const response = await fetch(`${baseUrl}/storage/v1/object/${bucket}/${key}`, {
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    const detected = detectImageType(buffer);
    if (!detected) return null;
    return {
      buffer,
      mime: detected.mime,
    };
  }
  if (env.storage.driver === 'netlify-blobs') {
    const store = await getNetlifyBlobStore();
    const entry = await store.getWithMetadata(key, { type: 'arrayBuffer' });
    if (entry === null) return null;
    const buffer = Buffer.from(entry.data);
    const detected = detectImageType(buffer);
    if (!detected) return null;
    return {
      buffer,
      mime: detected.mime,
    };
  }
  const fullPath = path.join(env.storage.uploadDir, path.basename(key));
  try {
    const buffer = await fs.readFile(fullPath);
    const detected = detectImageType(buffer);
    if (!detected) return null;
    return { buffer, mime: detected.mime };
  } catch {
    return null;
  }
}

export async function prepareProductImage(file, { optimize = false } = {}) {
  if (!file || !file.buffer) {
    throw AppError.badRequest('FILE_REQUIRED', 'Vui lòng chọn tệp hình ảnh.');
  }
  if (file.buffer.length > env.storage.maxSizeBytes) {
    throw AppError.badRequest('FILE_TOO_LARGE', 'Kích thước ảnh vượt quá giới hạn 5 MB.');
  }
  const detected = detectImageType(file.buffer);
  if (!detected) {
    throw AppError.badRequest(
      'INVALID_IMAGE_TYPE',
      'Chỉ chấp nhận định dạng ảnh hợp lệ JPEG, PNG hoặc WebP.'
    );
  }

  // Decode before storage. Header-only checks cannot detect truncated images.
  const expectedSharpFormat = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' }[
    detected.mime
  ];
  let decodedBuffer;
  try {
    const image = sharp(file.buffer, {
      failOn: 'warning',
      limitInputPixels: 16000000,
      animated: false,
    });
    const meta = await image.metadata();
    if (
      meta.format !== expectedSharpFormat ||
      !meta.width ||
      !meta.height ||
      meta.width > 8192 ||
      meta.height > 8192 ||
      (meta.pages || 1) > 1
    ) {
      throw new Error('Invalid image dimensions or format');
    }
    image.rotate();
    if (optimize)
      image
        .resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true })
        .withIccProfile('srgb');
    decodedBuffer = await image.toBuffer();
  } catch {
    throw AppError.badRequest(
      'INVALID_IMAGE_DATA',
      'Ảnh bị hỏng hoặc vượt giới hạn 16 triệu pixel / 8192 px mỗi chiều. Chỉ nhận JPEG, PNG, WebP tĩnh.'
    );
  }
  if (decodedBuffer.length > env.storage.maxSizeBytes) {
    throw AppError.badRequest('FILE_TOO_LARGE', 'Ảnh sau xử lý vượt giới hạn dung lượng.');
  }
  return { buffer: decodedBuffer, detected };
}

export async function prepareHeroBannerImage(file) {
  if (!file || !file.buffer) {
    throw AppError.badRequest('FILE_REQUIRED', 'Vui lòng chọn tệp hình ảnh.');
  }
  if (file.buffer.length > env.storage.maxSizeBytes) {
    throw AppError.badRequest('FILE_TOO_LARGE', 'Kích thước ảnh vượt quá giới hạn 5 MB.');
  }
  const detected = detectImageType(file.buffer);
  if (!detected) {
    throw AppError.badRequest(
      'INVALID_IMAGE_TYPE',
      'Chỉ chấp nhận định dạng ảnh hợp lệ JPEG, PNG hoặc WebP.'
    );
  }

  const expectedSharpFormat = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' }[
    detected.mime
  ];
  let decodedBuffer;
  let finalWidth;
  let finalHeight;
  try {
    const image = sharp(file.buffer, {
      failOn: 'warning',
      limitInputPixels: 25000000,
      animated: false,
    });
    const meta = await image.metadata();
    if (
      meta.format !== expectedSharpFormat ||
      !meta.width ||
      !meta.height ||
      meta.width > 8192 ||
      meta.height > 8192 ||
      (meta.pages || 1) > 1
    ) {
      throw new Error('Invalid image dimensions or format');
    }
    const { data, info } = await image
      .rotate()
      .resize({ width: 2400, height: 1600, fit: 'inside', withoutEnlargement: true })
      .withIccProfile('srgb')
      .webp({ quality: 90 })
      .toBuffer({ resolveWithObject: true });
    decodedBuffer = data;
    finalWidth = info.width;
    finalHeight = info.height;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw AppError.badRequest(
      'INVALID_IMAGE_DATA',
      'Ảnh bìa bị hỏng hoặc vượt giới hạn kích thước cho phép.'
    );
  }

  if (!(finalWidth > finalHeight)) {
    throw AppError.badRequest(
      'HERO_BANNER_LANDSCAPE_REQUIRED',
      `Ảnh bìa trang chủ phải có định dạng ngang (chiều rộng lớn hơn chiều cao). Ảnh tải lên có kích thước ${finalWidth}×${finalHeight}px.`
    );
  }
  if (decodedBuffer.length > env.storage.maxSizeBytes) {
    throw AppError.badRequest('FILE_TOO_LARGE', 'Ảnh bìa sau xử lý vượt giới hạn dung lượng.');
  }
  return {
    buffer: decodedBuffer,
    detected: { mime: 'image/webp', ext: '.webp' },
    width: finalWidth,
    height: finalHeight,
  };
}

export async function saveHeroBannerImage(file) {
  const { buffer: decodedBuffer, detected, width, height } = await prepareHeroBannerImage(file);

  if (env.storage.driver === 'cloudinary') {
    const uploaded = await uploadToCloudinary(decodedBuffer, detected);
    return { ...uploaded, width, height };
  }
  if (env.storage.driver === 'vercel-blob') {
    const uploaded = await uploadToVercelBlob(decodedBuffer, detected);
    return { ...uploaded, width, height };
  }
  if (env.storage.driver === 'supabase') {
    const uploaded = await uploadToSupabaseStorage(decodedBuffer, detected);
    return { ...uploaded, width, height };
  }
  if (env.storage.driver === 'netlify-blobs') {
    const uploaded = await uploadToNetlifyBlobs(decodedBuffer, detected);
    return { ...uploaded, width, height };
  }

  await fs.mkdir(env.storage.uploadDir, { recursive: true });
  const filename = `${crypto.randomUUID()}${detected.ext}`;
  const fullPath = path.join(env.storage.uploadDir, filename);
  await fs.writeFile(fullPath, decodedBuffer);
  return {
    url: `/uploads/${filename}`,
    mime: detected.mime,
    width,
    height,
  };
}

export async function saveProductImage(file) {
  const { buffer: decodedBuffer, detected } = await prepareProductImage(file);
  return savePreparedBuffer(decodedBuffer, detected);
}

export async function savePreparedBuffer(decodedBuffer, detected) {
  if (env.storage.driver === 'cloudinary') {
    return uploadToCloudinary(decodedBuffer, detected);
  }
  if (env.storage.driver === 'vercel-blob') {
    return uploadToVercelBlob(decodedBuffer, detected);
  }
  if (env.storage.driver === 'supabase') {
    return uploadToSupabaseStorage(decodedBuffer, detected);
  }
  if (env.storage.driver === 'netlify-blobs') {
    return uploadToNetlifyBlobs(decodedBuffer, detected);
  }

  await fs.mkdir(env.storage.uploadDir, { recursive: true });
  const filename = `${crypto.randomUUID()}${detected.ext}`;
  const fullPath = path.join(env.storage.uploadDir, filename);
  await fs.writeFile(fullPath, decodedBuffer);
  return {
    url: `/uploads/${filename}`,
    mime: detected.mime,
  };
}

export async function readOwnedImageBuffer(imageUrl) {
  if (!imageUrl) {
    throw AppError.notFound('ORIGINAL_BANNER_NOT_FOUND', 'Không tìm thấy ảnh banner gốc.');
  }
  if (env.storage.driver === 'local' && imageUrl.startsWith('/uploads/')) {
    const base = path.basename(imageUrl);
    if (!SAFE_UPLOAD_KEY_REGEX.test(base)) {
      throw AppError.notFound('ORIGINAL_BANNER_NOT_FOUND', 'Đường dẫn ảnh gốc không hợp lệ.');
    }
    try {
      return await fs.readFile(path.join(env.storage.uploadDir, base));
    } catch {
      throw AppError.notFound(
        'ORIGINAL_BANNER_NOT_FOUND',
        'Không tìm thấy tệp ảnh banner gốc trên máy chủ.'
      );
    }
  }
  if (
    ['supabase', 'netlify-blobs'].includes(env.storage.driver) &&
    imageUrl.startsWith('/api/v1/uploads/')
  ) {
    const asset = await readUploadedImage(path.basename(imageUrl));
    if (!asset?.buffer) {
      throw AppError.notFound('ORIGINAL_BANNER_NOT_FOUND', 'Không tìm thấy ảnh banner gốc.');
    }
    return asset.buffer;
  }
  throw AppError.badRequest(
    'ORIGINAL_BANNER_UNREADABLE',
    'Không hỗ trợ đọc lại ảnh gốc với cấu hình lưu trữ hiện tại.'
  );
}

export function normalizeBannerCrop(rawCrop, origWidth, origHeight, targetAspect = 16 / 9) {
  if (!origWidth || !origHeight) {
    throw AppError.badRequest('INVALID_IMAGE_DATA', 'Kích thước ảnh gốc không hợp lệ.');
  }
  let x;
  let y;
  let width;
  let height;
  if (rawCrop && typeof rawCrop === 'object') {
    x = Number(rawCrop.x);
    y = Number(rawCrop.y);
    width = Number(rawCrop.width);
    height = Number(rawCrop.height);
    if (
      !Number.isFinite(x) ||
      !Number.isFinite(y) ||
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      x < 0 ||
      y < 0 ||
      width <= 0.05 ||
      height <= 0.05 ||
      x + width > 1.001 ||
      y + height > 1.001
    ) {
      throw AppError.badRequest(
        'INVALID_CROP_CONFIG',
        'Khung cắt banner không hợp lệ. Tọa độ phải nằm trong phạm vi 0–100% ảnh gốc.'
      );
    }
  } else {
    // Default centered horizontal 16:9 banner window inside original image
    const imgAspect = origWidth / origHeight;
    if (imgAspect >= targetAspect) {
      height = 1;
      width = Math.min(1, targetAspect / imgAspect);
    } else {
      width = 1;
      height = Math.min(1, imgAspect / targetAspect);
    }
    x = (1 - width) / 2;
    y = (1 - height) / 2;
  }

  const clampedX = Math.max(0, Math.min(1, x));
  const clampedY = Math.max(0, Math.min(1, y));
  const clampedW = Math.max(0.05, Math.min(1 - clampedX, width));
  const clampedH = Math.max(0.05, Math.min(1 - clampedY, height));

  const left = Math.min(origWidth - 1, Math.max(0, Math.round(clampedX * origWidth)));
  const top = Math.min(origHeight - 1, Math.max(0, Math.round(clampedY * origHeight)));
  const extractWidth = Math.min(origWidth - left, Math.max(1, Math.round(clampedW * origWidth)));
  const extractHeight = Math.min(origHeight - top, Math.max(1, Math.round(clampedH * origHeight)));

  return {
    normalizedCrop: {
      x: Number((left / origWidth).toFixed(4)),
      y: Number((top / origHeight).toFixed(4)),
      width: Number((extractWidth / origWidth).toFixed(4)),
      height: Number((extractHeight / origHeight).toFixed(4)),
    },
    extract: { left, top, width: extractWidth, height: extractHeight },
  };
}

export async function prepareBrandBannerSource(file) {
  if (!file || !file.buffer) {
    throw AppError.badRequest('FILE_REQUIRED', 'Vui lòng chọn tệp ảnh banner thương hiệu.');
  }
  if (file.buffer.length > env.storage.maxSizeBytes) {
    throw AppError.badRequest('FILE_TOO_LARGE', 'Kích thước ảnh vượt quá giới hạn 5 MB.');
  }
  const detected = detectImageType(file.buffer);
  if (!detected) {
    throw AppError.badRequest(
      'INVALID_IMAGE_TYPE',
      'Chỉ chấp nhận định dạng ảnh hợp lệ JPEG, PNG hoặc WebP.'
    );
  }

  const expectedSharpFormat = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' }[
    detected.mime
  ];
  try {
    const image = sharp(file.buffer, {
      failOn: 'warning',
      limitInputPixels: 25000000,
      animated: false,
    });
    const meta = await image.metadata();
    if (
      meta.format !== expectedSharpFormat ||
      !meta.width ||
      !meta.height ||
      meta.width > 8192 ||
      meta.height > 8192 ||
      (meta.pages || 1) > 1
    ) {
      throw new Error('Invalid image dimensions or format');
    }
    const { data, info } = await image
      .rotate()
      .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
      .withIccProfile('srgb')
      .webp({ quality: 90 })
      .toBuffer({ resolveWithObject: true });

    if (data.length > env.storage.maxSizeBytes) {
      throw AppError.badRequest(
        'FILE_TOO_LARGE',
        'Ảnh gốc sau chuẩn hóa vượt giới hạn dung lượng 5 MB.'
      );
    }
    return {
      buffer: data,
      detected: { mime: 'image/webp', ext: '.webp' },
      width: info.width,
      height: info.height,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw AppError.badRequest(
      'INVALID_IMAGE_DATA',
      'Ảnh banner bị hỏng hoặc vượt giới hạn kích thước cho phép.'
    );
  }
}

export async function renderCroppedBrandBanner(originalBuffer, rawCrop = null) {
  try {
    const image = sharp(originalBuffer, {
      failOn: 'warning',
      limitInputPixels: 25000000,
      animated: false,
    });
    const meta = await image.metadata();
    if (!meta.width || !meta.height) {
      throw AppError.badRequest('INVALID_IMAGE_DATA', 'Ảnh banner gốc không hợp lệ.');
    }
    const { normalizedCrop, extract } = normalizeBannerCrop(rawCrop, meta.width, meta.height);
    const { data, info } = await sharp(originalBuffer, {
      failOn: 'warning',
      limitInputPixels: 25000000,
      animated: false,
    })
      .extract(extract)
      .resize({ width: 1920, height: 1080, fit: 'inside', withoutEnlargement: true })
      .withIccProfile('srgb')
      .webp({ quality: 86 })
      .toBuffer({ resolveWithObject: true });

    return {
      buffer: data,
      detected: { mime: 'image/webp', ext: '.webp' },
      width: info.width,
      height: info.height,
      normalizedCrop,
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw AppError.badRequest('INVALID_IMAGE_DATA', 'Không thể cắt xén ảnh banner từ ảnh gốc.');
  }
}

export async function removeLocalImageIfOwned(imageUrl) {
  if (!imageUrl) return;
  if (env.storage.driver === 'vercel-blob') {
    try {
      const parsed = new URL(imageUrl);
      if (parsed.protocol === 'https:' && parsed.hostname.endsWith('.blob.vercel-storage.com')) {
        const { del } = await import('@vercel/blob');
        await del(imageUrl).catch(() => {});
      }
    } catch {
      // Ignore non-URL local/relative references
    }
    return;
  }
  if (env.storage.driver === 'cloudinary') {
    try {
      const parsed = new URL(imageUrl);
      const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
      const apiKey = process.env.CLOUDINARY_API_KEY;
      const apiSecret = process.env.CLOUDINARY_API_SECRET;
      if (
        cloudName &&
        apiKey &&
        apiSecret &&
        parsed.protocol === 'https:' &&
        parsed.hostname === 'res.cloudinary.com' &&
        parsed.pathname.startsWith(`/${cloudName}/image/upload/`)
      ) {
        const match = parsed.pathname.match(/\/image\/upload\/(?:v\d+\/)?(.+)\.[a-z0-9]+$/i);
        if (match && match[1]) {
          const publicId = match[1];
          const timestamp = Math.floor(Date.now() / 1000);
          const signature = crypto
            .createHash('sha1')
            .update(`public_id=${publicId}&timestamp=${timestamp}${apiSecret}`)
            .digest('hex');
          const form = new FormData();
          form.append('public_id', publicId);
          form.append('timestamp', String(timestamp));
          form.append('api_key', apiKey);
          form.append('signature', signature);
          await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/destroy`, {
            method: 'POST',
            body: form,
            signal: AbortSignal.timeout(15000),
          }).catch(() => {});
        }
      }
    } catch {
      // Ignore malformed URLs during cleanup
    }
    return;
  }
  if (env.storage.driver === 'supabase' && imageUrl.startsWith('/api/v1/uploads/')) {
    const key = path.basename(imageUrl);
    if (SAFE_UPLOAD_KEY_REGEX.test(key)) {
      const { baseUrl, serviceKey, bucket } = getSupabaseStorageConfig();
      await fetch(`${baseUrl}/storage/v1/object/${bucket}/${key}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${serviceKey}`,
          apikey: serviceKey,
        },
        signal: AbortSignal.timeout(15000),
      }).catch(() => {});
    }
    return;
  }
  if (env.storage.driver === 'netlify-blobs' && imageUrl.startsWith('/api/v1/uploads/')) {
    const key = path.basename(imageUrl);
    if (SAFE_UPLOAD_KEY_REGEX.test(key)) {
      const store = await getNetlifyBlobStore();
      await store.delete(key).catch(() => {});
    }
    return;
  }
  if (!imageUrl.startsWith('/uploads/')) return;
  const base = path.basename(imageUrl);
  const fullPath = path.join(env.storage.uploadDir, base);
  await fs.unlink(fullPath).catch(() => {});
}
