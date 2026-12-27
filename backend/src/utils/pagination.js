import { AppError } from './errors.js';
export function parsePagination(
  query = {},
  { defaultLimit = 20, maxLimit = 100, maxPage = 1000000 } = {}
) {
  const pageValue = String(query.page ?? '1');
  const limitValue = String(query.limit ?? defaultLimit);
  if (
    !/^[1-9][0-9]*$/.test(pageValue) ||
    !/^[1-9][0-9]*$/.test(limitValue) ||
    !Number.isSafeInteger(Number(pageValue)) ||
    !Number.isSafeInteger(Number(limitValue)) ||
    Number(pageValue) > maxPage
  ) {
    throw AppError.badRequest(
      'INVALID_PAGINATION',
      `Trang và số dòng phải là số nguyên dương hợp lệ (trang tối đa ${maxPage}).`
    );
  }
  const page = Number(pageValue);
  const rawLimit = Number.parseInt(query.limit ?? String(defaultLimit), 10) || defaultLimit;
  const limit = Math.min(maxLimit, Math.max(1, rawLimit));
  const offset = (page - 1) * limit;
  return { page, limit, offset };
}

export function formatPaginated(data, total, page, limit) {
  const totalNum = Number(total) || 0;
  return {
    data,
    pagination: {
      page,
      limit,
      total: totalNum,
      totalPages: Math.max(1, Math.ceil(totalNum / limit)),
    },
  };
}
