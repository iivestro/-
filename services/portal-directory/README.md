# دليل بوابات حاضر
تحسب الخدمة تشابه وسوم البوابات العامة. تحتفظ SQLite بفهرس صغير يُعاد بناؤه من catalog.json. لا تدخل بيانات المرضى في الترتيب.
للبناء المحلي شغّل `python build.py` ثم `python -m unittest -v` من هذا المجلد.
لبناء الحاوية استخدم `docker build -t hader-directory .`. تستقبل الخدمة طلبات GET على /related?page=patients.html عبر المنفذ 8000.
