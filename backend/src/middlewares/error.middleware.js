import { AppError, mapPgError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';

export function notFoundMiddleware(_req, res) {
  res.status(404).json({
    code: 'NOT_FOUND',
    message: 'Đường dẫn API không tồn tại.',
  });
}

export function errorMiddleware(err, req, res, _next) {
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({
      code: 'INVALID_JSON',
      message: 'Nội dung JSON gửi lên không hợp lệ.',
    });
  }

  if (err?.name === 'MulterError') {
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? 'Kích thước tệp tải lên vượt quá giới hạn 5 MB.'
        : 'Lỗi xử lý tệp tải lên.';
    return res.status(400).json({ code: 'UPLOAD_ERROR', message });
  }

  let handled = err instanceof AppError ? err : mapPgError(err);

  if (!handled) {
    const statusCode = err?.statusCode && Number.isInteger(err.statusCode) ? err.statusCode : 500;
    const code = err?.code && statusCode < 500 ? err.code : 'INTERNAL_SERVER_ERROR';
    const message =
      statusCode < 500 && err?.message ? err.message : 'Đã xảy ra lỗi hệ thống. Vui lòng thử lại.';
    handled = new AppError(statusCode, code, message);
  }

  if (handled.statusCode >= 500) {
    logger.error(
      { err: err?.message, path: req.originalUrl, method: req.method },
      'Unhandled API error'
    );
  }

  const payload = {
    code: handled.code,
    message: handled.message,
  };
  if (handled.details) {
    payload.details = handled.details;
  }
  return res.status(handled.statusCode).json(payload);
}
