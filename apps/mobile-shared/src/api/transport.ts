export class ApiError extends Error {
  constructor(readonly status: number) { super('تعذر إكمال الطلب'); }
}
export function createTransport(origin: string) {
  const base = new URL(origin);
  if (base.protocol !== 'https:' || base.username || base.password || base.pathname !== '/' || base.search || base.hash) {
    throw new Error('HTTPS origin required');
  }
  return async function request<T>(path: string, decode: (value: unknown) => T, options: {method?: 'GET'|'POST'|'PUT'|'PATCH'|'DELETE'; body?: unknown; csrf?: string} = {}): Promise<T> {
    const url = new URL(path, base);
    if (url.origin !== base.origin || url.username || url.password || url.hash || !url.pathname.startsWith('/v2/') || /%(?:2f|5c|2e)/i.test(url.pathname)) throw new Error('Invalid API route');
    const method = options.method ?? 'GET';
    if (method !== 'GET' && !options.csrf) throw new Error('CSRF required');
    const multipart = options.body instanceof FormData;
    const body = multipart ? options.body as FormData : JSON.stringify(options.body);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), multipart ? 60000 : 15000);
    try {
      const response = await fetch(url.toString(), {
        method, credentials: 'include', redirect: 'error', cache: 'no-store',
        headers: {Accept:'application/json', ...(options.body === undefined || multipart ? {} : {'Content-Type':'application/json'}), ...(options.csrf ? {'X-CSRFToken':options.csrf, Origin: base.origin} : {})},
        ...(body === undefined ? {} : {body}),
        signal: controller.signal
      });
      if (response.redirected || (response.url && response.url !== url.toString())) throw new Error('Unexpected response URL');
      if (!response.ok) throw new ApiError(response.status);
      const raw = await response.text();
      const value: unknown = raw ? JSON.parse(raw) : null;
      return decode(value);
    } finally { clearTimeout(timer); }
  };
}
// Not enabled until native cookie handling, CSRF and redirect behavior are verified on both platforms.
