import Constants from "expo-constants";
import { resolveBackendOrigin } from "./api/backend-origin";
import { resolvePushProjectId } from "./api/push-project";

const extra = Constants.expoConfig?.extra;
// Only standalone release builds can reach the configured production backend.
export const backendOrigin = __DEV__ || Constants.appOwnership === "expo"
  ? undefined
  : resolveBackendOrigin(extra?.haderProductionOrigin, extra?.haderQAOrigin);

// Expo's linked native project and signed manifest must agree if both are provided.
export const pushProjectId = resolvePushProjectId(extra?.eas?.projectId, Constants.easConfig?.projectId);
