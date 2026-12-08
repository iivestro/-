import { afterEach, beforeEach, expect, jest, test } from '@jest/globals';
import { mkdir, writeFile, readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import configure from '../../apps/mobile-shared/src/app-config';
import { withNativeSecurity } from '../../apps/mobile-shared/src/native-security';

type Mod = (config: any) => any;
type Fixture = { mods?: Record<string, Mod>; [key: string]: unknown };
jest.mock(
  'expo/config-plugins',
  () => {
    const add = (name: string) => (config: Fixture, callback: Mod) => ({
      ...config,
      mods: { ...config.mods, [name]: callback },
    });
    return {
      withAndroidManifest: add('manifest'),
      withMainActivity: add('activity'),
      withGradleProperties: add('gradle'),
      withAppDelegate: add('delegate'),
      withInfoPlist: add('plist'),
      withDangerousMod: (config: Fixture, [_platform, callback]: [string, Mod]) =>
        add('dangerous')(config, callback),
    };
  },
  { virtual: true },
);

const pinA = Buffer.alloc(32, 1).toString('base64');
const pinB = Buffer.alloc(32, 2).toString('base64');
const pins = { host: 'stage.invalid', pins: [pinA, pinB] };
const envKeys = [
  'HADER_QA_BUILD',
  'HADER_PRODUCTION_BUILD',
  'HADER_PRODUCTION_ORIGIN',
  'EXPO_PUBLIC_HADER_STAGE_ORIGIN',
  'HADER_TLS_SPKI_PINS',
  'HADER_QA_TLS_SPKI_PINS',
  'EXPO_PUBLIC_HADER_PATIENT_EAS_PROJECT_ID',
  'EXPO_PUBLIC_HADER_PRO_EAS_PROJECT_ID',
  'HADER_PATIENT_GOOGLE_SERVICES_FILE',
  'HADER_PRO_GOOGLE_SERVICES_FILE',
];
const previous = new Map(envKeys.map((key) => [key, process.env[key]]));
const projectId = 'abcdef12-3456-4abc-8def-123456789abc';
const config = {
  name: 'حاضر',
  slug: 'hader-patient',
  ios: { bundleIdentifier: 'com.hader.patient' },
  android: { package: 'com.hader.patient' },
};
function build(overrides: Record<string, unknown> = {}) {
  return configure({ config: { ...config, ...overrides } } as Parameters<typeof configure>[0]);
}
function mods(pinning?: typeof pins) {
  return (withNativeSecurity({ name: 'Fixture', slug: 'fixture' }, pinning) as unknown as Fixture)
    .mods!;
}
beforeEach(() => {
  for (const key of envKeys) Reflect.deleteProperty(process.env, key);
});
afterEach(() => {
  for (const [key, value] of previous) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

test('preview configuration keeps backups disabled and validates project identity', () => {
  process.env.EXPO_PUBLIC_HADER_PATIENT_EAS_PROJECT_ID = projectId;
  process.env.HADER_PATIENT_GOOGLE_SERVICES_FILE = 'fixture.json';
  const app = build();
  expect(app.android?.allowBackup).toBe(false);
  expect(app.android?.googleServicesFile).toBe('fixture.json');
  expect(app.extra?.eas.projectId).toBe(projectId);
  expect(() => build({ extra: { eas: { projectId: 'invalid' } } })).toThrow('Malformed');
  expect(() => build({ slug: 'unknown' })).toThrow('Unknown');
  expect(() => build({ name: '' })).toThrow('required');
});

test('QA and production build configuration never mix endpoints or omit release pins', () => {
  process.env.HADER_QA_BUILD = '1';
  process.env.HADER_PRODUCTION_BUILD = '1';
  expect(() => build()).toThrow('Choose one');
  delete process.env.HADER_PRODUCTION_BUILD;
  expect(() => build()).toThrow('dedicated HTTPS');
  process.env.EXPO_PUBLIC_HADER_STAGE_ORIGIN = 'http://stage.invalid';
  expect(() => build()).toThrow('dedicated HTTPS');
  process.env.EXPO_PUBLIC_HADER_STAGE_ORIGIN = 'https://stage.invalid';
  process.env.HADER_PRODUCTION_ORIGIN = 'https://stage.invalid';
  expect(() => build()).toThrow('separate HTTPS');
  process.env.HADER_PRODUCTION_ORIGIN = 'https://production.invalid';
  expect(() => build({ ios: {} })).toThrow('identifiers');
  const qa = build();
  expect(qa.ios?.bundleIdentifier).toBe('com.hader.patient.qa');
  expect(qa.android?.package).toBe('com.hader.patient.qa');
  expect(qa.extra?.haderQAOrigin).toBe('https://stage.invalid');
  delete process.env.HADER_QA_BUILD;
  process.env.HADER_PRODUCTION_BUILD = '1';
  expect(() => build()).toThrow('backup TLS');
  process.env.HADER_TLS_SPKI_PINS = pinA + ',' + pinB;
  const production = build({ slug: 'hader-pro' });
  expect(production.extra?.haderProductionOrigin).toBe('https://production.invalid');
  expect(production.ios?.bundleIdentifier).toBe('com.hader.patient');
});

test('Android manifest hardening is idempotent and refuses missing app', () => {
  const callback = mods().manifest!;
  const result = {
    modResults: {
      manifest: {
        application: [
          {
            $: {},
            activity: [
              { $: { 'android:exported': 'true', 'android:launchMode': 'singleTop' } },
              { $: { 'android:exported': 'false' } },
            ],
          },
        ],
      },
    },
  };
  callback(result);
  callback(result);
  const manifest = result.modResults.manifest;
  const app = manifest.application[0]!;
  expect(app.$).toMatchObject({
    'android:allowBackup': 'false',
    'android:usesCleartextTraffic': 'false',
    'android:networkSecurityConfig': '@xml/hader_network_security',
    'android:taskAffinity': '',
  });
  expect(app.activity[0]?.$['android:launchMode']).toBe('singleInstance');
  expect(app.activity[1]?.$['android:taskAffinity']).toBe('');
  expect((manifest as any)['uses-permission']).toHaveLength(1);
  expect(() => callback({ modResults: { manifest: {} } })).toThrow('Missing Android');
});

test('native Android window hooks protect screenshots and reject incompatible templates', () => {
  const callback = mods().activity!;
  for (const language of ['kt', 'java']) {
    const input = { modResults: { language, contents: 'super.onCreate(savedInstanceState);' } };
    callback(input);
    const hardened = input.modResults.contents;
    expect(hardened).toContain('FLAG_SECURE');
    expect(hardened).toContain('setHideOverlayWindows');
    expect(hardened).toContain('HADER_DEVICE_RISK_HINT');
    callback(input);
    expect(input.modResults.contents).toBe(hardened);
  }
  expect(() => callback({ modResults: { language: 'kt', contents: 'incompatible' } })).toThrow(
    'Cannot install',
  );
});

test('release minification and iOS privacy hooks are deterministic', () => {
  const { gradle, delegate, plist } = mods(pins);
  const property = 'android.enableMinifyInReleaseBuilds';
  const input = {
    modResults: [
      { type: 'property', key: property, value: 'false' },
      { type: 'comment', value: 'fixture' },
    ],
  };
  gradle!(input);
  expect(input.modResults.filter((x) => x.key === property)).toEqual([
    { type: 'property', key: property, value: 'true' },
  ]);
  const swift = {
    modResults: {
      language: 'swift',
      contents:
        'return super.application(application, didFinishLaunchingWithOptions: launchOptions)',
    },
  };
  delegate!(swift);
  expect(swift.modResults.contents).toContain('HaderPrivacyShield.shared.install()');
  expect(swift.modResults.contents).toContain('UIScreen.capturedDidChangeNotification');
  const original = swift.modResults.contents;
  delegate!(swift);
  expect(swift.modResults.contents).toBe(original);
  expect(() => delegate!({ modResults: { language: 'objc', contents: '' } })).toThrow('Swift');
  expect(() => delegate!({ modResults: { language: 'swift', contents: '' } })).toThrow(
    'Cannot install',
  );
  const result = { modResults: {} };
  plist!(result);
  expect(result.modResults).toMatchObject({
    NSAppTransportSecurity: {
      NSAllowsArbitraryLoads: false,
      NSPinnedDomains: {
        'stage.invalid': {
          NSIncludesSubdomains: false,
          NSPinnedLeafIdentities: [{ 'SPKI-SHA256-BASE64': pinA }, { 'SPKI-SHA256-BASE64': pinB }],
        },
      },
    },
  });
  const preview = { modResults: {} };
  mods().plist!(preview);
  expect(preview.modResults).toMatchObject({
    NSAppTransportSecurity: { NSAllowsArbitraryLoads: false },
  });
});

test('generated Android network policy uses system roots and configured host pins', async () => {
  const root = await mkdtemp(join(tmpdir(), 'hader-native-fixture-'));
  try {
    for (const config of [undefined, pins]) {
      await mods(config).dangerous!({ modRequest: { platformProjectRoot: root } });
      const xml = await readFile(
        join(root, 'app/src/main/res/xml/hader_network_security.xml'),
        'utf8',
      );
      expect(xml).toContain('cleartextTrafficPermitted="false"');
      expect(xml).toContain('certificates src="system"');
      if (config) {
        expect(xml).toContain('<domain includeSubdomains="false">stage.invalid</domain>');
        expect(xml).toContain(pinA);
        expect(xml).toContain(pinB);
      } else expect(xml).not.toContain('<pin-set>');
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
