const maxBytes = 10 * 1024 * 1024;
const signatures = {
  'application/pdf': 'JVBERi0',
  'image/jpeg': '/9j/',
  'image/png': 'iVBORw0KGgo',
  'image/webp': 'UklGR',
} as const;

export type MedicalMime = keyof typeof signatures;
export type PrivateDocument = { mime: MedicalMime; base64: string };

function validMime(value: string): value is MedicalMime {
  return Object.hasOwn(signatures, value);
}

export async function readPrivateDocument(
  url: URL,
  mime: string,
  assertSession: () => Promise<unknown>,
): Promise<PrivateDocument> {
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.hash ||
    !url.pathname.startsWith('/v2/') ||
    /%(?:2f|5c|2e)/i.test(url.pathname)
  )
    throw new Error('Invalid medical document route');
  if (!validMime(mime)) throw new Error('Unsupported medical document');
  await assertSession();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url.href, {
      credentials: 'include',
      redirect: 'error',
      cache: 'no-store',
      // DRF negotiates a renderer before returning the binary FileResponse.
      // Accept JSON for negotiation/errors; still require octet-stream below.
      headers: { Accept: 'application/octet-stream, application/json;q=0.9' },
      signal: controller.signal,
    });
    const length = Number(response.headers.get('content-length'));
    if (
      !response.ok ||
      response.redirected ||
      (response.url && response.url !== url.href) ||
      response.headers.get('content-type') !== 'application/octet-stream' ||
      !Number.isSafeInteger(length) ||
      length < 1 ||
      length > maxBytes
    ) {
      throw new Error('Invalid medical document response');
    }
    const blob = await response.blob();
    if (blob.size !== length) throw new Error('Unexpected medical document length');
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Unable to decode medical document'));
      reader.onload = () => {
        const raw = reader.result;
        if (typeof raw !== 'string') return reject(new Error('Invalid medical document'));
        const data = raw.split(';base64,')[1];
        if (!data?.startsWith(signatures[mime]) || data.length !== 4 * Math.ceil(length / 3)) {
          return reject(new Error('Invalid medical document signature'));
        }
        if (mime === 'image/webp' && atob(data.slice(0, 16)).slice(8) !== 'WEBP') {
          return reject(new Error('Invalid WebP signature'));
        }
        resolve(data);
      };
      reader.readAsDataURL(blob);
    });
    await assertSession();
    return { mime, base64 };
  } finally {
    clearTimeout(timer);
  }
}
