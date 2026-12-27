import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { checkDatabaseHealth } from './config/db.js';
import { createApiV1Router } from './routes/index.js';
import { readUploadedImage } from './services/storage.service.js';
import { errorMiddleware, notFoundMiddleware } from './middlewares/error.middleware.js';

export function createApp({ dbHealthCheck = checkDatabaseHealth } = {}) {
  const app = express();

  if (env.isProduction) {
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      frameguard: { action: 'deny' },
    })
  );
  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || env.corsOrigins.includes(origin)) {
          return callback(null, true);
        }
        const err = new Error('Origin không nằm trong danh sách cho phép.');
        err.statusCode = 403;
        err.code = 'CORS_NOT_ALLOWED';
        return callback(err);
      },
      credentials: true,
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));

  // Chỉ phục vụ thư mục upload cục bộ khi chạy driver local (M-06)
  if (env.storage.driver === 'local') {
    app.use('/uploads', express.static(env.storage.uploadDir));
  }

  // Phục vụ ảnh sản phẩm lưu trên Local / Netlify Blobs / Supabase Storage qua /api/v1/uploads/:key
  if (['local', 'netlify-blobs', 'supabase'].includes(env.storage.driver)) {
    app.get('/api/v1/uploads/:key', async (req, res, next) => {
      try {
        const asset = await readUploadedImage(req.params.key);
        if (!asset) {
          return res.status(404).json({
            code: 'NOT_FOUND',
            message: 'Không tìm thấy tệp hình ảnh.',
          });
        }
        res.set('Content-Type', asset.mime);
        res.set('Cache-Control', 'public, max-age=31536000, immutable');
        return res.send(asset.buffer);
      } catch (err) {
        return next(err);
      }
    });
  }

  app.use('/api/v1', (_req, res, next) => {
    res.set('Cache-Control', 'private, no-store');
    next();
  });
  app.use('/api/v1', createApiV1Router({ dbHealthCheck }));

  app.use(notFoundMiddleware);
  app.use(errorMiddleware);

  return app;
}
