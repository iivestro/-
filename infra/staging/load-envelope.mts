import { createDecipheriv } from 'node:crypto';
import { readSync } from 'node:fs';

const keyHex = process.env.HADER_LOAD_ENVELOPE_KEY;
if (!keyHex || !/^[0-9a-f]{64}$/.test(keyHex)) {
  throw new Error('Missing benchmark envelope key');
}
if (process.stdout.isTTY) throw new Error('Benchmark output must be a private pipe');
const limit = process.argv[2] === undefined ? undefined : Number(process.argv[2]);
if (
  process.argv.length > 3 ||
  (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 1 || limit > 10000))
) {
  throw new Error('Invalid benchmark session limit');
}
// Read the encrypted envelope from a caller-opened input stream, never a CLI path.
const maxSize = 2097152;
const buffer = Buffer.alloc(maxSize + 1);
let length = 0;
while (length < buffer.length) {
  const count = readSync(0, buffer, length, buffer.length - length, null);
  if (count === 0) break;
  length += count;
}
const envelope = buffer.subarray(0, length);
if (envelope.length < 29 || envelope.length > maxSize) {
  throw new Error('Invalid benchmark envelope size');
}
const decipher = createDecipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), envelope.subarray(0, 12));
decipher.setAAD(Buffer.from('hader-load-v1'));
decipher.setAuthTag(envelope.subarray(-16));
const data = Buffer.concat([decipher.update(envelope.subarray(12, -16)), decipher.final()]);
if (limit !== undefined) {
  const rows = data.toString('utf8').trimEnd().split('\n');
  if (rows.length < limit) throw new Error('Insufficient benchmark sessions');
  process.stdout.write(rows.slice(0, limit).join('\n') + '\n');
} else {
  process.stdout.write(data);
}
