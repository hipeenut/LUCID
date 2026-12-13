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
  form.append('file', new Blob([buffer], { type: detected.mime }), `${crypto.randomUUID()}${detected.ext}`);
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
  const expectedSharpFormat = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' }[detected.mime];
  let decodedBuffer;
  try {
    const image = sharp(file.buffer, { failOn: 'warning', limitInputPixels: 16000000, animated: false });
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
    if (optimize) image.resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true }).withIccProfile('srgb');
    decodedBuffer = await image.toBuffer();
  } catch {
    throw AppError.badRequest('INVALID_IMAGE_DATA', 'Ảnh bị hỏng hoặc vượt giới hạn 16 triệu pixel / 8192 px mỗi chiều. Chỉ nhận JPEG, PNG, WebP tĩnh.');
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

  const expectedSharpFormat = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' }[detected.mime];
  let decodedBuffer;
  let finalWidth;
  let finalHeight;
  try {
    const image = sharp(file.buffer, { failOn: 'warning', limitInputPixels: 25000000, animated: false });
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
      .toBuffer({ resolveWithObject: true });
    decodedBuffer = data;
    finalWidth = info.width;
    finalHeight = info.height;
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw AppError.badRequest('INVALID_IMAGE_DATA', 'Ảnh bìa bị hỏng hoặc vượt giới hạn kích thước cho phép.');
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
  return { buffer: decodedBuffer, detected, width: finalWidth, height: finalHeight };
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
