/** Injected by vite.config.ts (`define: { __BUILD_ID__ }`). It carries only the short
 * commit SHA of the build so a retest can prove which revision it is looking at, or `dev`
 * when git is unavailable. Nothing else (no environment, host, or key) is exposed. */
declare const __BUILD_ID__: string;

export const BUILD_ID: string = typeof __BUILD_ID__ === 'string' && __BUILD_ID__ ? __BUILD_ID__ : 'dev';
