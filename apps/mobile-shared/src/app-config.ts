import type { ConfigContext, ExpoConfig } from "expo/config";
import { resolvePushProjectId } from "./api/push-project";
import {withNativeSecurity} from "./native-security";
import {parsePins} from "./pinning-config";

export default function configure({ config }: ConfigContext): ExpoConfig {
  const {name, slug} = config;
  if (!name || !slug) throw new Error("Application name and slug are required");
  const patient = slug === "hader-patient";
  if (!patient && slug !== "hader-pro") throw new Error("Unknown HADER application");
  const suppliedId = patient ? process.env.EXPO_PUBLIC_HADER_PATIENT_EAS_PROJECT_ID : process.env.EXPO_PUBLIC_HADER_PRO_EAS_PROJECT_ID;
  const linkedId = config.extra?.eas?.projectId;
  const projectId = resolvePushProjectId(suppliedId, linkedId);
  if ((suppliedId || linkedId) && !projectId)
    throw new Error("Malformed or conflicting Expo project identifiers");
  const googleServicesFile = patient ? process.env.HADER_PATIENT_GOOGLE_SERVICES_FILE : process.env.HADER_PRO_GOOGLE_SERVICES_FILE;
  const collected = [
    "Name", "PhoneNumber", "UserID", "DeviceID", "CustomerSupport", "OtherUserContent",
    "PhotosorVideos", "Health", "OtherDataTypes",
    ...(patient ? ["PreciseLocation"] : ["EmailAddress"]),
  ];
  const privacyManifests = {
    NSPrivacyTracking: false,
    NSPrivacyTrackingDomains: [],
    NSPrivacyCollectedDataTypes: collected.map(kind => ({
      NSPrivacyCollectedDataType: "NSPrivacyCollectedDataType" + kind,
      NSPrivacyCollectedDataTypeLinked: true,
      NSPrivacyCollectedDataTypeTracking: false,
      NSPrivacyCollectedDataTypePurposes: ["NSPrivacyCollectedDataTypePurposeAppFunctionality"],
    })),
  };
  const app = {...config, name, slug,
    ...(projectId ? {extra: {...config.extra, eas: {...config.extra?.eas, projectId}}} : {}),
    ios: {...config.ios, privacyManifests},
    android: {...config.android, allowBackup:false, ...(googleServicesFile ? {googleServicesFile} : {})},
  };
  if (process.env.HADER_QA_BUILD === "1")
    throw new Error("QA builds have been retired");
  if (config.extra?.haderQAOrigin !== undefined)
    throw new Error("Legacy QA manifest is not supported");
  const production = process.env.HADER_PRODUCTION_BUILD === "1";
  if (!production) return withNativeSecurity(app,undefined);

  const source = process.env.HADER_PRODUCTION_ORIGIN;
  const origin = new URL(source ?? "https://invalid.invalid");
  if (!source || origin.protocol !== "https:" || (source !== origin.origin && source !== origin.origin + "/"))
    throw new Error("A dedicated HTTPS production origin is required");
  const pins = parsePins(process.env.HADER_TLS_SPKI_PINS, origin);
  if (!pins) throw new Error("Production requires current and backup TLS public-key pins");
  return withNativeSecurity({...app, extra: {...app.extra, haderProductionOrigin: origin.origin}},pins);
}
