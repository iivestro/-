import { createDecipheriv } from 'node:crypto';
import { readFileSync } from 'node:fs';

const path = process.argv[2];
const keyHex = process.env.HADER_LOAD_ENVELOPE_KEY;
if (!path || !keyHex || !/^[0-9a-f]{64}$/.test(keyHex)) {
  throw new Error('Missing benchmark envelope or key');
}
if (process.stdout.isTTY) throw new Error('Benchmark output must be a private pipe');
const envelope = readFileSync(path);
if (envelope.length < 29 || envelope.length > 2097152) {
  throw new Error('Invalid benchmark envelope size');
}
const decipher = createDecipheriv('aes-256-gcm', Buffer.from(keyHex, 'hex'), envelope.subarray(0, 12));
decipher.setAAD(Buffer.from('hader-load-v1'));
decipher.setAuthTag(envelope.subarray(-16));
const data = Buffer.concat([decipher.update(envelope.subarray(12, -16)), decipher.final()]);
const limit = process.argv[3] ? Number(process.argv[3]) : undefined;
if (limit !== undefined) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 10000) {
    throw new Error('Invalid benchmark session limit');
  }
  const rows = data.toString('utf8').trimEnd().split('\n');
  if (rows.length < limit) throw new Error('Insufficient benchmark sessions');
  process.stdout.write(rows.slice(0, limit).join('\n') + '\n');
} else {
  process.stdout.write(data);
}
