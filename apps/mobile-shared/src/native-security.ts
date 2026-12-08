/// <reference types="node" />
import {
  withAndroidManifest,
  withMainActivity,
  withDangerousMod,
  withInfoPlist,
  withAppDelegate,
  withGradleProperties,
  type ConfigPlugin,
} from 'expo/config-plugins';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { PinConfig } from './pinning-config';

export const withNativeSecurity: ConfigPlugin<PinConfig | undefined> = (config, pinning) => {
  config = withAndroidManifest(config, (config) => {
    const app = config.modResults.manifest.application?.[0];
    if (!app) throw new Error('Missing Android application manifest');
    app.$['android:allowBackup'] = 'false';
    app.$['android:usesCleartextTraffic'] = 'false';
    app.$['android:networkSecurityConfig'] = '@xml/hader_network_security';
    app.$['android:taskAffinity'] = '';
    const launchModes = new Map([
      ['singleTop', 'singleInstance'],
      ['singleTask', 'singleInstance'],
    ]);
    for (const activity of app.activity ?? []) {
      activity.$['android:taskAffinity'] = '';
      const launchMode = launchModes.get(activity.$['android:launchMode'] ?? '');
      if (activity.$['android:exported'] === 'true' || launchMode)
        activity.$['android:launchMode'] = launchMode ?? 'singleInstance';
    }
    const manifest = config.modResults.manifest;
    manifest['uses-permission'] ??= [];
    if (
      !manifest['uses-permission'].some(
        (item) => item.$['android:name'] === 'android.permission.HIDE_OVERLAY_WINDOWS',
      )
    ) {
      manifest['uses-permission'].push({
        $: { 'android:name': 'android.permission.HIDE_OVERLAY_WINDOWS' },
      });
    }
    return config;
  });
  config = withDangerousMod(config, [
    'android',
    async (config) => {
      const directory = join(
        config.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'res',
        'xml',
      );
      await mkdir(directory, { recursive: true });
      const domain = pinning
        ? `<domain-config cleartextTrafficPermitted="false"><domain includeSubdomains="false">${pinning.host}</domain><pin-set>${pinning.pins.map((pin) => `<pin digest="SHA-256">${pin}</pin>`).join('')}</pin-set></domain-config>`
        : '';
      await writeFile(
        join(directory, 'hader_network_security.xml'),
        `<?xml version="1.0" encoding="utf-8"?>\n<network-security-config><base-config cleartextTrafficPermitted="false"><trust-anchors><certificates src="system"/></trust-anchors></base-config>${domain}</network-security-config>\n`,
      );
      return config;
    },
  ]);
  config = withMainActivity(config, (config) => {
    const activity = config.modResults;
    const marker = '// HADER_SECURE_WINDOW';
    if (activity.contents.includes(marker)) return config;
    const language = activity.language === 'kt' ? 'kt' : 'java';
    const statement = {
      kt: 'window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)',
      java: 'getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);',
    }[language];
    const anchor = /super\.onCreate\([^\n]*?\);?/;
    if (!anchor.test(activity.contents)) throw new Error('Cannot install HADER secure window flag');
    const advisory = {
      kt: '    // HADER_DEVICE_RISK_HINT: advisory only; never substitute for server attestation.\n    if (!BuildConfig.DEBUG && (android.os.Build.TAGS?.contains("test-keys") == true ||\n        android.os.Debug.isDebuggerConnected() ||\n        listOf("/system/bin/su", "/system/xbin/su", "/sbin/su").any { java.io.File(it).exists() })) {\n      android.app.AlertDialog.Builder(this)\n        .setTitle("تنبيه أمان الجهاز")\n        .setMessage("رُصدت مؤشرات محتملة على تعديل نظام الجهاز. استخدم جهازاً موثوقاً ومحدّثاً لحماية بياناتك الطبية.")\n        .setPositiveButton("متابعة", null)\n        .show()\n    }',
      java: '    // HADER_DEVICE_RISK_HINT: advisory only; never substitute for server attestation.\n    if (!BuildConfig.DEBUG && ((android.os.Build.TAGS != null && android.os.Build.TAGS.contains("test-keys"))\n        || android.os.Debug.isDebuggerConnected() || new java.io.File("/system/bin/su").exists()\n        || new java.io.File("/system/xbin/su").exists() || new java.io.File("/sbin/su").exists())) {\n      new android.app.AlertDialog.Builder(this)\n        .setTitle("تنبيه أمان الجهاز")\n        .setMessage("رُصدت مؤشرات محتملة على تعديل نظام الجهاز. استخدم جهازاً موثوقاً ومحدّثاً لحماية بياناتك الطبية.")\n        .setPositiveButton("متابعة", null).show();\n    }',
    }[language];
    const overlay = {
      kt: 'window.decorView.filterTouchesWhenObscured = true\n    if (android.os.Build.VERSION.SDK_INT >= 31) window.setHideOverlayWindows(true)',
      java: 'getWindow().getDecorView().setFilterTouchesWhenObscured(true);\n    if (android.os.Build.VERSION.SDK_INT >= 31) getWindow().setHideOverlayWindows(true);',
    }[language];
    activity.contents = activity.contents.replace(
      anchor,
      (match) =>
        match + '\n    ' + marker + '\n    ' + statement + '\n    ' + overlay + '\n' + advisory,
    );
    return config;
  });
  config = withGradleProperties(config, (config) => {
    const property = 'android.enableMinifyInReleaseBuilds';
    config.modResults = config.modResults.filter(
      (item) => item.type !== 'property' || item.key !== property,
    );
    config.modResults.push({ type: 'property', key: property, value: 'true' });
    return config;
  });
  config = withAppDelegate(config, (config) => {
    const delegate = config.modResults;
    if (delegate.language !== 'swift')
      throw new Error('HADER requires the Swift AppDelegate template');
    if (delegate.contents.includes('// HADER_NATIVE_PRIVACY_SHIELD')) return config;
    const anchor =
      'return super.application(application, didFinishLaunchingWithOptions: launchOptions)';
    if (!delegate.contents.includes(anchor))
      throw new Error('Cannot install HADER iOS privacy shield');
    delegate.contents =
      'import UIKit\n' +
      delegate.contents.replace(anchor, 'HaderPrivacyShield.shared.install()\n    ' + anchor) +
      '\n// HADER_NATIVE_PRIVACY_SHIELD\n@MainActor\nprivate final class HaderPrivacyShield: NSObject {\n  static let shared = HaderPrivacyShield()\n  private let coverTag = 814023\n  private var installed = false\n  private var warned = false\n\n  func install() {\n    guard !installed else { return }\n    installed = true\n    let center = NotificationCenter.default\n    for name in [UIScene.willDeactivateNotification, UIScene.didEnterBackgroundNotification] {\n      center.addObserver(self, selector: #selector(hideScene(_:)), name: name, object: nil)\n    }\n    for name in [UIScene.didActivateNotification, UIWindow.didBecomeVisibleNotification,\n                 UIScreen.capturedDidChangeNotification, UIApplication.didBecomeActiveNotification] {\n      center.addObserver(self, selector: #selector(refresh(_:)), name: name, object: nil)\n    }\n    center.addObserver(self, selector: #selector(hideAll(_:)),\n                       name: UIApplication.willResignActiveNotification, object: nil)\n  }\n\n  private func cover(_ window: UIWindow, hidden: Bool) {\n    if !hidden {\n      window.viewWithTag(coverTag)?.removeFromSuperview()\n      return\n    }\n    if let existing = window.viewWithTag(coverTag) {\n      window.bringSubviewToFront(existing)\n      return\n    }\n    let shield = UIView(frame: window.bounds)\n    shield.tag = coverTag\n    shield.backgroundColor = .systemBackground\n    shield.autoresizingMask = [.flexibleWidth, .flexibleHeight]\n    shield.accessibilityViewIsModal = true\n    let title = UILabel()\n    title.text = "حماية الخصوصية"\n    title.textColor = .label\n    title.font = .preferredFont(forTextStyle: .title2)\n    title.textAlignment = .center\n    title.translatesAutoresizingMaskIntoConstraints = false\n    shield.addSubview(title)\n    NSLayoutConstraint.activate([\n      title.centerXAnchor.constraint(equalTo: shield.centerXAnchor),\n      title.centerYAnchor.constraint(equalTo: shield.centerYAnchor)\n    ])\n    window.addSubview(shield)\n  }\n\n  @objc private func hideScene(_ notification: Notification) {\n    guard let scene = notification.object as? UIWindowScene else { return }\n    for window in scene.windows where window.windowLevel == .normal {\n      cover(window, hidden: true)\n    }\n  }\n\n  @objc private func hideAll(_ notification: Notification) {\n    for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {\n      for window in scene.windows where window.windowLevel == .normal {\n        cover(window, hidden: true)\n      }\n    }\n  }\n\n  private func warnIfNeeded(_ window: UIWindow) {\n#if !DEBUG && !targetEnvironment(simulator)\n    guard !warned, let root = window.rootViewController, root.viewIfLoaded?.window != nil,\n          root.presentedViewController == nil else { return }\n    let suspiciousPaths = ["/Applications/Cydia.app", "/Library/MobileSubstrate/MobileSubstrate.dylib",\n                           "/usr/sbin/sshd", "/var/jb"]\n    guard suspiciousPaths.contains(where: { FileManager.default.fileExists(atPath: $0) }) else { return }\n    warned = true\n    let alert = UIAlertController(title: "تنبيه أمان الجهاز",\n      message: "رُصدت مؤشرات محتملة على تعديل نظام الجهاز. استخدم جهازاً موثوقاً ومحدّثاً لحماية بياناتك الطبية.",\n      preferredStyle: .alert)\n    alert.addAction(UIAlertAction(title: "متابعة", style: .default))\n    root.present(alert, animated: true)\n#endif\n  }\n\n  @objc private func refresh(_ notification: Notification) {\n    for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {\n      let hidden = scene.activationState != .foregroundActive || scene.screen.isCaptured\n      for window in scene.windows where window.windowLevel == .normal {\n        cover(window, hidden: hidden)\n        if !hidden { warnIfNeeded(window) }\n      }\n    }\n  }\n}\n';
    return config;
  });
  return withInfoPlist(config, (config) => {
    config.modResults.NSAppTransportSecurity = {
      NSAllowsArbitraryLoads: false,
      ...(pinning
        ? {
            NSPinnedDomains: {
              [pinning.host]: {
                NSIncludesSubdomains: false,
                NSPinnedLeafIdentities: pinning.pins.map((pin) => ({ 'SPKI-SHA256-BASE64': pin })),
              },
            },
          }
        : {}),
    };
    config.modResults.NSFaceIDUsageDescription =
      'يستخدم حاضر بصمة الوجه لتأمين الوصول إلى بياناتك على هذا الجهاز.';
    return config;
  });
};
