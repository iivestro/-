import Constants from "expo-constants";
import { resolveBackendOrigin } from "./api/backend-origin";
import { resolvePushProjectId } from "./api/push-project";

const extra = Constants.expoConfig?.extra;
// Expo Go cannot provide the native release security configuration.
export const backendOrigin = Constants.executionEnvironment === "storeClient" ||
  extra?.haderQAOrigin !== undefined
  ? undefined
  : resolveBackendOrigin(extra?.haderProductionOrigin);

// Expo's linked native project and signed manifest must agree if both are provided.
export const pushProjectId = resolvePushProjectId(extra?.eas?.projectId, Constants.easConfig?.projectId);
