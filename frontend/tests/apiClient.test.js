import { afterEach, describe, it, expect, vi } from 'vitest';
import { api, getApiBaseUrl } from '../src/services/apiClient.js';

describe('T03 Frontend apiClient configuration', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('mặc định sử dụng /api/v1 khi không truyền biến môi trường', () => {
    expect(getApiBaseUrl({})).toBe('/api/v1');
  });

  it('chuẩn hóa bỏ dấu gạch chéo dư ở cuối VITE_API_BASE_URL', () => {
    expect(getApiBaseUrl({ VITE_API_BASE_URL: 'http://localhost:4000/api/v1/' })).toBe(
      'http://localhost:4000/api/v1'
    );
  });

  it('hiển thị đúng thông báo lỗi mạng chuẩn khi kết nối thất bại', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    await expect(api.get('/products')).rejects.toThrow('Lỗi mạng. Vui lòng thử lại !');
  });

  it('F32: chuyển đổi HTTP 413 plain-text từ gateway (Vercel 4.5 MB) thành thông báo tiếng Việt rõ ràng', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('Request Entity Too Large', {
          status: 413,
          headers: { 'Content-Type': 'text/plain' },
        })
      )
    );
    await expect(api.post('/admin/banners', new FormData())).rejects.toMatchObject({
      status: 413,
      code: 'HTTP_413',
      message: expect.stringMatching(/4\.5 MB/),
    });
  });

  it('F32: giữ nguyên mã lỗi và thông điệp JSON khi server trả HTTP 413 có body JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ code: 'FILE_TOO_LARGE', message: 'Ảnh vượt 5 MB.' }), {
          status: 413,
          headers: { 'Content-Type': 'application/json' },
        })
      )
    );
    await expect(api.post('/admin/banners', new FormData())).rejects.toMatchObject({
      status: 413,
      code: 'FILE_TOO_LARGE',
      message: 'Ảnh vượt 5 MB.',
    });
  });
});
