import { afterEach, expect, jest, test } from '@jest/globals';
import { readPrivateDocument } from '../../apps/mobile-shared/src/api/private-document';
import { pickAndUpload } from '../../apps/mobile-shared/src/files';
import * as Picker from 'expo-document-picker';
import * as FS from 'expo-file-system/legacy';
import { origin } from './api-fixtures';

jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }), { virtual: true });
jest.mock(
  'expo-file-system/legacy',
  () => ({
    cacheDirectory: 'file:///synthetic-cache/',
    getInfoAsync: jest.fn(),
    deleteAsync: jest.fn(async () => undefined),
  }),
  { virtual: true },
);

const originalReader = Object.getOwnPropertyDescriptor(globalThis, 'FileReader');
const getDocument = jest.mocked(Picker.getDocumentAsync);
const getInfo = jest.mocked(FS.getInfoAsync);
const remove = jest.mocked(FS.deleteAsync);
const url = new URL(origin + '/v2/medical/records');
function binary(data: Uint8Array) {
  return new Response(data, {
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Length': String(data.length),
    },
  });
}
function reader(mode: 'valid' | 'error' | 'nonstring' = 'valid') {
  class FixtureReader {
    result: unknown;
    onload?: () => void;
    onerror?: () => void;
    async readAsDataURL(blob: Blob) {
      if (mode === 'error') {
        this.onerror?.();
        return;
      }
      this.result =
        mode === 'nonstring'
          ? null
          : 'data:application/octet-stream;base64,' +
            Buffer.from(await blob.arrayBuffer()).toString('base64');
      this.onload?.();
    }
  }
  Object.defineProperty(globalThis, 'FileReader', {
    configurable: true,
    writable: true,
    value: FixtureReader,
  });
}
afterEach(() => {
  if (originalReader) Object.defineProperty(globalThis, 'FileReader', originalReader);
  else Reflect.deleteProperty(globalThis, 'FileReader');
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

test('private PDF checks signature and revalidates session before releasing bytes', async () => {
  reader();
  const payload = Buffer.from('%PDF-1.0 synthetic');
  const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(binary(payload));
  const verify = jest.fn(async () => undefined);
  await expect(readPrivateDocument(url, 'application/pdf', verify)).resolves.toEqual({
    mime: 'application/pdf',
    base64: payload.toString('base64'),
  });
  expect(verify).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenCalledWith(
    url.href,
    expect.objectContaining({ credentials: 'include', redirect: 'error', cache: 'no-store' }),
  );
});

test('private document rejects a session change even after a successful download', async () => {
  reader();
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(binary(Buffer.from('%PDF-1.0 synthetic')));
  const verify = jest
    .fn<() => Promise<void>>()
    .mockResolvedValueOnce(undefined)
    .mockRejectedValueOnce(new Error('Session changed'));
  await expect(readPrivateDocument(url, 'application/pdf', verify)).rejects.toThrow(
    'Session changed',
  );
});

test('private reader rejects wrong signatures and malformed decoder results', async () => {
  const fetch = jest.spyOn(globalThis, 'fetch');
  const verify = async () => undefined;
  for (const mode of ['valid', 'nonstring', 'error'] as const) {
    reader(mode);
    fetch.mockResolvedValueOnce(binary(Buffer.from('synthetic')));
    await expect(readPrivateDocument(url, 'application/pdf', verify)).rejects.toThrow();
  }
});

test('WebP requires a matching RIFF container and WEBP marker', async () => {
  reader();
  const fetch = jest.spyOn(globalThis, 'fetch');
  const bytes = Buffer.from('RIFF0000WEBPsynthetic');
  fetch.mockResolvedValueOnce(binary(bytes));
  await expect(readPrivateDocument(url, 'image/webp', async () => undefined)).resolves.toEqual({
    mime: 'image/webp',
    base64: bytes.toString('base64'),
  });
  fetch.mockResolvedValueOnce(binary(Buffer.from('RIFF0000FAKEsynthetic')));
  await expect(readPrivateDocument(url, 'image/webp', async () => undefined)).rejects.toThrow(
    'Invalid WebP signature',
  );
});

const asset = {
  uri: 'file:///synthetic-cache/report.pdf',
  name: 'report.pdf',
  mimeType: 'application/pdf',
};
function picked(value = asset) {
  return { canceled: false as const, assets: [value] };
}

test('cancelled file selection does not upload or access storage', async () => {
  getDocument.mockResolvedValueOnce({ canceled: true, assets: null });
  const upload = jest.fn(async () => undefined);
  await expect(pickAndUpload('document', 'file', {}, upload)).resolves.toBe(false);
  expect(upload).not.toHaveBeenCalled();
  expect(getInfo).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
});

test('medical upload rejects paths outside the app cache without deleting them', async () => {
  getDocument.mockResolvedValueOnce(picked({ ...asset, uri: 'file:///elsewhere/report.pdf' }));
  await expect(pickAndUpload('document', 'file', {}, jest.fn())).rejects.toThrow(
    'Private cache unavailable',
  );
  expect(getInfo).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
});

test('invalid size and MIME always clean the selected cached file', async () => {
  getDocument.mockResolvedValueOnce(picked());
  getInfo.mockResolvedValueOnce({
    exists: true,
    isDirectory: false,
    size: 10 * 1024 * 1024 + 1,
    uri: asset.uri,
    modificationTime: 0,
  });
  await expect(pickAndUpload('document', 'file', {}, jest.fn())).rejects.toThrow(
    'Invalid file size',
  );
  getDocument.mockResolvedValueOnce(picked({ ...asset, mimeType: 'text/html' }));
  getInfo.mockResolvedValueOnce({
    exists: true,
    isDirectory: false,
    size: 12,
    uri: asset.uri,
    modificationTime: 0,
  });
  await expect(pickAndUpload('document', 'file', {}, jest.fn())).rejects.toThrow(
    'Invalid file type',
  );
  expect(remove).toHaveBeenCalledTimes(2);
  expect(remove).toHaveBeenLastCalledWith(asset.uri, { idempotent: true });
});

test('successful and failed uploads clean the cache after the adapter finishes', async () => {
  for (const fail of [false, true]) {
    getDocument.mockResolvedValueOnce(picked());
    getInfo.mockResolvedValueOnce({
      exists: true,
      isDirectory: false,
      size: 12,
      uri: asset.uri,
      modificationTime: 0,
    });
    const upload = jest.fn(async (form: FormData) => {
      expect(form.get('title')).toBe('synthetic');
      if (fail) throw new Error('fixture');
    });
    const operation = pickAndUpload('document', 'file', { title: 'synthetic' }, upload);
    if (fail) await expect(operation).rejects.toThrow('fixture');
    else await expect(operation).resolves.toBe(true);
    expect(upload).toHaveBeenCalledTimes(1);
  }
  expect(remove).toHaveBeenCalledTimes(2);
});
