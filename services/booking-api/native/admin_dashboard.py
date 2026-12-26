# Copyright © 2026 Ali mohanad Hussein Alwan.
# See COPYRIGHT and LICENSE for the scope of this notice.

"""Server-rendered administration landing page using existing authorized metrics."""
from django.urls import reverse

from .admin_permissions import allowed_url, permitted, scopes_for
from .admin_icons import icon
from .models import Account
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
    "accounts": "الحسابات والاشتراكات",
    "patients": "بيانات المراجعين وإدارة الحسابات",
    "doctors": "الملفات المهنية والعيادات",
    "centers": "المراكز الطبية وأطباؤها",
    "center_doctors": "إدارة حسابات أطباء المراكز",
    "add_doctor": "إنشاء حساب طبيب جديد",
    "talk": "حسابات أطباء المحادثة",
    "lab": "الاعتماد والفحوصات المنزلية",
    "nursing": "الاعتماد وخدمات الرعاية المنزلية",
    "managers": "إدارة المستخدمين والصلاحيات",
    "privacy": "متابعة طلبات حذف الحسابات",
    "complaints": "متابعة الشكاوى والردود",
}


def entry(key, label, url):
    return {"label": label, "url": url, "description": DESCRIPTIONS.get(key, label),
            "icon": icon(key), "key": key}


def overview(request, context):
    accounts = reverse("portal-accounts")
    home = reverse("portal-original-home-admin")
    menu = dict(context["menu"])
    groups = [
        ("المراجعون والحجوزات", [
            entry("patients", "إدارة المراجعين", accounts + "?role=patient"),
            entry("bookings", "حجوزات المراجعين", reverse("portal-admin-bookings")),
            entry("metrics", "لوحة المؤشرات الرئيسية", reverse("portal-admin-metrics")),
        ]),
        ("الأطباء والمراكز الطبية", [
            entry("talk", "تحدث مع طبيب", reverse("portal-doctor-talk")),
            entry("doctors", "إدارة الأطباء", accounts + "?role=doctor"),
            entry("centers", "إدارة المراكز الطبية", accounts + "?role=medical_center"),
            entry("center_doctors", "إدارة أطباء المراكز", accounts + "?role=center_doctor"),
            *([entry("add_doctor", "إضافة طبيب", reverse("portal-create-doctor"))] if context["mobile_admin_only"] else []),
        ]),
        ("الخدمات المهنية والمنزلية", [
            entry("rep-admin", menu.pop("rep-admin", "إدارة المندوبين"), reverse("portal-original-representative-admin")),
            entry("lab", "إدارة المختبرات الطبية", home + "?kind=laboratory"),
            entry("nursing", "إدارة التمريض", home + "?kind=nursing"),
            entry("hospital", "إدارة المستشفى", reverse("portal-hospitals")),
            entry("home-admin", menu.pop("home-admin", "إدارة مقدمي الخدمات المنزلية"), home),
        ]),
        ("إدارة النظام", [
            entry("managers", "إدارة المستخدمين", reverse("managers")),
            entry("complaints", "الشكاوى والمشاكل", reverse("portal-complaints")),
            entry("privacy", "الخصوصية", reverse("portal-compliance")),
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
    # The underlying metrics API is unchanged. Center totals are dashboard-only
    # and must follow the same metrics authorization boundary.
    metric_cards = []
    if metrics is not None:
        keys = ("patients", "accounts", "doctors", "bookings")
        metric_cards = [{"label": label, "value": value, "icon": icon(key), "key": key}
                        for (label, value), key in zip(metrics, keys)]
        metric_cards.append({"label": "المراكز الطبية النشطة",
                             "value": Account.objects.filter(role="medical_center", is_active=True,
                                                             archived_at__isnull=True).count(),
                             "icon": icon("centers"), "key": "centers"})
    context["show_metrics"] = permitted(scopes, "metrics")
    context["show_privacy"] = permitted(scopes, "privacy")
    context["show_notifications"] = permitted(scopes, "notifications")
    context["metric_cards"] = metric_cards
    return screen(request, template="admin_dashboard.html", groups=groups, metrics=metrics, charts=charts, **context)
