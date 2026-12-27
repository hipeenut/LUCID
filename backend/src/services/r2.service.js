import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { createHash } from 'node:crypto';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

const IMAGE_KEY = /^products\/[1-9]\d*\/[a-f0-9]{64}\.(jpg|png|webp)$/;
const BANNER_KEY = /^banners\/[a-f0-9]{64}\.(jpg|png|webp)$/;
const PREFIX = /^(?:[a-z0-9][a-z0-9_-]{0,63}\/)*[a-z0-9][a-z0-9_-]{0,63}$/;
const CACHE_CONTROL = 'public, max-age=31536000, immutable';

export function getR2Config(source = process.env) {
  const account = (source.R2_ACCOUNT_ID || '').trim();
  const bucket = (source.R2_BUCKET_NAME || '').trim();
  const prefix = (source.R2_OBJECT_PREFIX || '').trim();
  const accessKeyId = (source.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (source.R2_SECRET_ACCESS_KEY || '').trim();
  const sessionToken = (source.R2_SESSION_TOKEN || '').trim() || undefined;
  try {
    const endpoint = new URL(
      (source.R2_ENDPOINT || '').trim() || `https://${account}.r2.cloudflarestorage.com`
    );
    const publicBase = new URL((source.R2_PUBLIC_BASE_URL || '').trim());
    const permittedHosts = [account, `${account}.eu`, `${account}.us`, `${account}.fedramp`].map(
      (part) => `${part}.r2.cloudflarestorage.com`
    );
    if (
      !/^[a-f0-9]{32}$/.test(account) ||
      !/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) ||
      !accessKeyId ||
      !secretAccessKey ||
      (prefix && (prefix.length > 240 || !PREFIX.test(prefix))) ||
      !permittedHosts.includes(endpoint.hostname) ||
      [endpoint, publicBase].some(
        (url) =>
          url.protocol !== 'https:' ||
          url.port ||
          url.username ||
          url.password ||
          url.pathname !== '/' ||
          url.search ||
          url.hash
      )
    )
      throw new Error();
    return {
      bucket,
      endpoint: endpoint.origin,
      publicBase: publicBase.origin,
      prefix,
      credentials: { accessKeyId, secretAccessKey, ...(sessionToken ? { sessionToken } : {}) },
    };
  } catch {
    throw new AppError(
      500,
      'STORAGE_NOT_CONFIGURED',
      'Cấu hình Cloudflare R2 chưa hợp lệ hoặc chưa đầy đủ.'
    );
  }
}

export function createR2Client(config) {
  return new S3Client({
    region: 'auto',
    endpoint: config.endpoint,
    credentials: config.credentials,
    forcePathStyle: true,
    maxAttempts: 3,
    requestHandler: { connectionTimeout: 4000, requestTimeout: 12000, throwOnRequestTimeout: true },
    requestChecksumCalculation: 'WHEN_REQUIRED',
    responseChecksumValidation: 'WHEN_REQUIRED',
  });
}

export function r2GalleryBase(config) {
  return `${config.publicBase}/${config.prefix ? `${config.prefix}/` : ''}products/`;
}

export function r2BannerBase(config) {
  return `${config.publicBase}/${config.prefix ? `${config.prefix}/` : ''}banners/`;
}

export function r2PrefixBase(config) {
  return `${config.publicBase}/${config.prefix ? `${config.prefix}/` : ''}`;
}

export function prepareR2Object(productId, { buffer, detected }, config) {
  const sha256 = createHash('sha256').update(buffer).digest('hex');
  const path = `products/${productId}/${sha256}${detected.ext}`;
  if (!IMAGE_KEY.test(path)) throw new Error('Invalid R2 image key');
  const key = config.prefix ? `${config.prefix}/${path}` : path;
  return { key, url: `${config.publicBase}/${key}`, buffer, sha256, mime: detected.mime };
}

export function prepareR2BannerObject({ buffer, detected }, config) {
  const sha256 = createHash('sha256').update(buffer).digest('hex');
  const path = `banners/${sha256}${detected.ext}`;
  if (!BANNER_KEY.test(path)) throw new Error('Invalid R2 banner key');
  const key = config.prefix ? `${config.prefix}/${path}` : path;
  return { key, url: `${config.publicBase}/${key}`, buffer, sha256, mime: detected.mime };
}

export function ownedR2Key(url, config) {
  const base = r2PrefixBase(config);
  if (!url?.startsWith(base)) return null;
  const key = url.slice(config.publicBase.length + 1);
  const path = config.prefix ? key.slice(config.prefix.length + 1) : key;
  return IMAGE_KEY.test(path) || BANNER_KEY.test(path) ? key : null;
}

export async function ensureR2Object(
  image,
  config,
  client = createR2Client(config),
  { keepConnection = false } = {}
) {
  const target = { Bucket: config.bucket, Key: image.key };
  try {
    let head = await client.send(new HeadObjectCommand(target)).catch((error) => {
      if (error.$metadata?.httpStatusCode === 404) return null;
      throw error;
    });
    if (!head) {
      try {
        await client.send(
          new PutObjectCommand({
            ...target,
            Body: image.buffer,
            IfNoneMatch: '*',
            ContentType: image.mime,
            CacheControl: CACHE_CONTROL,
            Metadata: { sha256: image.sha256 },
          })
        );
      } catch (error) {
        if (error.$metadata?.httpStatusCode !== 412) throw error;
      }
      head = await client.send(new HeadObjectCommand(target));
    }
    if (
      head.ContentLength !== image.buffer.length ||
      head.ContentType !== image.mime ||
      head.CacheControl !== CACHE_CONTROL ||
      head.Metadata?.sha256 !== image.sha256
    ) {
      throw new Error('R2 metadata does not match the image');
    }
  } catch (err) {
    logger.error(
      {
        key: image.key,
        bucket: config.bucket,
        errName: err?.name,
        errCode: err?.Code || err?.code,
        httpStatus: err?.$metadata?.httpStatusCode,
        errMessage: err?.message,
      },
      'Cloudflare R2 upload/verify failed'
    );
    throw new AppError(
      502,
      'STORAGE_UPLOAD_FAILED',
      'Không thể tải lên hoặc xác minh ảnh trên Cloudflare R2.'
    );
  } finally {
    if (!keepConnection) client.destroy();
  }
}

export async function getR2ObjectBuffer(key, config, client = createR2Client(config)) {
  try {
    const res = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
    const bytes = await res.Body.transformToByteArray();
    return Buffer.from(bytes);
  } catch (err) {
    logger.error(
      {
        key,
        bucket: config.bucket,
        errName: err?.name,
        errCode: err?.Code || err?.code,
        httpStatus: err?.$metadata?.httpStatusCode,
      },
      'Cloudflare R2 get object failed'
    );
    throw new AppError(
      404,
      'ORIGINAL_BANNER_NOT_FOUND',
      'Không thể đọc ảnh banner gốc trên Cloudflare R2.'
    );
  } finally {
    client.destroy();
  }
}

export async function deleteR2Object(key, config, client = createR2Client(config)) {
  try {
    await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
  } catch (err) {
    logger.error(
      {
        key,
        bucket: config.bucket,
        errName: err?.name,
        errCode: err?.Code || err?.code,
        httpStatus: err?.$metadata?.httpStatusCode,
      },
      'Cloudflare R2 delete object failed'
    );
    throw err;
  } finally {
    client.destroy();
  }
}
