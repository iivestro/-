# تطبيقات حاضر — مسار النشر

التطبيقان مستقلان عبر React Native وExpo وStrict TypeScript، ويتصلان بخادم Django واحد. لا توجد بوابة دخول وهمية أو نسخة توزيع QA أو معاينة Expo Go قابلة للاتصال بالخادم.

نفّذ من مجلد apps:
```sh
npm ci --ignore-scripts
npm run security:patch
```

لكل تطبيق ملف eas.json يحتوي على profile واحد: production (Android AAB وiOS store build). اضبط HADER_PRODUCTION_ORIGIN على عنوان HTTPS الفعلي لخادم Django، وHADER_TLS_SPKI_PINS على بصمتي المفتاح الحالي والاحتياطي أو أكثر، وأعد بناء التطبيقين بعد تغييرهما. يجب توفير EAS project ID الصحيح لكل تطبيق، وملف Firebase المطابق لتطبيق Android، وإعداد APNs وFCM عبر الحسابات المخولة. لا تُحفظ أسرار التوقيع في Git.

```sh
cd apps/hader-patient
eas build --platform android --profile production
eas build --platform ios --profile production
# كرر من apps/hader-pro باستخدام مشروعه المستقل.
```

لا يبدأ البناء المدفوع أو الرفع إلى المتاجر تلقائياً. استخدم النسخ الموقعة نفسها في قنوات المراجعة المغلقة قبل الإطلاق العام، وفق docs/mobile-device-acceptance.md. لا تصل التطبيقات إلى خادم غير مهيأ ولا تتصل ببيئة QA أو Expo Go. تبقى فحوص CI والبيانات الاصطناعية خارج حزمة التسليم، ولا تعد نتيجة CI إثباتاً لجاهزية خادم حقيقي.

## Required security backports

After a script-disabled install, run `npm run security:patch` before Expo or tests. Normal npm installs run this as a postinstall hook. The script checks the official lock integrity, exact source replacements, installed package identities and behavioral regressions. It rejects unknown versions or unexpected source. The picomatch globstar fix is upstream commit `838c9d791cbd0e7c92e858f71ae38f6597416c09`; the xml2js CDATA fix is proposed upstream PR 724 (not merged). Do not change package names or versions to make a scanner report zero; remove the backports only after reviewed official releases and complete regression tests. Node 22 is required. Signed EAS device builds still need independent verification.
