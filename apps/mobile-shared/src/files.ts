import * as DocumentPicker from 'expo-document-picker';
import * as FS from 'expo-file-system/legacy';
const docs = ['application/pdf', 'image/jpeg', 'image/png'];
const images = ['image/jpeg', 'image/png', 'image/webp'];
export async function pickAndUpload(
  kind: 'document' | 'image',
  field: 'file' | 'image',
  extra: Record<string, string>,
  upload: (data: FormData) => Promise<unknown>,
) {
  const options = {
    document: { types: docs, maxSize: 10 * 1024 * 1024 },
    image: { types: images, maxSize: 5 * 1024 * 1024 },
  }[kind];
  const result = await DocumentPicker.getDocumentAsync({
    type: options.types,
    multiple: false,
    copyToCacheDirectory: true,
  });
  if (result.canceled) return false;
  const a = result.assets[0];
  if (!a) throw new Error('Missing file');
  const cached = !!FS.cacheDirectory && a.uri.startsWith(FS.cacheDirectory);
  try {
    if (!cached) throw new Error('Private cache unavailable');
    const info = await FS.getInfoAsync(a.uri);
    if (
      !info.exists ||
      info.isDirectory ||
      typeof info.size !== 'number' ||
      info.size <= 0 ||
      info.size > options.maxSize
    )
      throw new Error('Invalid file size');
    if (!a.mimeType || !options.types.includes(a.mimeType))
      throw new Error('Invalid file type');
    const form = new FormData();
    // React Native FormData accepts native URI parts, rather than web Blob instances.
    form.append(field, { uri: a.uri, name: a.name, type: a.mimeType } as unknown as Blob);
    for (const [key, value] of Object.entries(extra)) form.append(key, value);
    await upload(form);
    return true;
  } finally {
    if (cached) await FS.deleteAsync(a.uri, { idempotent: true });
  }
}
