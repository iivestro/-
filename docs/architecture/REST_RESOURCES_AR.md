# REST API — حاضر
الواجهات ← REST /api/v1 ← الصلاحيات والخدمات (domains) ← نماذج البيانات (entities) ← PostgreSQL.
الواجهة المحلية تستخدم portal/api-client.js فقط للوصول إلى الخدمات؛ لا مفاتيح قاعدة البيانات ولا SDK ولا استدعاءات خارجية. المسارات القديمة /v1 تبقى للتوافق.
GET /api/v1/booking-targets
GET/POST /api/v1/bookings
PATCH /api/v1/bookings/{id}
GET/POST /api/v1/representative-slots
GET/POST /api/v1/representative-visits
PATCH /api/v1/representative-visits/{id}
GET /api/v1/home-providers
GET/POST /api/v1/home-requests
PATCH /api/v1/home-requests/{id}
GET/POST /api/v1/emergency-chats
PATCH/DELETE /api/v1/emergency-chats/{id}
GET/POST /api/v1/emergency-chats/{id}/messages
GET /api/v1/admin/accounts
PATCH /api/v1/admin/accounts/{id}
GET /api/v1/medical/reports و /api/v1/medical/reports/{id}
GET /api/v1/auth/session و /api/v1/auth/csrf، POST /api/v1/auth/login و /api/v1/auth/logout.
GET للقراءة، POST للإنشاء، PATCH للقرار، DELETE لإغلاق محادثة تجريبية. هوية المورد من المسار، تحقق الجلسة والدور والملكية وCSRF على الخادم، الردود غير قابلة للتخزين المؤقت. هذا مرشح معزول وليس تفعيلًا للإنتاج أو ترحيل بيانات. لا تغيير متعمد للنماذج أو الجداول.
