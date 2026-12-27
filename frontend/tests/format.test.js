import { describe, it, expect } from 'vitest';
import {
  formatVnd,
  formatVndExact,
  formatDate,
  getStatusMeta,
  PROMO_TYPE_LABELS,
  ROLE_LABELS,
} from '../src/utils/format.js';

describe('LUCID Frontend Formatting & Status Metadata', () => {
  it('định dạng tiền tệ VND nhất quán với phân tách hàng nghìn vi-VN', () => {
    expect(formatVnd(0)).toBe('0 ₫');
    expect(formatVnd('30000.00')).toBe('30.000 ₫');
    expect(formatVnd('1250000.00')).toBe('1.250.000 ₫');
    expect(formatVnd(null)).toBe('0 ₫');
    expect(formatVndExact('0.25')).toBe('0,25 ₫');
    expect(formatVndExact('10000000.00')).toBe('10.000.000 ₫');
    expect(formatVndExact('10000000.50')).toBe('10.000.000,5 ₫');
  });

  it('ánh xạ đầy đủ trạng thái đơn hàng, đổi trả, 5 vai trò và 5 loại khuyến mãi', () => {
    expect(getStatusMeta('PENDING').label).toBe('Chờ xác nhận');
    expect(getStatusMeta('COMPLETED').tone).toBe('green');
    expect(getStatusMeta('DELIVERY_FAILED').label).toBe('Giao thất bại');
    expect(getStatusMeta('INSPECTED').label).toBe('Đã kiểm định');
    expect(Object.keys(ROLE_LABELS)).toHaveLength(5);
    expect(Object.keys(PROMO_TYPE_LABELS)).toHaveLength(5);
    expect(formatDate('2026-12-02T10:00:00Z')).toMatch(/02\/12\/2026/);
  });
});
