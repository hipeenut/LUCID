import { z } from 'zod';
import { AppError } from '../utils/errors.js';

export const bigIntIdSchema = z
  .string()
  .regex(/^[1-9][0-9]*$/, 'ID phải là chuỗi số nguyên dương hợp lệ.');

export const cartSelectionSchema = z
  .array(
    bigIntIdSchema.refine(
      (id) => id.length < 19 || (id.length === 19 && id <= '9223372036854775807'),
      'ID exceeds bigint range.'
    )
  )
  .min(1)
  .refine((ids) => new Set(ids).size === ids.length, 'Duplicate cart item ID.');

export const moneyInputSchema = z.union([
  z.number().nonnegative(),
  z.string().regex(/^[0-9]+(\.[0-9]{1,4})?$/, 'Số tiền không hợp lệ.'),
]);

function formatZodIssues(error) {
  return (error.issues || []).map((issue) => ({
    field: issue.path.join('.') || 'body',
    reason: issue.message,
  }));
}

export function validate({ body, query, params } = {}) {
  return (req, _res, next) => {
    try {
      if (params) {
        const parsed = params.safeParse(req.params);
        if (!parsed.success) {
          return next(
            AppError.badRequest(
              'VALIDATION_ERROR',
              'Tham số đường dẫn không hợp lệ.',
              formatZodIssues(parsed.error)
            )
          );
        }
        req.validatedParams = parsed.data;
      }
      if (query) {
        const parsed = query.safeParse(req.query);
        if (!parsed.success) {
          return next(
            AppError.badRequest(
              'VALIDATION_ERROR',
              'Tham số truy vấn không hợp lệ.',
              formatZodIssues(parsed.error)
            )
          );
        }
        req.validatedQuery = parsed.data;
      }
      if (body) {
        const parsed = body.safeParse(req.body);
        if (!parsed.success) {
          return next(
            AppError.badRequest(
              'VALIDATION_ERROR',
              'Dữ liệu gửi lên không hợp lệ.',
              formatZodIssues(parsed.error)
            )
          );
        }
        req.validatedBody = parsed.data;
      }
      return next();
    } catch (err) {
      return next(err);
    }
  };
}
