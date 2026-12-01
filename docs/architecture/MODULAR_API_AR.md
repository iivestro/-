# حاضر — تنظيم الوحدات وواجهات API
تم فصل نماذج Django حسب المجال داخل independent/entities/ مع إبقاء models.py نقطة استيراد ثابتة، دون تعديل أسماء الجداول أو migrations. فصل منطق المندوبين والرعاية المنزلية والطوارئ والإدارة إلى independent/domains/، والتحقق المشترك في common.py. المسارات الصريحة في independent/api/service_urls.py، الواجهة التجريبية تستخدم المسارات الجديدة بدل الموزع العام؛ يبقى المسار القديم للتوافق. كل مسار يتحقق من الجلسة وCSRF والدور والحقول والملكية كما كان.

| API (POST) | العملية |
|---|---|
| /v1/representatives/slots/create | rep_slot |
| /v1/representatives/slots/list | rep_directory |
| /v1/representatives/visits/create | rep_book |
| /v1/representatives/visits/list | rep_list |
| /v1/representatives/visits/decision | rep_decide |
| /v1/home-services/directory | home_directory |
| /v1/home-services/requests/create | home_create |
| /v1/home-services/requests/list | home_list |
| /v1/home-services/requests/decision | home_decide |
| /v1/emergency/chats/create | chat_create |
| /v1/emergency/chats/list | chat_list |
| /v1/emergency/chats/claim | chat_claim |
| /v1/emergency/messages/send | chat_send |
| /v1/emergency/messages/list | chat_read |
| /v1/emergency/chats/close | chat_close |
| /v1/admin/accounts/list | admin_list |
| /v1/admin/accounts/approval | admin_approve |

فصل واجهات الخدمات المحلية إلى ملفات مستقلة لكل مجال، وفصل CSS المضمن الرئيسي لبوابة الإدارة في الإنتاج والتدريب إلى ملف admin.css دون تعديل قواعد التصميم. ملفات الواجهة الحالية الأخرى تبقى بمساراتها. تم تصحيح تعارض اسم وسيط اختبار العمليات وإغلاق استجابة الملف في اختبار Django. لا تغييرات على قاعدة الإنتاج ولا تفعيل API مستقل في الإنتاج. يلزم نجاح CI والتوافق والنسخ الاحتياطي والاستعادة قبل النشر. النظام المستقل ما زال تجريبيًا وليس كل وظائف الإنتاج متكافئة.
