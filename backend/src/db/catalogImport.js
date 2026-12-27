import { appendFile, readFile, realpath, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import pg from 'pg';
import sharp from 'sharp';
import { setTimeout as delay } from 'node:timers/promises';
import { ListObjectsV2Command } from '@aws-sdk/client-s3';
import { closePool } from '../config/db.js';
import { getMigrationDbConfig } from './migrate.js';
import {
  createR2Client,
  ensureR2Object,
  getR2Config,
  prepareR2Object,
} from '../services/r2.service.js';
import {
  finishR2Upload,
  lockR2Upload,
  queueR2Cleanup,
} from '../services/storageCleanup.service.js';
import { runCatalogOperations } from './catalogImportOperations.js';

const HASH = /^[a-f0-9]{64}$/;
const LICENSE = 'https://creativecommons.org/licenses/by/4.0/';
const SOURCES = new Set([
  'https://zenodo.org/records/13788681',
  'https://amazon-berkeley-objects.s3.amazonaws.com/index.html',
]);
const CATEGORIES = new Set([
  'ao-thun',
  'ao-so-mi',
  'ao-khoac',
  'quan-dai',
  'quan-short',
  'phu-kien',
  'vay-dam',
  'giay-dep',
  'tui-xach',
]);
const BATCH_SIZE = 24;
const digest = (data) => createHash('sha256').update(data).digest('hex');
const nonempty = (field) => typeof field === 'string' && field.trim().length > 0;

function isHttps(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch {
    return false;
  }
}

function checkedFeed(feed) {
  if (feed.version !== 1 || !Array.isArray(feed.products) || !feed.products.length) {
    throw new Error('Expected a verified catalog feed with version 1.');
  }
  const slugs = new Set();
  const skus = new Set();
  const sourceIds = new Set();
  const sourceUrls = new Set();
  const hashes = new Set();
  for (const item of feed.products) {
    const sourceKey = `${item.source}|${item.sourceId}`;
    if (
      item.verification !== 'VERIFIED' ||
      item.license !== LICENSE ||
      !SOURCES.has(item.source) ||
      !CATEGORIES.has(item.categorySlug) ||
      !isHttps(item.sourceUrl) ||
      !['MEN', 'WOMEN', 'UNISEX', 'UNKNOWN'].includes(item.gender) ||
      !['CLOTHING', 'SHOE', 'ONE_SIZE'].includes(item.sizeType) ||
      !['SIMULATED_VND', 'VERIFIED_VND'].includes(item.priceBasis) ||
      !Number.isSafeInteger(item.sellingPrice) ||
      item.sellingPrice <= 0 ||
      !Number.isFinite(Date.parse(item.collectedAt)) ||
      !/^[A-Z0-9-]{2,64}$/.test(item.sku) ||
      !/^t10-[a-z0-9-]+$/.test(item.slug) ||
      [
        item.name,
        item.brand,
        item.brandSlug,
        item.category,
        item.color,
        item.sizeCode,
        item.sourceRecord,
        item.sourceId,
        item.attribution,
        item.evidence,
      ].some((value) => !nonempty(value)) ||
      slugs.has(item.slug) ||
      skus.has(item.sku) ||
      sourceIds.has(sourceKey) ||
      sourceUrls.has(item.sourceUrl) ||
      !Array.isArray(item.images) ||
      !item.images.length ||
      item.images.filter((image) => image.primary).length !== 1
    ) {
      throw new Error(`Unverified or duplicate catalog row ${item.sku || '(missing SKU)'}.`);
    }
    slugs.add(item.slug);
    skus.add(item.sku);
    sourceIds.add(sourceKey);
    sourceUrls.add(item.sourceUrl);
    for (const image of item.images) {
      if (
        !isHttps(image.sourceUrl) ||
        !nonempty(image.sourceLocator) ||
        !nonempty(image.evidence) ||
        !nonempty(image.transformations) ||
        !HASH.test(image.sha256) ||
        !HASH.test(image.processedSha256) ||
        hashes.has(image.sha256) ||
        !/^[a-f0-9]{16}$/.test(image.perceptualHash || '') ||
        !nonempty(image.file)
      ) {
        throw new Error(`Missing verification or duplicate source image for ${item.sku}.`);
      }
      hashes.add(image.sha256);
    }
  }
}

async function transaction(client, fn) {
  await client.query('BEGIN');
  try {
    const result = await fn();
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

const json = JSON.stringify;

async function storeProducts(db, items) {
  const payload = [json(items)];
  await db.query(
    `INSERT INTO categories (slug, name)
    SELECT DISTINCT category_slug, category
    FROM jsonb_to_recordset($1::jsonb) AS t(category_slug text, category text)
    ON CONFLICT (slug) DO NOTHING`,
    [
      json(
        items.map((item) => ({
          category_slug: item.categorySlug,
          category: item.category,
        }))
      ),
    ]
  );
  await db.query(
    `INSERT INTO brands (slug, name)
    SELECT DISTINCT "brandSlug", brand FROM jsonb_to_recordset($1::jsonb) AS t("brandSlug" text, brand text)
    ON CONFLICT (slug) DO NOTHING`,
    payload
  );
  await db.query(
    `INSERT INTO colors (name) SELECT DISTINCT color
    FROM jsonb_to_recordset($1::jsonb) AS t(color text) ON CONFLICT (name) DO NOTHING`,
    payload
  );
  await db.query(
    `INSERT INTO sizes (size_type, size_code)
    SELECT DISTINCT "sizeType", "sizeCode" FROM jsonb_to_recordset($1::jsonb) AS t("sizeType" text, "sizeCode" text)
    ON CONFLICT (size_type, size_code) DO NOTHING`,
    payload
  );
  await db.query(
    `INSERT INTO catalog_sources (website_url, terms_url, rights_status, rights_evidence, checked_at)
    SELECT DISTINCT source, license, 'VERIFIED', source, NOW()
    FROM jsonb_to_recordset($1::jsonb) AS t(source text, license text)
    ON CONFLICT (website_url) DO NOTHING`,
    payload
  );
  await db.query(
    `INSERT INTO products (category_id, brand_id, name, slug, description, gender, status, catalog_price_basis)
    SELECT c.category_id, b.brand_id, t.name, t.slug, t.description, t.gender, 'INACTIVE', t."priceBasis"
    FROM jsonb_to_recordset($1::jsonb) AS t(slug text, name text, description text, gender text,
      "brandSlug" text, "categorySlug" text, "priceBasis" text)
    JOIN categories c ON c.slug = t."categorySlug"
    JOIN brands b ON b.slug = t."brandSlug"
    ON CONFLICT (slug) DO NOTHING`,
    payload
  );
  await db.query(
    `INSERT INTO product_provenance (product_id, source_id, source_product_id, source_product_url,
      model, collected_at, reference_price, reference_currency, reference_price_band, verification_status,
      verification_evidence, source_record, source_attributes, attribution)
    SELECT p.product_id, s.source_id, t."sourceId", t."sourceUrl", t.model, t."collectedAt", t."referencePrice",
      t."referenceCurrency", t."referencePriceBand", 'VERIFIED', t.evidence, t."sourceRecord", t.attributes, t.attribution
    FROM jsonb_to_recordset($1::jsonb) AS t(slug text, source text, "sourceId" text, "sourceUrl" text, model text,
      "collectedAt" timestamptz, "referencePrice" numeric, "referenceCurrency" text, "referencePriceBand" text,
      evidence text, "sourceRecord" text, attributes jsonb, attribution text)
    JOIN products p USING (slug)
    JOIN catalog_sources s ON s.website_url = t.source
    ON CONFLICT (product_id) DO NOTHING`,
    payload
  );
  await db.query(
    `INSERT INTO product_variants (product_id, color_id, size_id, sku, selling_price)
    SELECT p.product_id, c.color_id, s.size_id, t.sku, t."sellingPrice"
    FROM jsonb_to_recordset($1::jsonb) AS t(slug text, color text, "sizeCode" text, "sizeType" text, sku text, "sellingPrice" numeric)
    JOIN products p USING (slug)
    JOIN colors c ON c.name = t.color
    JOIN sizes s ON s.size_type = t."sizeType" AND s.size_code = t."sizeCode"
    ON CONFLICT (sku) DO NOTHING`,
    payload
  );
  const { rows } = await db.query(
    `SELECT p.product_id, p.slug, pv.variant_id, pv.sku, pv.selling_price,
       pp.source_product_id, pp.source_record, p.status
    FROM products p JOIN product_variants pv USING (product_id)
    JOIN product_provenance pp USING (product_id)
    WHERE p.slug = ANY($1::text[])`,
    [items.map((item) => item.slug)]
  );
  const ids = new Map(rows.map((row) => [row.slug, row]));
  if (rows.length !== items.length)
    throw new Error('Catalog rows did not resolve to one source-backed variant each.');
  for (const item of items) {
    const row = ids.get(item.slug);
    if (
      !row ||
      row.sku !== item.sku ||
      row.source_product_id !== item.sourceId ||
      row.source_record !== item.sourceRecord ||
      Number(row.selling_price) !== item.sellingPrice
    ) {
      throw new Error(`The existing variant or source differs for ${item.sku}.`);
    }
  }
  await db.query(
    `INSERT INTO inventory (variant_id)
    SELECT unnest($1::bigint[]) ON CONFLICT (variant_id) DO NOTHING`,
    [rows.map((row) => row.variant_id)]
  );
  return ids;
}

async function checkImage(root, image, item, row, config, index) {
  const filename = await realpath(path.join(root, image.file));
  const relative = path.relative(root, filename);
  if (
    !relative ||
    relative === '..' ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new Error('Catalog image is outside the approved feed directory.');
  }
  const buffer = await readFile(filename);
  if (
    buffer.length > 5_242_880 ||
    digest(buffer) !== image.processedSha256 ||
    buffer.toString('ascii', 0, 4) !== 'RIFF' ||
    buffer.toString('ascii', 8, 12) !== 'WEBP'
  ) {
    throw new Error(`WebP hash or magic bytes do not match the manifest for ${item.sku}.`);
  }
  const decoded = await sharp(buffer, { limitInputPixels: 4_194_304, failOn: 'warning' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = decoded.info;
  if (width !== image.width || height !== image.height) {
    throw new Error(`WebP dimensions differ for ${item.sku}.`);
  }
  return {
    productId: row.product_id,
    variantId: row.variant_id,
    item,
    image,
    width,
    height,
    staged: prepareR2Object(
      row.product_id,
      { buffer, detected: { ext: '.webp', mime: 'image/webp' } },
      config
    ),
    order: index,
  };
}

async function prepareImages(db, items, ids, root, config) {
  const entries = [];
  for (const item of items) {
    const row = ids.get(item.slug);
    const { rows } = await db.query(
      'SELECT sort_order, image_url FROM product_images WHERE product_id = $1 ORDER BY sort_order',
      [row.product_id]
    );
    for (const [index, image] of item.images.entries()) {
      const entry = await checkImage(root, image, item, row, config, index);
      const existing = rows.find((known) => known.sort_order === index);
      if (existing && existing.image_url !== entry.staged.url)
        throw new Error(`Conflicting stored image for ${item.sku}.`);
      entries.push(entry);
    }
    if (rows.length > item.images.length)
      throw new Error(`Unexpected existing gallery for ${item.sku}.`);
  }
  await transaction(db, async () => {
    for (const { staged } of entries) await queueR2Cleanup(db, staged.url, 3600);
  });
  return entries;
}

async function uploadObject(staged, config, r2) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await ensureR2Object(staged, config, r2, { keepConnection: true });
      return;
    } catch (error) {
      if (attempt === 3) throw error;
      await delay(300 * attempt);
    }
  }
}

async function saveImages(db, entries, config, r2) {
  // Keep cleanup from deleting any object while this batch sets its references.
  await transaction(db, async () => {
    const productIds = [...new Set(entries.map((entry) => entry.productId))].sort(
      (a, b) => Number(a) - Number(b)
    );
    await db.query(
      'SELECT product_id FROM products WHERE product_id = ANY($1::bigint[]) ORDER BY product_id FOR UPDATE',
      [productIds]
    );
    for (const entry of entries) await lockR2Upload(db, entry.staged.url);
    for (let offset = 0; offset < entries.length; offset += 12) {
      const results = await Promise.allSettled(
        entries.slice(offset, offset + 12).map((entry) => uploadObject(entry.staged, config, r2))
      );
      const failed = results.find((result) => result.status === 'rejected');
      if (failed) throw failed.reason;
    }
    for (const { productId, variantId, item, image, staged, width, height, order } of entries) {
      const existing = await db.query(
        'SELECT image_id FROM product_images WHERE product_id = $1 AND image_url = $2',
        [productId, staged.url]
      );
      const {
        rows: [{ image_id: imageId }],
      } = existing.rowCount
        ? existing
        : await db.query(
            `INSERT INTO product_images (product_id, variant_id, image_url, alt_text, sort_order, is_primary)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING image_id`,
            [productId, variantId, staged.url, item.name, order, image.primary]
          );
      await db.query(
        `INSERT INTO image_provenance (image_id, original_image_url, source_product_url, r2_object_key, sha256,
           processed_sha256, perceptual_hash, mime_type, width, height, verification_status, rights_status,
           verification_evidence, rights_evidence, uploaded_at, source_image_locator, attribution, transformations)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'image/webp',$8,$9,'VERIFIED','VERIFIED',$10,$11,NOW(),$12,$13,$14)
         ON CONFLICT (image_id) DO NOTHING`,
        [
          imageId,
          image.sourceUrl,
          item.sourceUrl,
          staged.key,
          image.sha256,
          staged.sha256,
          image.perceptualHash,
          width,
          height,
          image.evidence,
          item.license,
          image.sourceLocator,
          item.attribution,
          image.transformations,
        ]
      );
      await finishR2Upload(db, staged.url);
    }
    await db.query(
      "UPDATE products SET status = 'ACTIVE' WHERE product_id = ANY($1::bigint[]) AND status = 'INACTIVE'",
      [productIds]
    );
  });
}

async function stagedKeys(r2, config) {
  const keys = new Set();
  let cursor;
  do {
    const page = await r2.send(
      new ListObjectsV2Command({
        Bucket: config.bucket,
        Prefix: `${config.prefix}/products/`,
        ContinuationToken: cursor,
      })
    );
    for (const object of page.Contents || []) keys.add(object.Key);
    cursor = page.NextContinuationToken;
  } while (cursor);
  return keys;
}

async function reuseCommittedGallery(db, items, keys) {
  if (!keys.size) return false;
  const { rows } = await db.query(
    `SELECT p.slug, pp.source_product_id, pp.source_record, pv.sku, pv.selling_price,
      array_agg(ip.r2_object_key ORDER BY pi.sort_order) AS keys,
      array_agg(trim(ip.processed_sha256) ORDER BY pi.sort_order) AS processed,
      array_agg(trim(ip.sha256) ORDER BY pi.sort_order) AS originals
    FROM products p
    JOIN product_provenance pp USING (product_id)
    JOIN product_variants pv USING (product_id)
    JOIN product_images pi ON pi.product_id = p.product_id
    JOIN image_provenance ip USING (image_id)
    WHERE p.status = 'ACTIVE' AND ip.verification_status = 'VERIFIED' AND ip.rights_status = 'VERIFIED'
      AND p.slug = ANY($1::text[])
    GROUP BY p.slug, pp.source_product_id, pp.source_record, pv.sku, pv.selling_price`,
    [items.map((item) => item.slug)]
  );
  if (rows.length !== items.length) return false;
  const committed = new Map(rows.map((row) => [row.slug, row]));
  return items.every((item) => {
    const row = committed.get(item.slug);
    return (
      row &&
      row.source_product_id === item.sourceId &&
      row.source_record === item.sourceRecord &&
      row.sku === item.sku &&
      Number(row.selling_price) === item.sellingPrice &&
      row.keys.length === item.images.length &&
      item.images.every(
        (image, index) =>
          keys.has(row.keys[index]) &&
          row.processed[index] === image.processedSha256 &&
          row.originals[index] === image.sha256
      )
    );
  });
}

async function run() {
  const [, , manifest, journal] = process.argv;
  if (!manifest || !journal)
    throw new Error('Usage: catalogImport.js <verified-feed.json> <journal.ndjson>');
  const settings = getMigrationDbConfig('test');
  if (
    process.env.NODE_ENV !== 'test' ||
    !['127.0.0.1', 'localhost', '::1'].includes(settings.host) ||
    !/^lucid_test_t10_[a-z0-9_]+$/.test(settings.database)
  ) {
    throw new Error('This importer only writes to an isolated T10 PostgreSQL database.');
  }
  const config = getR2Config();
  if (
    config.bucket !== 'lucid01' ||
    !/^staging\/t10\/[a-z0-9][a-z0-9_-]{5,63}$/.test(config.prefix)
  ) {
    throw new Error('This importer requires a dedicated staging/t10 prefix in lucid01.');
  }
  const raw = await readFile(manifest);
  const feed = JSON.parse(raw);
  checkedFeed(feed);
  const sha256 = digest(raw);
  // Associate the database and prefix with a single immutable feed for exact retries.
  const fingerprint = `catalog-t10:${config.bucket}:${config.prefix}:${sha256}`;
  const root = await realpath(path.dirname(manifest));
  const db = new pg.Client(settings);
  const lock = 'lucid_catalog_import_t10';
  await db.connect();
  const r2 = createR2Client(config);
  try {
    const {
      rows: [identity],
    } = await db.query(
      'SELECT current_database() AS name, pg_try_advisory_lock(hashtext($1)) AS locked',
      [lock]
    );
    if (identity.name !== settings.database || !identity.locked)
      throw new Error('Target database mismatch or another T10 import is running.');
    const {
      rows: [{ description }],
    } = await db.query(
      "SELECT shobj_description(oid, 'pg_database') AS description FROM pg_database WHERE datname = current_database()"
    );
    if (description && description !== fingerprint)
      throw new Error('This local database belongs to a different catalog feed or prefix.');
    if (!description) {
      const {
        rows: [{ existing }],
      } = await db.query('SELECT EXISTS (SELECT 1 FROM products) AS existing');
      if (existing) throw new Error('The initial import must target a fresh database.');
      await db.query(
        `COMMENT ON DATABASE ${pg.escapeIdentifier(settings.database)} IS ${pg.escapeLiteral(fingerprint)}`
      );
    }
    const record = (entry) =>
      appendFile(
        journal,
        json({ time: new Date().toISOString(), feedSha256: sha256, ...entry }) + '\n',
        'utf8'
      );
    await record({ phase: 'start', scope: config.prefix, products: feed.products.length });
    const keys = description ? await stagedKeys(r2, config) : new Set();
    for (let offset = 0; offset < feed.products.length; offset += BATCH_SIZE) {
      const items = feed.products.slice(offset, offset + BATCH_SIZE);
      try {
        if (await reuseCommittedGallery(db, items, keys)) {
          await record({
            phase: 'batch-reused',
            offset,
            products: items.length,
            images: items.reduce((total, item) => total + item.images.length, 0),
          });
          continue;
        }
        const ids = await transaction(db, () => storeProducts(db, items));
        const entries = await prepareImages(db, items, ids, root, config);
        await saveImages(db, entries, config, r2);
        await record({
          phase: 'batch-committed',
          offset,
          products: items.length,
          images: entries.length,
        });
        console.log(`Catalog batch ${offset + items.length}/${feed.products.length} committed`);
      } catch (error) {
        await record({ phase: 'retry-needed', offset, code: error.code || error.name });
        throw error;
      }
    }
    const demo = await runCatalogOperations(db, transaction);
    const proof = {
      ...demo,
      database: settings.database,
      bucket: config.bucket,
      prefix: config.prefix,
      manifestSha256: sha256,
    };
    await writeFile(
      path.join(path.dirname(journal), 'database-verification.json'),
      json(proof, null, 2) + '\n',
      'utf8'
    );
    await record({ phase: 'verified', businessRows: proof.businessRows });
    console.log(json(proof));
  } finally {
    r2.destroy();
    await db.end();
    await closePool();
  }
}

run().catch((error) => {
  console.error('Catalog import stopped:', error.code || error.name, error.message);
  process.exitCode = 1;
});
