import { pool, withTransaction } from '../config/db.js';
import { AppError } from '../utils/errors.js';
import { deleteR2Object, getR2Config, ownedR2Key, r2PrefixBase } from './r2.service.js';

export async function queueR2Cleanup(client, url, graceSeconds = 0) {
  await client.query(
    `INSERT INTO storage_cleanup_jobs (image_url, next_attempt_at)
     VALUES ($1, now() + $2::int * interval '1 second')
     ON CONFLICT (image_url) DO UPDATE SET next_attempt_at = EXCLUDED.next_attempt_at,
       attempts = 0, last_attempt_at = NULL, completed_at = NULL`,
    [url, graceSeconds]
  );
}

export async function reserveR2Upload(url) {
  // The cleanup intent must commit before any external write can take place.
  await queueR2Cleanup(pool, url, 3600);
}

async function isReferenced(client, url, config) {
  const result = await client.query(
    `SELECT 1 FROM product_images WHERE image_url = $1
     UNION ALL
     SELECT 1 FROM order_items WHERE image_url_snapshot = $1
     UNION ALL
     SELECT 1 FROM hero_banners WHERE image_url = $1 OR original_image_url = $1
     UNION ALL
     SELECT 1 FROM brands WHERE banner_image_url = $1 OR banner_original_image_url = $1
     UNION ALL
     SELECT 1 FROM image_provenance WHERE original_image_url = $1 OR r2_object_key = $2
     LIMIT 1`,
    [url, ownedR2Key(url, config)]
  );
  return result.rowCount > 0;
}

export async function lockR2Upload(client, url) {
  const {
    rows: [job],
  } = await client.query(
    'SELECT completed_at FROM storage_cleanup_jobs WHERE image_url = $1 FOR UPDATE',
    [url]
  );
  if (job && job.completed_at === null) return;
  if (!(await isReferenced(client, url, getR2Config()))) {
    throw AppError.conflict(
      'IMAGE_UPLOAD_RETRY',
      'Phiên tải ảnh đã hết hiệu lực. Vui lòng tải lại ảnh.'
    );
  }
}

export async function finishR2Upload(client, url) {
  await client.query('UPDATE storage_cleanup_jobs SET completed_at = now() WHERE image_url = $1', [
    url,
  ]);
}

export async function scheduleImmediateR2Cleanup(url) {
  await pool.query(
    'UPDATE storage_cleanup_jobs SET next_attempt_at = now() WHERE image_url = $1 AND completed_at IS NULL',
    [url]
  );
}

export async function runR2Cleanup({ limit = 25, imageUrl = null } = {}) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    throw new Error('Invalid cleanup limit');
  const config = getR2Config();
  if (imageUrl && !ownedR2Key(imageUrl, config)) throw new Error('Invalid cleanup URL');
  const totals = { deleted: 0, referenced: 0, failed: 0 };

  for (let i = 0; i < limit; i += 1) {
    const outcome = await withTransaction(async (client) => {
      const {
        rows: [job],
      } = await client.query(
        `SELECT cleanup_id, image_url FROM storage_cleanup_jobs
         WHERE completed_at IS NULL AND attempts < 10 AND next_attempt_at <= now()
           AND starts_with(image_url, $1)
           AND substr(image_url, length($1) + 1) ~ '^(products/[1-9][0-9]*/[a-f0-9]{64}|banners/[a-f0-9]{64})[.](jpg|png|webp)$'
           AND ($2::text IS NULL OR image_url = $2)
         ORDER BY next_attempt_at, cleanup_id LIMIT 1 FOR UPDATE SKIP LOCKED`,
        [r2PrefixBase(config), imageUrl]
      );
      if (!job) return null;
      const used = await isReferenced(client, job.image_url, config);
      if (!used) {
        try {
          const key = ownedR2Key(job.image_url, config);
          if (!key) throw new Error('Invalid cleanup key');
          await deleteR2Object(key, config);
        } catch {
          await client.query(
            `UPDATE storage_cleanup_jobs SET last_attempt_at = now(), attempts = attempts + 1,
               next_attempt_at = now() + least(3600, 30 * power(2, attempts)) * interval '1 second'
             WHERE cleanup_id = $1`,
            [job.cleanup_id]
          );
          return 'failed';
        }
      }
      await client.query(
        'UPDATE storage_cleanup_jobs SET completed_at = now() WHERE cleanup_id = $1',
        [job.cleanup_id]
      );
      return used ? 'referenced' : 'deleted';
    });
    if (!outcome) break;
    totals[outcome] += 1;
  }
  return totals;
}
