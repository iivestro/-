import Constants from "expo-constants";
import { resolveBackendOrigin } from "./api/backend-origin";

const extra = Constants.expoConfig?.extra;
export const backendOrigin = resolveBackendOrigin(
  __DEV__,
  process.env.EXPO_PUBLIC_HADER_STAGE_ORIGIN,
  extra?.haderQAOrigin,
  extra?.haderProductionOrigin,
);
export const productionBuild = extra?.haderProductionOrigin !== undefined;
