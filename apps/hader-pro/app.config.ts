import type { ConfigContext, ExpoConfig } from "expo/config";

export default function configure({ config }: ConfigContext): ExpoConfig {
  const {name, slug} = config;
  if (!name || !slug) throw new Error("Application name and slug are required");
  const app = {...config, name, slug};
  const qa = process.env.HADER_QA_BUILD === "1";
  const production = process.env.HADER_PRODUCTION_BUILD === "1";
  if (qa && production) throw new Error("Choose one application build channel");
  if (!qa && !production) return app;

  const productionOrigin = process.env.HADER_PRODUCTION_ORIGIN;
  const stagingOrigin = process.env.EXPO_PUBLIC_HADER_STAGE_ORIGIN;
  const source = production ? productionOrigin : stagingOrigin;
  const origin = new URL(source ?? "https://invalid.invalid");
  if (!source || origin.protocol !== "https:" || (source !== origin.origin && source !== origin.origin + "/"))
    throw new Error("A dedicated HTTPS origin is required for the selected build channel");
  const otherOrigin = production ? stagingOrigin : productionOrigin;
  if (otherOrigin && origin.origin === new URL(otherOrigin).origin)
    throw new Error("QA and production require separate HTTPS origins");
  if (production)
    return {...app, extra: {...config.extra, haderProductionOrigin: origin.origin}};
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
