import { execSync } from 'node:child_process';
import { defineConfig, loadEnv } from 'vite';

/** Short commit SHA of the build, injected as `__BUILD_ID__`. `git` may be absent (e.g. a
 * tarball build), so a failed lookup falls back to `dev` rather than breaking the build. */
function buildRevision(): string {
  try {
    return execSync('git rev-parse --short HEAD', { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'dev';
  } catch {
    return 'dev';
  }
}

function number(name: string, value: string | undefined, fallback: number): number {
  if (value === undefined || value === '') return fallback;
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535) throw new Error(`Invalid ${name}`);
  return Number(value);
}

/** Subpath the built bundle is hosted under, e.g. LIVELENS_BASE=/livelens/. Public routes are
 * hash fragments, so a subpath needs no server rewrite rules; only asset URLs change. */
function basePath(value: string | undefined): string {
  if (value === undefined || value === '') return '/';
  if (value === './' || /^\/[^\s]*\/$/.test(value)) return value;
  throw new Error('Invalid LIVELENS_BASE: use "/", "./", or a path that starts and ends with "/" such as "/livelens/"');
}

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const proxy = {
    '/api': { target: `http://127.0.0.1:${number('LIVELENS_API_PORT', env.LIVELENS_API_PORT, 8000)}`, rewrite: (path: string) => path.replace(/^\/api/, '') },
    '^/(demo|manifest|pipeline_run)\\.json$': { target: `http://127.0.0.1:${number('LIVELENS_REPLAY_PORT', env.LIVELENS_REPLAY_PORT, 8001)}` }
  };
  return {
    base: basePath(process.env.VITE_BASE ?? process.env.LIVELENS_BASE),
    define: { __BUILD_ID__: JSON.stringify(buildRevision()) },
    plugins: [
      {
        name: 'livelens-build-id',
        transformIndexHtml(html: string) {
          return html.replace('</head>', `<meta name="livelens-build" content="${buildRevision()}" /></head>`);
        }
      }
    ],
    server: {
      host: '127.0.0.1',
      port: number('LIVELENS_FRONTEND_PORT', env.LIVELENS_FRONTEND_PORT, 5173),
      strictPort: true,
      proxy,
    },
    preview: {
      host: '127.0.0.1',
      port: number('LIVELENS_FRONTEND_PORT', env.LIVELENS_FRONTEND_PORT, 4173),
      strictPort: true,
      proxy,
    }
  };
});
