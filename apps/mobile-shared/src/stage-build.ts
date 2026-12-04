import Constants from "expo-constants";
import { resolveStageOrigin } from "./api/stage-origin";

export const qaOrigin: unknown = Constants.expoConfig?.extra?.haderQAOrigin;
export const stageOrigin = resolveStageOrigin(
  __DEV__,
  process.env.EXPO_PUBLIC_HADER_STAGE_ORIGIN,
  qaOrigin,
);
