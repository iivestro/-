# دليل بوابات حاضر
تحسب الخدمة تشابه وسوم البوابات العامة. تحتفظ SQLite بفهرس صغير يُعاد بناؤه من catalog.json. لا تدخل بيانات المرضى في الترتيب.
للبناء المحلي شغّل `python build.py` ثم `python -m unittest -v` من هذا المجلد.
لبناء الحاوية استخدم `docker build -t hader-directory .`. تستقبل الخدمة طلبات GET على /related?page=patients.html عبر المنفذ 8000.
بعد إتاحة الخدمة عبر HTTPS اضبط EXPO_PUBLIC_DIRECTORY_URL على أصل الخدمة عند بناء تطبيق الهاتف.
لتجهيز مشروع Expo من جذر المستودع شغّل `bash expo-preview/prepare.sh ./hader-mobile` ثم افتح المجلد الجديد وشغّل `npx expo run:ios` على Mac أو `npx expo run:android` في بيئة Android SDK.
