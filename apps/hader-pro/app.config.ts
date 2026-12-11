// Copyright © 2026 Ali mohanad Hussein Alwan.
// See COPYRIGHT and LICENSE for the scope of this notice.

import "tsx/cjs";
import type { ConfigContext, ExpoConfig } from "expo/config";
import manifest from "./app.json";
import configure from "../mobile-shared/src/app-config";

const appConfig = (context: ConfigContext): ExpoConfig => {
  if (context.staticConfigPath === null && !context.config.name && !context.config.slug) {
    return configure({ ...context, config: { ...context.config, ...manifest.expo } as ExpoConfig });
  }
  return configure(context);
};

export default appConfig;
