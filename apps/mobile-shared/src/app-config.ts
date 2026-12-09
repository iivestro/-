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
  const app = {...config, name, slug,
    ...(projectId ? {extra: {...config.extra, eas: {...config.extra?.eas, projectId}}} : {}),
    android: {...config.android, allowBackup:false, ...(googleServicesFile ? {googleServicesFile} : {})},
  };
  if (process.env.HADER_QA_BUILD === "1")
    throw new Error("QA build channel has been retired");
  if (app.extra?.haderQAOrigin !== undefined || app.extra?.haderProductionOrigin !== undefined)
    throw new Error("Backend origins must come from the production build environment");
  if (process.env.HADER_PRODUCTION_BUILD !== "1") return withNativeSecurity(app,undefined);
  const source = process.env.HADER_PRODUCTION_ORIGIN;
  const origin = new URL(source ?? "https://invalid.invalid");
  if (!source || origin.protocol !== "https:" || (source !== origin.origin && source !== origin.origin + "/"))
    throw new Error("A dedicated HTTPS origin is required for production");
  const retiredOrigin = process.env.EXPO_PUBLIC_HADER_STAGE_ORIGIN;
  if (retiredOrigin && origin.origin === new URL(retiredOrigin).origin)
    throw new Error("Production must not use the retired staging origin");
  const pins = parsePins(process.env.HADER_TLS_SPKI_PINS, origin);
  if (!pins) throw new Error("Production requires current and backup TLS public-key pins");
  return withNativeSecurity({...app, extra: {...app.extra, haderProductionOrigin: origin.origin}},pins);
}
