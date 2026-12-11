# توقيع إصدارات حاضر بمفاتيح المالك

اسم المالك والمطور **علي مهند حسين علوان** و**Ali mohanad Hussein Alwan**. المسار التالي يعمل بمفتاح GPG وشهادات إصدار يديرها المالك، ويُنفّذ على أجهزته. استخدم التوقيع للالتزامات الجديدة والوسوم التي لم تُنشر.

## إعداد Git وGPG محلياً

إذا كنت تحتاج مفتاحاً جديداً، شغّل `gpg --full-generate-key` على جهازك واختر عبارة مرور. اضبط هوية Git الخاصة بهذا المستودع فقط. اختر بصمة المفتاح الكامل المطابقة لهويتك ومن بريد موثّق في GitHub. ارفع **المفتاح العام فقط** في إعدادات حساب GitHub.

```bash
gpg --list-secret-keys --keyid-format=long --with-fingerprint
git config --local user.name "Ali mohanad Hussein Alwan"
git config --local user.email "$HADER_VERIFIED_GITHUB_EMAIL"
git config --local gpg.format openpgp
git config --local user.signingkey "$HADER_OWNER_GPG_FINGERPRINT"
git config --local commit.gpgsign true
git config --local tag.gpgSign true
gpg --armor --export "$HADER_OWNER_GPG_FINGERPRINT"
```

اضبط أولاً المتغيرين `HADER_VERIFIED_GITHUB_EMAIL` و`HADER_OWNER_GPG_FINGERPRINT` على قيمك المحلية. عند إنشاء التزام جديد بعد مراجعة الملفات المرحّلة، استخدم `git commit -S -m "Describe the change"`، ثم `git verify-commit HEAD`. التوقيع الذي تضعه GitHub بمفتاحها يختلف عن إثبات توقيع المالك. إذا أردت بقاء توقيع الالتزام بعد الدمج، حافظ على الالتزام الموقّع نفسه ضمن سجل الفرع المستهدف. دمج squash أو rebase ينشئ التزاماً جديداً. [إعداد Git للتوقيع](https://docs.github.com/en/authentication/managing-commit-signature-verification/telling-git-about-your-signing-key)

## وسم الإصدار وبصمة الأرشيف

من نسخة محلية عند الالتزام الذي اجتاز الفحوص، اضبط `HADER_RELEASE_TAG` على اسم وسم جديد، ثم أنشئ الوسم الموقّع وتحقق منه. صدر الأرشيف من الالتزام نفسه. تحفظ الأداة ملف `.sha256` بجانب الأرشيف. راجع البصمة قبل توقيعها.

```bash
git tag -s "$HADER_RELEASE_TAG" HEAD -m "$HADER_RELEASE_TAG"
git verify-tag "$HADER_RELEASE_TAG"
archive=$(python3 infra/production/export-source.py)
shasum -a 256 -c "$archive.sha256"
gpg --local-user "$HADER_OWNER_GPG_FINGERPRINT" --armor --detach-sign "$archive.sha256"
gpg --verify "$archive.sha256.asc" "$archive.sha256"
```

شغّل الأوامر من جذر المستودع. احفظ سجل الإصدار مع الالتزام وبصمة المفتاح. يمكن رفع الوسم المختار بعد التحقق باستخدام `git push origin "refs/tags/$HADER_RELEASE_TAG"`. عند نشر حزمة لاحقاً، ارفق الأرشيف وبصمته الموقّعة. احتفظ بالمفتاح الخاص ونسخ استرداده خارج المستودع. [وسوم GitHub الموقّعة](https://docs.github.com/en/authentication/managing-commit-signature-verification/signing-tags)

## توقيع التطبيقين

| التطبيق | مجلد البناء | iOS | Android |
| --- | --- | --- | --- |
| حاضر | `apps/hader-patient` | شهادة Apple Distribution ضمن فريق المالك وملف Provisioning App Store الموافق لمعرّف التطبيق | مفتاح رفع مطابق لسجل تطبيق حاضر في Play Console |
| حاضر برو | `apps/hader-pro` | شهادة Apple Distribution ضمن فريق المالك وملف Provisioning App Store الموافق لمعرّف التطبيق | مفتاح رفع مطابق لسجل تطبيق حاضر برو في Play Console |

ملف `production-owner` يرث إعداد الإنتاج ويستخدم اعتمادات محلية. جهّز `credentials.json` محلياً لكل تطبيق بالمسارات وكلمات المرور الفعلية وفق وثائق Expo. يحتاج بناء iOS إلى macOS وXcode. يحتاج بناء Android إلى SDK وأدوات Android. استخدم الحسابات والشهادات المسجلة للتطبيق الحالي عند تحديثه.

من مجلد التطبيق المعني، يمكن تشغيل `eas build --local --profile production-owner --platform android` أو تغيير المنصة إلى `ios` عند توفر المتطلبات. احتفظ بمخرجات البناء خارج المستودع. تحقق من شهادة AAB بواسطة `jarsigner -verify -strict -certs` ومن شهادة الأرشيف وهوية فريق iOS في Xcode، وقارنها ببيانات الناشر. أنشئ بصمة مستقلة لكل مخرج موقّع باستخدام `shasum -a 256` قبل التسليم. عند استخدام Play App Signing، يوقّع المالك حزمة الرفع بمفتاح الرفع، وتوقّع Google Play النسخ الموزعة بمفتاح توقيع التطبيق.

المراجع [اعتمادات Expo المحلية](https://docs.expo.dev/app-signing/local-credentials/) · [شهادات Apple](https://developer.apple.com/help/account/certificates/cloud-managed-certificates/) · [Play App Signing](https://support.google.com/googleplay/android-developer/answer/9842756)
