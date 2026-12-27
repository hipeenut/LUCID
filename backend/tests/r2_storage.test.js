import { afterEach, describe, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import {
  ensureR2Object,
  getR2Config,
  ownedR2Key,
  prepareR2Object,
} from '../src/services/r2.service.js';
import { env } from '../src/config/env.js';
import { removeLocalImageIfOwned, saveProductImage } from '../src/services/storage.service.js';

const blob = vi.hoisted(() => ({ put: vi.fn(), del: vi.fn() }));
vi.mock('@vercel/blob', () => blob);

const source = {
  R2_ACCOUNT_ID: 'a'.repeat(32),
  R2_BUCKET_NAME: 'lucid-test-images',
  R2_ACCESS_KEY_ID: 'fixture-access',
  R2_SECRET_ACCESS_KEY: 'replace_with_fixture_secret',
  R2_PUBLIC_BASE_URL: 'https://images.example.test',
  R2_OBJECT_PREFIX: 'staging/t08/fixture',
};

function fixture() {
  const config = getR2Config(source);
  const image = prepareR2Object(
    '123',
    { buffer: Buffer.from('fixture bytes'), detected: { ext: '.webp', mime: 'image/webp' } },
    config
  );
  const head = {
    ContentLength: image.buffer.length,
    ContentType: image.mime,
    CacheControl: 'public, max-age=31536000, immutable',
    Metadata: { sha256: image.sha256 },
  };
  return { config, image, head, client: { send: vi.fn(), destroy: vi.fn() } };
}

const status = (httpStatusCode) => Object.assign(new Error(), { $metadata: { httpStatusCode } });

afterEach(() => vi.restoreAllMocks());

describe('R2 storage configuration and object identity', () => {
  it('accepts the configured account and rejects other endpoints, malformed delivery origins and unsafe prefixes', () => {
    expect(getR2Config(source).endpoint).toBe(
      'https://' + source.R2_ACCOUNT_ID + '.r2.cloudflarestorage.com'
    );
    for (const overrides of [
      { R2_ENDPOINT: 'https://example.test' },
      { R2_PUBLIC_BASE_URL: 'https://images.example.test/other' },
      { R2_OBJECT_PREFIX: 'staging/../products' },
      { R2_SECRET_ACCESS_KEY: '' },
    ])
      expect(() => getR2Config({ ...source, ...overrides })).toThrow();
  });

  it('only owns content-derived image paths under the exact gallery prefix', () => {
    const { image, config } = fixture();
    expect(ownedR2Key(image.url, config)).toBe(image.key);
    expect(ownedR2Key(image.url.replace('/fixture/', '/fixture-other/'), config)).toBeNull();
    expect(ownedR2Key(image.url + '?download=1', config)).toBeNull();
    expect(ownedR2Key(image.url.replace('example.test', 'example.test.evil'), config)).toBeNull();
    expect(ownedR2Key(image.url.replace('/123/', '/%2F123/'), config)).toBeNull();
  });

  it('writes only missing objects and verifies the existing immutable object on retry', async () => {
    const { image, config, head, client } = fixture();
    client.send
      .mockRejectedValueOnce(status(404))
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce(head);
    await ensureR2Object(image, config, client);
    expect(client.send.mock.calls[1][0].input).toMatchObject({
      Key: image.key,
      IfNoneMatch: '*',
      ContentType: image.mime,
      CacheControl: head.CacheControl,
      Metadata: { sha256: image.sha256 },
    });
    client.send.mockClear().mockResolvedValueOnce(head);
    await ensureR2Object(image, config, client);
    expect(client.send).toHaveBeenCalledTimes(1);
    expect(client.destroy).toHaveBeenCalledTimes(2);
  });

  it('revalidates a conditional conflict and rejects incorrect object metadata', async () => {
    const { image, config, head, client } = fixture();
    client.send
      .mockRejectedValueOnce(status(404))
      .mockRejectedValueOnce(status(412))
      .mockResolvedValueOnce(head);
    await ensureR2Object(image, config, client);
    client.send.mockResolvedValueOnce({ ...head, Metadata: { sha256: 'mismatch' } });
    await expect(ensureR2Object(image, config, client)).rejects.toMatchObject({
      code: 'STORAGE_UPLOAD_FAILED',
    });
  });
});

it('keeps the Vercel Blob upload and deletion path available when selected', async () => {
  const original = env.storage.driver;
  const url = 'https://fixtures.public.blob.vercel-storage.com/products/fixture.png';
  env.storage.driver = 'vercel-blob';
  blob.put.mockResolvedValue({ url });
  blob.del.mockResolvedValue(undefined);
  try {
    const buffer = await sharp({
      create: { width: 12, height: 12, channels: 3, background: 'red' },
    })
      .png()
      .toBuffer();
    const saved = await saveProductImage({ buffer });
    expect(saved).toMatchObject({ url, mime: 'image/png' });
    expect(blob.put).toHaveBeenCalledOnce();
    await removeLocalImageIfOwned(url);
    expect(blob.del).toHaveBeenCalledWith(url);
  } finally {
    env.storage.driver = original;
  }
});
