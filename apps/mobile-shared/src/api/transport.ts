export class ApiError extends Error {
  constructor(readonly status: number) {
    super('تعذر إكمال الطلب');
  }
}

type RequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  csrf?: string;
};

const maxJsonBytes = 2 * 1024 * 1024;

function validateOrigin(origin: string): URL {
  const base = new URL(origin);
  if (
    base.protocol !== 'https:' ||
    base.username ||
    base.password ||
    base.pathname !== '/' ||
    base.search ||
    base.hash
  ) {
    throw new Error('HTTPS origin required');
  }
  return base;
}

function resolveRoute(base: URL, path: string): URL {
  const url = new URL(path, base);
  if (
    url.origin !== base.origin ||
    url.username ||
    url.password ||
    url.hash ||
    !url.pathname.startsWith('/v2/') ||
    /%(?:2f|5c|2e)/i.test(url.pathname)
  ) {
    throw new Error('Invalid API route');
  }
  return url;
}

async function decodeResponse<T>(
  response: Response,
  url: URL,
  decode: (value: unknown) => T,
  signal: AbortSignal,
): Promise<T> {
  if (response.redirected || (response.url && response.url !== url.toString())) {
    throw new Error('Unexpected response URL');
  }
  if (!response.ok) throw new ApiError(response.status);
  const declaredLength = response.headers.get('content-length');
  if (
    declaredLength !== null &&
    (!/^\d+$/.test(declaredLength) || Number(declaredLength) > maxJsonBytes)
  ) {
    throw new Error('Invalid response size');
  }
  const raw = await response.text();
  if (signal.aborted) throw new Error('Request timed out');
  if (raw.length > maxJsonBytes) throw new Error('Invalid response size');
  const contentType = (response.headers.get('content-type') ?? '')
    .split(';')[0]
    ?.trim()
    .toLowerCase();
  if (raw && contentType !== 'application/json') throw new Error('Invalid response type');
  const value: unknown = raw ? JSON.parse(raw) : null;
  return decode(value);
}

/** Shared transport; no cross-origin requests or writes without CSRF. */
export function createTransport(origin: string) {
  const base = validateOrigin(origin);
  return async function request<T>(
    path: string,
    decode: (value: unknown) => T,
    options: RequestOptions = {},
  ): Promise<T> {
    const url = resolveRoute(base, path);
    const method = options.method ?? 'GET';
    if (method !== 'GET' && !options.csrf) throw new Error('CSRF required');
    const multipart = options.body instanceof FormData;
    const body = multipart ? (options.body as FormData) : JSON.stringify(options.body);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('Request timed out'));
        controller.abort();
      }, multipart ? 60000 : 15000);
    });
    // Some native network implementations may ignore abort. Bound the entire
    // operation (including response decoding) without ever retrying a write.
    const operation = async () => {
      const response = await fetch(url.toString(), {
        method,
        credentials: 'include',
        redirect: 'error',
        cache: 'no-store',
        headers: {
          Accept: 'application/json',
          ...(options.body === undefined || multipart ? {} : { 'Content-Type': 'application/json' }),
          ...(options.csrf ? { 'X-CSRFToken': options.csrf, Origin: base.origin } : {}),
        },
        ...(body === undefined ? {} : { body }),
        signal: controller.signal,
      });
      if (controller.signal.aborted) throw new Error('Request timed out');
      return await decodeResponse(response, url, decode, controller.signal);
    };
    try {
      return await Promise.race([operation(), deadline]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  };
}
// Not enabled until native cookie handling, CSRF and redirect behavior are verified on both platforms.
