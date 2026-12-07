import {withAndroidManifest,withMainActivity,withDangerousMod,withInfoPlist,type ConfigPlugin} from 'expo/config-plugins';
import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

import type {PinConfig} from './pinning-config';

export const withNativeSecurity:ConfigPlugin<PinConfig|undefined>=(config,pinning)=>{
 config=withAndroidManifest(config,config=>{
  const app=config.modResults.manifest.application?.[0];
  if(!app)throw new Error('Missing Android application manifest');
  app.$['android:allowBackup']='false';
  app.$['android:usesCleartextTraffic']='false';
  app.$['android:networkSecurityConfig']='@xml/hader_network_security';
  return config;
 });
 config=withDangerousMod(config,['android',async config=>{
  const directory=join(config.modRequest.platformProjectRoot,'app','src','main','res','xml');
  await mkdir(directory,{recursive:true});
  const domain=pinning?`<domain-config cleartextTrafficPermitted="false"><domain includeSubdomains="false">${pinning.host}</domain><pin-set>${pinning.pins.map(pin=>`<pin digest="SHA-256">${pin}</pin>`).join('')}</pin-set></domain-config>`:'';
  await writeFile(join(directory,'hader_network_security.xml'),`<?xml version="1.0" encoding="utf-8"?>\n<network-security-config><base-config cleartextTrafficPermitted="false"><trust-anchors><certificates src="system"/></trust-anchors></base-config>${domain}</network-security-config>\n`);
  return config;
 }]);
 config=withMainActivity(config,config=>{
  const activity=config.modResults;
  const marker='// HADER_SECURE_WINDOW';
  if(activity.contents.includes(marker))return config;
  const statement=activity.language==='kt'?'window.addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE)':'getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);';
  const anchor=/super\.onCreate\([^\n]*?\);?/;
  if(!anchor.test(activity.contents))throw new Error('Cannot install HADER secure window flag');
  activity.contents=activity.contents.replace(anchor,match=>match+'\n    '+marker+'\n    '+statement);
  return config;
 });
 return withInfoPlist(config,config=>{
  config.modResults.NSAppTransportSecurity={
   NSAllowsArbitraryLoads:false,
   ...(pinning?{NSPinnedDomains:{[pinning.host]:{NSIncludesSubdomains:false,NSPinnedLeafIdentities:pinning.pins.map(pin=>({'SPKI-SHA256-BASE64':pin}))}}}:{})
  };
  config.modResults.NSFaceIDUsageDescription='يستخدم حاضر بصمة الوجه لتأمين الوصول إلى بياناتك على هذا الجهاز.';
  return config;
 });
};
