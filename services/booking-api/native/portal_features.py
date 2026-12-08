"""HTML controls for the explicitly supported independent API operations."""

from dataclasses import dataclass

from . import appointments, care, directory, home_admin, operations, views

CLINICIANS = ("doctor", "center_doctor", "medical_center")
BOOKING_ROLES = ("patient", *CLINICIANS)
REP_ROLES = ("doctor", "representative")
HOME_ROLES = ("patient", "home_service_provider")

ROLE_LABELS = {
    "patient": "بوابة المراجعين",
    "doctor": "بوابة الأطباء",
    "center_doctor": "بوابة طبيب المركز",
    "medical_center": "بوابة المراكز الطبية",
    "representative": "بوابة المندوبين",
    "home_service_provider": "بوابة المختبرات والتمريض",
    "admin": "بوابة الإدارة",
    "staff": "بوابة الموظفين",
}


@dataclass(frozen=True)
class Field:
    name: str
    label: str
    kind: str = "text"
    choices: tuple = ()


@dataclass(frozen=True)
class Action:
    label: str
    view: type
    method: str
    roles: tuple
    fields: tuple = ()
    values: tuple = ()
    pk_field: str = ""
    when: tuple = ()


@dataclass(frozen=True)
class Feature:
    label: str
    view: type
    columns: tuple
    roles: tuple = tuple(ROLE_LABELS)
    kwargs: tuple = ()
    actions: tuple = ()
    row_actions: tuple = ()


