import type { ConfigContext, ExpoConfig } from "expo/config";

export default function configure({ config }: ConfigContext): ExpoConfig {
  const {name, slug} = config;
  if (!name || !slug) throw new Error("Application name and slug are required");
  const app = {...config, name, slug};
  if (process.env.HADER_QA_BUILD !== "1") return app;

  const source = process.env.EXPO_PUBLIC_HADER_STAGE_ORIGIN;
  const origin = new URL(source ?? "https://invalid.invalid");
  if (!source || origin.protocol !== "https:" || (source !== origin.origin && source !== origin.origin + "/"))
    throw new Error("A dedicated HTTPS staging origin is required for QA builds");
  if (!config.ios?.bundleIdentifier || !config.android?.package)
    throw new Error("Application identifiers are required for QA builds");

  return {
    ...app,
    name: name + " — اختبار",
    scheme: slug + "-qa",
    ios: { ...config.ios, bundleIdentifier: config.ios.bundleIdentifier + ".qa" },
    android: { ...config.android, package: config.android.package + ".qa" },
    extra: { ...config.extra, haderQAOrigin: origin.origin },
  };
}
