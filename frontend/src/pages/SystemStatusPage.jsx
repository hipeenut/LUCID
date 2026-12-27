import { useEffect, useState } from 'react';
import { fetchApiStatus } from '../services/apiClient.js';

export function SystemStatusPage() {
  const [health, setHealth] = useState({ loading: true, result: null });
  const [ready, setReady] = useState({ loading: true, result: null });

  useEffect(() => {
    let active = true;
    async function load() {
      const [h, r] = await Promise.all([fetchApiStatus('/health'), fetchApiStatus('/ready')]);
      if (!active) return;
      setHealth({ loading: false, result: h });
      setReady({ loading: false, result: r });
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="min-h-screen bg-cream px-4 py-16 text-ink">
      <section className="mx-auto max-w-2xl border border-border bg-canvas p-8 sm:p-12">
        <p className="text-xs tracking-[0.25em] text-bronze-text uppercase">
          Luxury &amp; Minimalism · Trạng thái hệ thống
        </p>
        <h1 className="mt-3 font-serif text-4xl font-normal tracking-[0.2em]">L U C I D</h1>
        <p className="mt-4 text-sm leading-relaxed text-muted-strong">
          Kiểm tra trực tiếp trạng thái hoạt động của máy chủ API và kết nối cơ sở dữ liệu
          PostgreSQL.
        </p>

        <div className="mt-8 grid gap-4 sm:grid-cols-2">
          <div className="border border-border p-4">
            <h2 className="text-xs font-medium tracking-[0.15em] text-muted-strong uppercase">
              API Health (/api/v1/health)
            </h2>
            <p className="mt-2 text-sm font-medium">
              {health.loading
                ? 'Đang kiểm tra...'
                : health.result?.ok
                  ? 'Hoạt động (200 OK)'
                  : `Chưa kết nối (${health.result?.status || 'OFFLINE'})`}
            </p>
          </div>

          <div className="border border-border p-4">
            <h2 className="text-xs font-medium tracking-[0.15em] text-muted-strong uppercase">
              PostgreSQL Ready (/api/v1/ready)
            </h2>
            <p className="mt-2 text-sm font-medium">
              {ready.loading
                ? 'Đang kiểm tra...'
                : ready.result?.ok
                  ? `Kết nối thật (${ready.result.data?.database?.name || 'PostgreSQL'})`
                  : `Chưa sẵn sàng (${ready.result?.status || 'OFFLINE'})`}
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