FEATURES = {
    "private-phone": Feature(
        "رقم هاتفي الخاص", directory.Phones, (("phone", "رقم الهاتف"),), ("doctor", "center_doctor")
    ),
    "notifications": Feature(
        "التنبيهات",
        operations.Inbox,
        (("title", "العنوان"), ("body", "التنبيه"), ("created_at", "التاريخ")),
        row_actions=(
            Action(
                "تحديد كمقروء",
                operations.Inbox,
                "PUT",
                tuple(ROLE_LABELS),
                pk_field="id",
                when=(False,),
            ),
        ),
    ),
    "support": Feature(
        "الدعم الفني",
        care.Tickets,
        (("subject", "الموضوع"), ("body", "الرسالة"), ("reply", "الرد")),
        actions=(
            Action(
                "إرسال طلب دعم",
                care.Tickets,
                "POST",
                tuple(ROLE_LABELS),
                (Field("subject", "الموضوع"), Field("body", "الرسالة", "textarea")),
            ),
        ),
        row_actions=(
            Action(
                "الرد",
                care.Tickets,
                "PATCH",
                ("admin",),
                (Field("body", "الرد", "textarea"),),
                pk_field="id",
            ),
        ),
    ),
    "offers": Feature(
        "العروض",
        care.Offers,
        (("body", "العرض"), ("created_at", "التاريخ")),
        ("patient", "doctor", "medical_center", "admin"),
        actions=(
            Action(
                "نشر عرض",
                care.Offers,
                "POST",
                ("admin",),
                (
                    Field("body", "العرض", "textarea"),
                    Field(
                        "audience", "الجهة", choices=(("doctor", "الأطباء"), ("center", "المراكز"))
                    ),
                ),
            ),
        ),
    ),
    "doctors": Feature(
        "دليل الأطباء",
        directory.Catalog,
        (
            ("doctor__full_name", "الطبيب"),
            ("specialty_name", "التخصص"),
            ("qualification", "المؤهل"),
            ("experience_years", "سنوات الخبرة"),
            ("consultation_fee", "أجور الاستشارة"),
            ("bio", "نبذة"),
            ("practice__name", "العيادة"),
            ("practice__address", "العنوان"),
            ("practice__phone", "رقم العيادة"),
        ),
        ("patient",),
        (("kind", "doctors"),),
        row_actions=(
            Action(
                "طلب حجز",
                appointments.Bookings,
                "POST",
                ("patient",),
                (
                    Field("requested_date", "تاريخ الحجز", "date"),
                    Field("notes", "ملاحظات", "textarea"),
                ),
            ),
        ),
    ),
    "centers": Feature(
        "دليل المراكز الطبية",
        directory.Catalog,
        (("name", "المركز"), ("city", "المدينة"), ("address", "العنوان")),
        ("patient",),
        (("kind", "centers"),),
    ),
    "bookings": Feature(
        "الحجوزات",
        appointments.Bookings,
        (
            ("provider_name", "الطبيب"),
            ("patient_name", "المراجع"),
            ("requested_date", "التاريخ"),
            ("appointment_at", "الموعد"),
            ("status", "الحالة"),
            ("patients_ahead", "المواعيد المؤكدة قبلك"),
            ("patient_age", "العمر"),
            ("patient_governorate", "المحافظة"),
            ("provider_specialty", "التخصص"),
            ("center_name", "المركز"),
        ),
        BOOKING_ROLES,
        row_actions=(
            Action(
                "إلغاء الحجز",
                appointments.Decide,
                "POST",
                ("patient",),
                values=(("action", "cancel"),),
                when=("pending", "confirmed"),
            ),
            Action(
                "تأكيد الحجز",
                appointments.Decide,
                "POST",
                CLINICIANS,
                (Field("appointment_at", "الموعد بتوقيت بغداد", "datetime-local"),),
                (("action", "confirm"),),
                when=("pending",),
            ),
            Action(
                "تعديل الموعد",
                appointments.Decide,
                "POST",
                CLINICIANS,
                (Field("appointment_at", "الموعد بتوقيت بغداد", "datetime-local"),),
                (("action", "reschedule"),),
                when=("confirmed",),
            ),
            Action(
                "رفض الحجز",
                appointments.Decide,
                "POST",
                CLINICIANS,
                (Field("rejection_reason", "سبب الرفض"),),
                (("action", "reject"),),
                when=("pending",),
            ),
            Action(
                "إكمال الحجز",
                appointments.Decide,
                "POST",
                CLINICIANS,
                values=(("action", "complete"),),
                when=("confirmed",),
            ),
            Action(
                "إدخال المراجع إلى الدور",
                operations.Queue,
                "POST",
                CLINICIANS,
                pk_field="id",
                when=("confirmed",),
            ),
        ),
    ),
    "queue": Feature(
        "الدور الإلكتروني",
        operations.Queue,
        (
            ("number", "رقم الدور"),
            ("ahead", "أمامك"),
            ("status", "الحالة"),
            ("patient_name", "المراجع"),
            ("provider_name", "الطبيب"),
        ),
        BOOKING_ROLES,
        row_actions=(
            Action(
                "نداء المراجع",
                operations.Queue,
                "PATCH",
                CLINICIANS,
                values=(("status", "called"),),
                pk_field="id",
                when=("waiting",),
            ),
            Action(
                "إكمال الدور",
                operations.Queue,
                "PATCH",
                CLINICIANS,
                values=(("status", "completed"),),
                pk_field="id",
                when=("called",),
            ),
            Action(
                "إلغاء الدور",
                operations.Queue,
                "PATCH",
                CLINICIANS,
                values=(("status", "cancelled"),),
                pk_field="id",
                when=("waiting", "called"),
            ),
        ),
    ),
    "rep-slots": Feature(
        "مواعيد المندوبين",
        care.Slots,
        (
            ("doctor_name", "الطبيب"),
            ("day", "التاريخ"),
            ("starts", "من"),
            ("ends", "إلى"),
            ("capacity", "السعة"),
        ),
        REP_ROLES,
        actions=(
            Action(
                "فتح موعد استقبال",
                care.Slots,
                "POST",
                ("doctor",),
                (
                    Field("starts", "من", "time"),
                    Field("ends", "إلى", "time"),
                    Field("capacity", "السعة", "number"),
                ),
            ),
        ),
        row_actions=(
            Action(
                "طلب زيارة", care.Visits, "POST", ("representative",), (Field("notes", "ملاحظات"),)
            ),
        ),
    ),
    "rep-visits": Feature(
        "زيارات المندوبين",
        care.Visits,
        (
            ("doctor_name", "الطبيب"),
            ("representative_name", "المندوب"),
            ("representative_age", "العمر"),
            ("employer_name", "جهة العمل"),
            ("governorate", "المحافظة"),
            ("day", "التاريخ"),
            ("starts", "من"),
            ("ends", "إلى"),
            ("capacity", "السعة"),
            ("entry_time", "وقت الدخول"),
            ("status", "الحالة"),
            ("notes", "الملاحظات"),
        ),
        REP_ROLES,
        row_actions=(
            Action(
                "قبول الزيارة",
                care.Visits,
                "PATCH",
                ("doctor",),
                (Field("entry_time", "وقت الدخول", "time"),),
                (("status", "approved"),),
                "id",
                ("pending",),
            ),
            Action(
                "رفض الزيارة",
                care.Visits,
                "PATCH",
                ("doctor",),
                values=(("status", "rejected"),),
                pk_field="id",
                when=("pending",),
            ),
        ),
    ),
    "rep-admin": Feature(
        "إدارة المندوبين",
        directory.RepresentativeDirectory,
        (("full_name", "اسم المندوب"), ("governorate", "المحافظة"), ("status", "الحالة")),
        ("admin",),
        row_actions=(
            Action(
                "تحديث الاعتماد",
                directory.RepresentativeStatus,
                "PUT",
                ("admin",),
                (
                    Field(
                        "status",
                        "الحالة",
                        choices=(
                            ("approved", "قبول"),
                            ("rejected", "رفض"),
                            ("suspended", "تعليق"),
                            ("pending", "قيد المراجعة"),
                        ),
                    ),
                ),
                pk_field="account_id",
            ),
        ),
    ),
    "providers": Feature(
        "المختبرات والتمريض",
        care.Providers,
        (
            ("account__full_name", "المقدم"),
            ("kind", "الخدمة"),
            ("account__governorate", "المحافظة"),
        ),
        ("patient",),
        row_actions=(
            Action(
                "طلب خدمة منزلية",
                care.Home,
                "POST",
                ("patient",),
                (
                    Field("description", "الطلب", "textarea"),
                    Field("address", "العنوان"),
                    Field("contact_phone", "رقم التواصل", "tel"),
                ),
            ),
        ),
    ),
    "home-requests": Feature(
        "طلبات الخدمات المنزلية",
        care.Home,
        (
            ("provider_name", "المقدم"),
            ("patient_name", "المراجع"),
            ("description", "الطلب"),
            ("address", "العنوان"),
            ("contact_phone", "رقم التواصل"),
            ("status", "الحالة"),
            ("arrival", "الوصول"),
            ("quoted_price", "العرض"),
            ("patients_ahead", "المراجعون قبلك"),
            ("result", "النتيجة"),
        ),
        HOME_ROLES,
        row_actions=(
            Action(
                "قبول العرض",
                care.HomeDecision,
                "POST",
                ("patient",),
                values=(("status", "confirmed"),),
                pk_field="id",
                when=("quoted",),
            ),
            Action(
                "إلغاء الطلب",
                care.HomeDecision,
                "POST",
                ("patient",),
                values=(("status", "cancelled"),),
                pk_field="id",
                when=("pending", "quoted", "confirmed"),
            ),
            Action(
                "قبول الطلب",
                care.Home,
                "PATCH",
                ("home_service_provider",),
                (Field("arrival", "وقت الوصول بتوقيت بغداد", "datetime-local"),),
                (("status", "accepted"),),
                "id",
                ("pending",),
            ),
            Action(
                "رفض الطلب",
                care.Home,
                "PATCH",
                ("home_service_provider",),
                values=(("status", "rejected"),),
                pk_field="id",
                when=("pending",),
            ),
            Action(
                "إكمال الطلب",
                care.Home,
                "PATCH",
                ("home_service_provider",),
                (Field("result", "النتيجة إن وجدت", "textarea"),),
                (("status", "completed"),),
                "id",
                ("accepted", "arrived"),
            ),
            Action(
                "إرسال تسعيرة",
                care.Home,
                "PATCH",
                ("home_service_provider",),
                (
                    Field("arrival", "وقت الوصول بتوقيت بغداد", "datetime-local"),
                    Field("quoted_price", "السعر", "number"),
                ),
                (("status", "quoted"),),
                "id",
                ("pending",),
            ),
            Action(
                "في الطريق",
                care.Home,
                "PATCH",
                ("home_service_provider",),
                values=(("status", "en_route"),),
                pk_field="id",
                when=("confirmed",),
            ),
            Action(
                "تأكيد الوصول",
                care.Home,
                "PATCH",
                ("home_service_provider",),
                values=(("status", "arrived"),),
                pk_field="id",
                when=("en_route",),
            ),
            Action(
                "نشر النتيجة",
                care.Home,
                "PATCH",
                ("home_service_provider",),
                (Field("result", "النتيجة", "textarea"),),
                (("status", "results_ready"),),
                "id",
                ("completed",),
            ),
        ),
    ),
    "home-admin": Feature(
        "إدارة مقدمي الخدمات المنزلية",
        home_admin.ProviderAdmin,
        (
            ("display_name", "الاسم"),
            ("governorate", "المحافظة"),
            ("phone", "الهاتف"),
            ("subscription_expires_at", "انتهاء الاشتراك"),
        ),
        ("admin",),
        actions=(
            Action(
                "إضافة مقدم خدمة",
                home_admin.ProviderAdmin,
                "POST",
                ("admin",),
                (
                    Field("display_name", "الاسم"),
                    Field("email", "البريد", "email"),
                    Field("password", "كلمة المرور", "password"),
                    Field("phone", "الهاتف", "tel"),
                    Field("governorate", "المحافظة"),
                    Field(
                        "kind",
                        "الخدمة",
                        choices=(
                            ("laboratory", "مختبر"),
                            ("male", "تمريض رجالي"),
                            ("female", "تمريض نسائي"),
                        ),
                    ),
                ),
            ),
        ),
        row_actions=(
            Action(
                "اعتماد الحساب",
                home_admin.ProviderAdmin,
                "PATCH",
                ("admin",),
                values=(("approved", True),),
                pk_field="account_id",
            ),
            Action(
                "تعليق الحساب",
                home_admin.ProviderAdmin,
                "PATCH",
                ("admin",),
                values=(("approved", False),),
                pk_field="account_id",
            ),
            Action("تجديد الاشتراك", home_admin.Renew, "POST", ("admin",), pk_field="account_id"),
        ),
    ),
    "history": Feature(
        "التاريخ الطبي",
        views.PatientHistory,
        (("chronic_conditions", "الأمراض المزمنة"), ("current_complaints", "الأعراض الحالية")),
        ("patient",),
        actions=(
            Action(
                "تحديث التاريخ الطبي",
                views.PatientHistory,
                "PUT",
                ("patient",),
                (
                    Field("chronic_conditions", "الأمراض المزمنة", "textarea"),
                    Field("current_complaints", "الأعراض الحالية", "textarea"),
                ),
            ),
        ),
    ),
    "records": Feature(
        "السجلات الطبية",
        views.PatientRecords,
        (("title", "التقرير"), ("record_date", "التاريخ"), ("file_name", "المرفق")),
        ("patient",),
        actions=(
            Action(
                "رفع تقرير طبي",
                views.PatientRecords,
                "POST",
                ("patient",),
                (
                    Field("title", "العنوان"),
                    Field("record_date", "تاريخ التقرير", "date"),
                    Field("file", "التقرير", "file"),
                ),
            ),
        ),
    ),
}
