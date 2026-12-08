import Constants from 'expo-constants';
import { resolveBackendOrigin } from './api/backend-origin';
import { resolvePushProjectId } from './api/push-project';

const extra = Constants.expoConfig?.extra;
export const backendOrigin = resolveBackendOrigin(
  __DEV__,
  process.env.EXPO_PUBLIC_HADER_STAGE_ORIGIN,
  extra?.haderQAOrigin,
  extra?.haderProductionOrigin,
);
export const productionBuild = extra?.haderProductionOrigin !== undefined;

// Expo's linked native project and signed manifest must agree if both are provided.
export const pushProjectId = resolvePushProjectId(
  extra?.eas?.projectId,
  Constants.easConfig?.projectId,
);
