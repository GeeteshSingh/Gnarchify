import { defineConfig } from 'vite';

function port(name: string, fallback: number): number {
  const value = process.env[name];
  if (value === undefined) return fallback;
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535) throw new Error(`Invalid ${name}`);
  return Number(value);
}

export default defineConfig({
  server: {
    host: '127.0.0.1',
    port: port('LIVELENS_FRONTEND_PORT', 5173),
    strictPort: true,
    proxy: {
      '/api': { target: `http://127.0.0.1:${port('LIVELENS_API_PORT', 8000)}`, rewrite: path => path.replace(/^\/api/, '') },
      '^/(demo|manifest|pipeline_run)\\.json$': { target: `http://127.0.0.1:${port('LIVELENS_REPLAY_PORT', 8001)}` }
    }
  }
});
