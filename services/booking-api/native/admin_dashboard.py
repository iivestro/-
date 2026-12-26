# Copyright © 2026 Ali mohanad Hussein Alwan.
# See COPYRIGHT and LICENSE for the scope of this notice.

"""Server-rendered administration landing page using existing authorized metrics."""
from django.urls import reverse

from .admin_permissions import allowed_url, permitted, scopes_for
from .admin_metrics import AdminMetrics, AdminTrends, LABELS, chart_series
from .portal_pages import api_call, screen


DESCRIPTIONS = {
    "notifications": "متابعة التنبيهات الواردة",
    "support": "متابعة طلبات الدعم والرد عليها",
    "offers": "نشر العروض الطبية وإدارتها",
    "rep-admin": "مراجعة واعتماد حسابات المندوبين",
    "home-admin": "إدارة حسابات المختبرات والتمريض",
    "hospital": "اعتماد حسابات المستشفيات وخدمات الإسعاف",
    "services": "الاطلاع على خدمات حاضر",
    "bookings": "متابعة المواعيد وحالات الحجوزات",
    "metrics": "الاطلاع على الإحصائيات والنشاط اليومي",
    "accounts": "إدارة المستخدمين والصلاحيات والاشتراكات",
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
}


def entry(key, label, url):
    return {"label": label, "url": url, "description": DESCRIPTIONS.get(key, label),
            "icon": ICONS.get(key, ICONS["services"])}


def overview(request, context):
    accounts = reverse("portal-accounts")
    home = reverse("portal-original-home-admin")
    menu = dict(context["menu"])
    groups = [
        ("المراجعون والحجوزات", [
            entry("accounts", "إدارة المراجعين", accounts + "?role=patient"),
            entry("bookings", "حجوزات المراجعين", reverse("portal-admin-bookings")),
            entry("metrics", "لوحة المؤشرات الرئيسية", reverse("portal-admin-metrics")),
        ]),
        ("الأطباء والمراكز الطبية", [
            entry("support", "تحدث مع طبيب", reverse("portal-doctor-talk")),
            entry("accounts", "إدارة الأطباء", accounts + "?role=doctor"),
            entry("accounts", "إدارة المراكز الطبية", accounts + "?role=medical_center"),
            entry("accounts", "إدارة أطباء المراكز", accounts + "?role=center_doctor"),
            *([entry("accounts", "إضافة طبيب", reverse("portal-create-doctor"))] if context["mobile_admin_only"] else []),
        ]),
        ("الخدمات المهنية والمنزلية", [
            entry("rep-admin", menu.pop("rep-admin", "إدارة المندوبين"), reverse("portal-original-representative-admin")),
            entry("home-admin", "إدارة المختبرات الطبية", home + "?kind=laboratory"),
            entry("home-admin", "إدارة التمريض", home + "?kind=nursing"),
            entry("hospital", "إدارة المستشفى", reverse("portal-hospitals")),
            entry("home-admin", menu.pop("home-admin", "إدارة مقدمي الخدمات المنزلية"), home),
        ]),
        ("إدارة النظام", [
            entry("accounts", "إدارة المستخدمين", reverse("managers")),
            entry("support", "الشكاوى والمشاكل", reverse("portal-complaints")),
            entry("accounts", "الخصوصية", reverse("portal-compliance")),
            entry("accounts", "الحسابات والاشتراكات", accounts),
            *[entry(key, label, reverse("portal-section", args=[key])) for key, label in menu.items()],
        ]),
    ]
    if not context["mobile_admin_only"]:
        groups[-1][1].append(entry("services", "خدمات حاضر", reverse("portal-visit-services")))
    scopes = scopes_for(request.user)
    groups = [(heading, [link for link in links if allowed_url(scopes, link["url"])]) for heading, links in groups]
    groups = [(heading, links) for heading, links in groups if links]
    metrics, charts = None, []
    if permitted(scopes, "metrics"):
        response = api_call(request, AdminMetrics, "GET")
        metrics = [(label, response.data[key]) for key, label in LABELS] if response.status_code == 200 else None
        trend = api_call(request, AdminTrends, "GET")
        charts = chart_series(trend.data["days"] if trend.status_code == 200 else None)
    context["show_metrics"] = permitted(scopes, "metrics")
    context["show_privacy"] = permitted(scopes, "privacy")
    return screen(request, template="admin_dashboard.html", groups=groups, metrics=metrics, charts=charts, **context)
