/**
 * 內容安全政策（CSP）：打包時用 <meta> 寫進 index.html。
 * GitHub Pages 不能設回應標頭，所以只能用 meta；meta 不支援 frame-ancestors，那一項做不到。
 * 開發模式（Vite 熱更新要用內嵌腳本）不套用，只有 `vite build` 的成品才有。
 */
import type { Plugin } from 'vite';

/** 中繼位址要同時開 http(s) 與 ws(s)：遊戲只走 WebSocket，但寫兩種比較不會因為瀏覽器差異被擋 */
export function relaySources(relayUrl: string | undefined): string[] {
  const given = relayUrl?.trim();
  if (!given) return [];
  let url: URL;
  try {
    url = new URL(given);
  } catch {
    throw new Error(`VITE_RELAY_URL 不是合法網址：${given}`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`VITE_RELAY_URL 只能是 http(s)：${given}`);
  }
  const secure = url.protocol === 'https:';
  return [`${secure ? 'https' : 'http'}://${url.host}`, `${secure ? 'wss' : 'ws'}://${url.host}`];
}

export function contentSecurityPolicy(relayUrl: string | undefined): string {
  const directives: Record<string, string[]> = {
    'default-src': ["'none'"],
    'script-src': ["'self'"],
    // React 用行內 style 屬性，style-src 要放行 'unsafe-inline'；腳本不放行
    'style-src': ["'self'", "'unsafe-inline'"],
    'img-src': ["'self'", 'data:', 'blob:'],
    'font-src': ["'self'"],
    'connect-src': ["'self'", ...relaySources(relayUrl)],
    // 房間運算的 Web Worker
    'worker-src': ["'self'", 'blob:'],
    'manifest-src': ["'self'"],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, sources]) => `${name} ${sources.join(' ')}`)
    .join('; ');
}

/** 把 CSP 的 <meta> 放在 <head> 最前面（要在任何腳本與樣式之前生效） */
export function withCsp(html: string, policy: string): string {
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policy}" />`;
  return html.replace(/<head>/, `<head>\n    ${meta}`);
}

export function csp(): Plugin {
  return {
    name: 'csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => withCsp(html, contentSecurityPolicy(process.env.VITE_RELAY_URL)),
    },
  };
}
