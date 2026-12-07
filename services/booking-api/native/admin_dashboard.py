"""Server-rendered administration landing page using existing authorized metrics."""
from django.urls import reverse

from .admin_metrics import AdminMetrics, LABELS
from .portal_pages import api_call, screen


DESCRIPTIONS = {
    "notifications": "متابعة التنبيهات الواردة",
    "support": "متابعة طلبات الدعم والرد عليها",
    "offers": "نشر العروض الطبية وإدارتها",
    "rep-admin": "مراجعة واعتماد حسابات المندوبين",
    "home-admin": "إدارة حسابات المختبرات والتمريض",
    "services": "الاطلاع على خدمات حاضر",
    "bookings": "متابعة المواعيد وحالات الحجوزات",
    "metrics": "الاطلاع على الإحصائيات والنشاط اليومي",
    "accounts": "إدارة المستخدمين والصلاحيات والاشتراكات",
    "portraits": "تحديث صور الأطباء",
}
ICONS = {
    "notifications": "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4",
    "support": "M21 11a9 9 0 1 1-5-8M8 9h8M8 13h6",
    "offers": "M3 3h8l10 10-8 8L3 11V3M7 7h.01",
    "rep-admin": "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M19 8v6M16 11h6",
    "home-admin": "M3 11l9-8 9 8v10H3zM12 11v6M9 14h6",
    "services": "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
    "bookings": "M3 6h18v15H3zM7 3v6M17 3v6M3 11h18M8 15h3M14 15h3",
    "metrics": "M4 3v17h17M8 16v-4M13 16V8M18 16V5",
    "accounts": "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2",
    "portraits": "M3 3h18v18H3zM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4M3 18l6-6 4 4 4-5 4 4",
}


def entry(key, label, url):
    return {"label": label, "url": url, "description": DESCRIPTIONS.get(key, label),
            "icon": ICONS.get(key, ICONS["services"])}


def overview(request, context):
    links = [
        entry("metrics", "لوحة المؤشرات الرئيسية", reverse("portal-admin-metrics")),
        entry("accounts", "الحسابات والاشتراكات", reverse("portal-accounts")),
        entry("bookings", "حجوزات المراجعين", reverse("portal-admin-bookings")),
    ]
    special = {"home-admin": "portal-original-home-admin", "rep-admin": "portal-original-representative-admin"}
    for key, label in context["menu"]:
        url = reverse(special[key]) if key in special else reverse("portal-section", args=[key])
        links.append(entry(key, label, url))
    links.append(entry("portraits", "إدارة صور الأطباء", reverse("doctor-portrait-admin")))
    if not context["mobile_admin_only"]:
        links.append(entry("services", "خدمات حاضر", reverse("portal-visit-services")))
    response = api_call(request, AdminMetrics, "GET")
    metrics = [(label, response.data[key]) for key, label in LABELS] if response.status_code == 200 else None
    return screen(request, template="admin_dashboard.html", links=links, metrics=metrics, **context)
