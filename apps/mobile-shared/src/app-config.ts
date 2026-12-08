import type { ConfigContext, ExpoConfig } from 'expo/config';
import { resolvePushProjectId } from './api/push-project';
import { withNativeSecurity } from './native-security';
import { parsePins } from './pinning-config';

export default function configure({ config }: ConfigContext): ExpoConfig {
  const { name, slug } = config;
  if (!name || !slug) throw new Error('Application name and slug are required');
  const patient = slug === 'hader-patient';
  if (!patient && slug !== 'hader-pro') throw new Error('Unknown HADER application');
  const suppliedId = patient
    ? process.env.EXPO_PUBLIC_HADER_PATIENT_EAS_PROJECT_ID
    : process.env.EXPO_PUBLIC_HADER_PRO_EAS_PROJECT_ID;
  const linkedId = config.extra?.eas?.projectId;
  const projectId = resolvePushProjectId(suppliedId, linkedId);
  if ((suppliedId || linkedId) && !projectId)
    throw new Error('Malformed or conflicting Expo project identifiers');
  const googleServicesFile = patient
    ? process.env.HADER_PATIENT_GOOGLE_SERVICES_FILE
    : process.env.HADER_PRO_GOOGLE_SERVICES_FILE;
  const app = {
    ...config,
    name,
    slug,
    ...(projectId ? { extra: { ...config.extra, eas: { ...config.extra?.eas, projectId } } } : {}),
    android: {
      ...config.android,
      allowBackup: false,
      ...(googleServicesFile ? { googleServicesFile } : {}),
    },
  };
  const qa = process.env.HADER_QA_BUILD === '1';
  const production = process.env.HADER_PRODUCTION_BUILD === '1';
  if (qa && production) throw new Error('Choose one application build channel');
  if (!qa && !production) return withNativeSecurity(app, undefined);

  const productionOrigin = process.env.HADER_PRODUCTION_ORIGIN;
  const stagingOrigin = process.env.EXPO_PUBLIC_HADER_STAGE_ORIGIN;
  const source = production ? productionOrigin : stagingOrigin;
  const origin = new URL(source ?? 'https://invalid.invalid');
  if (
    !source ||
    origin.protocol !== 'https:' ||
    (source !== origin.origin && source !== origin.origin + '/')
  )
    throw new Error('A dedicated HTTPS origin is required for the selected build channel');
  const otherOrigin = production ? stagingOrigin : productionOrigin;
  if (otherOrigin && origin.origin === new URL(otherOrigin).origin)
    throw new Error('QA and production require separate HTTPS origins');
  const pins = parsePins(
    production ? process.env.HADER_TLS_SPKI_PINS : process.env.HADER_QA_TLS_SPKI_PINS,
    origin,
  );
  if (production && !pins)
    throw new Error('Production requires current and backup TLS public-key pins');
  if (production)
    return withNativeSecurity(
      { ...app, extra: { ...app.extra, haderProductionOrigin: origin.origin } },
      pins,
    );
  if (!config.ios?.bundleIdentifier || !config.android?.package)
    throw new Error('Application identifiers are required for QA builds');

  return withNativeSecurity(
    {
      ...app,
      name: name + ' — اختبار',
      scheme: slug + '-qa',
      ios: { ...app.ios, bundleIdentifier: config.ios.bundleIdentifier + '.qa' },
      android: { ...app.android, package: config.android.package + '.qa' },
      extra: { ...app.extra, haderQAOrigin: origin.origin },
    },
    pins,
  );
}
