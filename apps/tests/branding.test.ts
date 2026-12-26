import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(__dirname, "../../..");
const read = (path: string) => readFileSync(resolve(root, path));
const pngSize = (path: string, size: number) => {
  const b = read(path);
  assert.equal(b.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
  assert.equal(b.toString("ascii", 12, 16), "IHDR");
  assert.equal(b.readUInt32BE(16), size);
  assert.equal(b.readUInt32BE(20), size);
  return b;
};

test("shared Hader emblem and mobile launcher icons use the same brand assets", () => {
  const logo = read("visual/hader-logo.webp");
  assert.equal(logo.toString("ascii", 0, 4), "RIFF");
  assert.equal(logo.toString("ascii", 8, 12), "WEBP");
  assert.deepEqual(read("services/booking-api/native/portal_assets/hader-logo.webp"), logo);
  const apps = ["hader-patient", "hader-pro"];
  for (const app of apps) {
    assert.deepEqual(read(`apps/${app}/assets/hader-logo.webp`), logo);
    const cfg = JSON.parse(read(`apps/${app}/app.json`).toString("utf8"));
    assert.equal(cfg.expo.icon, "./assets/app-icon.png");
    pngSize(`apps/${app}/assets/app-icon.png`, 1024);
  }
  assert.deepEqual(read("apps/hader-patient/assets/app-icon.png"), read("apps/hader-pro/assets/app-icon.png"));
  for (const size of [180, 192, 512]) pngSize(`app-icons/balsam-${size}.png`, size);
});


test("both launch animations render the approved emblem instead of a separate traced logo", () => {
  const welcome = read("apps/mobile-shared/src/welcome.tsx").toString("utf8");
  assert.match(welcome, /<Image source=\{brandSource\} resizeMode="contain"/);
  assert.match(welcome, /<WelcomeScreen[^>]*brandSource=\{brandSource\}/);
  assert.doesNotMatch(welcome, /function Emblem\(|<Emblem\b|id="emblem"/);
  for (const app of ["hader-patient", "hader-pro"]) {
    const layout = read(`apps/${app}/app/_layout.tsx`).toString("utf8");
    const home = read(app === "hader-patient" ? "apps/hader-patient/src/auth-preview.tsx" : `apps/${app}/app/index.tsx`).toString("utf8");
    assert.match(layout, /brandSource=\{require\('\.\.\/assets\/hader-logo\.webp'\)\}/);
    assert.match(home, /import brandSource from '\.\.\/assets\/hader-logo\.webp';/);
    assert.match(home, /source=\{brandSource\}/);
  }
});


test("patient entry opens the approved phone login with the existing emblem and signup switch",()=>{
 const home=read("apps/hader-patient/app/index.tsx").toString("utf8");
 const auth=read("apps/hader-patient/src/auth-preview.tsx").toString("utf8");
 assert.match(home, /<PatientAuthPreview initialMode="login"\/>/);
 assert.match(auth, /source=\{brandSource\} resizeMode="contain"/);
 assert.match(auth, /label="رقم الهاتف"/);
 assert.match(auth, /label="كلمة المرور"/);
 assert.match(auth, /إنشاء حساب جديد/);
});

import {parsePins} from '../mobile-shared/src/pinning-config';
test('native TLS pinning accepts only two or more distinct canonical SHA-256 pins',()=>{
 const origin=new URL('https://hader.example.invalid');
 const first=Buffer.alloc(32,1).toString('base64'),backup=Buffer.alloc(32,2).toString('base64');
 assert.deepEqual(parsePins(first+','+backup,origin),{host:'hader.example.invalid',pins:[first,backup]});
 assert.equal(parsePins(undefined,origin),undefined);
 for(const invalid of [first,first+','+first,first+',invalid',first+','+Buffer.alloc(31).toString('base64')]){
  assert.throws(()=>parsePins(invalid,origin));
 }
 assert.throws(()=>parsePins(first+','+backup,undefined));
 assert.throws(()=>parsePins(first+','+backup,new URL('http://hader.example.invalid')));
});
test('both app roots and authenticated settings include the optional device lock',()=>{
 for(const app of ['hader-patient','hader-pro']){
  assert.match(read(`apps/${app}/app/_layout.tsx`).toString(),/<DeviceLockGate>/);
  assert.match(read(`apps/${app}/src/dashboard.tsx`).toString(),/<DeviceLockSetting\/>/);
 }
 const lock=read('apps/mobile-shared/src/device-lock.tsx').toString();
 assert.match(lock,/requireAuthentication:true/);
 assert.match(lock,/WHEN_UNLOCKED_THIS_DEVICE_ONLY/);
 assert.match(lock,/await stageSession\(backendOrigin,\[\]\)\.signOut\(\)/);
});
