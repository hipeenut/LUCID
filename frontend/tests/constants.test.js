import { describe, expect, it } from 'vitest';
import {
  computeFlashSalePrice,
  formatVoucherBenefit,
  formatVoucherReason,
  isSafeExternalUrl,
  isSafeInternalPath,
  STAFF_ROLES,
} from '../src/utils/constants.js';

describe('Shared Storefront & Security Constants/Helpers (v1.3.0)', () => {
  it('validates safe internal paths and rejects open redirects / XSS schemes', () => {
    expect(isSafeInternalPath('/products')).toBe(true);
    expect(isSafeInternalPath('/products?gender=WOMEN&sort=newest')).toBe(true);
    expect(isSafeInternalPath('/flash-sale')).toBe(true);

    expect(isSafeInternalPath('javascript:alert(1)')).toBe(false);
    expect(isSafeInternalPath('https://evil.example/phish')).toBe(false);
    expect(isSafeInternalPath('//evil.example/path')).toBe(false);
    expect(isSafeInternalPath('/\\evil.example')).toBe(false);
    expect(isSafeInternalPath('/bad\nheader')).toBe(false);
    expect(isSafeInternalPath('')).toBe(false);
    expect(isSafeInternalPath(null)).toBe(false);
  });

  it('validates external attribution URLs to http/https only', () => {
    expect(isSafeExternalUrl('https://creativecommons.org/licenses/by/4.0/')).toBe(true);
    expect(isSafeExternalUrl('http://example.com/dataset')).toBe(true);
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeExternalUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeExternalUrl('/relative/path')).toBe(false);
  });

  it('computes flash sale pricing with percentage, fixed amount, and maxDiscount cap', () => {
    const pct = computeFlashSalePrice({
      sellingPrice: 1000000,
      discountType: 'PERCENT',
      discountValue: 25,
      maxDiscount: 150000,
    });
    expect(pct.original).toBe(1000000);
    expect(pct.discountAmount).toBe(150000);
    expect(pct.final).toBe(850000);
    expect(pct.discountLabel).toBe('-25%');

    const fixed = computeFlashSalePrice({
      sellingPrice: 300000,
      discountType: 'FIXED_AMOUNT',
      discountValue: 500000,
    });
    expect(fixed.final).toBe(0);
    expect(fixed.discountAmount).toBe(300000);
  });

  it('formats voucher benefits, reasons, and exports standard staff roles', () => {
    expect(STAFF_ROLES).toEqual(['ADMIN', 'WAREHOUSE_STAFF', 'ORDER_STAFF', 'PROMOTION_STAFF']);
    expect(
      formatVoucherBenefit({ discountType: 'PERCENT', discountValue: 15, maxDiscount: 100000 })
    ).toContain('15%');
    expect(formatVoucherBenefit({ discountType: 'FREE_SHIP' })).toBe('Miễn phí vận chuyển');
    expect(formatVoucherReason('VOUCHER_EXPIRED')).toContain('hết hạn');
    expect(formatVoucherReason('UNKNOWN_CODE')).toBe('UNKNOWN_CODE');
  });
});
