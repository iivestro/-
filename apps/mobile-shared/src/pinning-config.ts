/// <reference types="node" />
import { Buffer } from 'node:buffer';
export type PinConfig = { host: string; pins: readonly string[] };
export function parsePins(raw: string | undefined, origin: URL | undefined): PinConfig | undefined {
  if (raw === undefined || raw.trim() === '') return undefined;
  const pins = raw.split(',').map((value) => value.trim());
  if (
    !origin ||
    origin.protocol !== 'https:' ||
    !/^[a-z0-9.-]+$/i.test(origin.hostname) ||
    pins.length < 2 ||
    new Set(pins).size !== pins.length ||
    pins.some(
      (pin) =>
        !/^[A-Za-z0-9+/]{43}=$/.test(pin) ||
        Buffer.from(pin, 'base64').length !== 32 ||
        Buffer.from(pin, 'base64').toString('base64') !== pin,
    )
  )
    throw new Error(
      'Provide distinct current and backup SHA-256 SPKI pins for the configured HTTPS host',
    );
  return { host: origin.hostname, pins };
}
