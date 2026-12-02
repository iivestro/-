"""Translate the supported subset of a relational Supabase export into an empty target."""
import re
from django.core.exceptions import ValidationError
from django.db import transaction
from .models import Account, Appointment, Clinic, History, Shift
from .views import identifier


def indexed(rows):
    result = {row["id"]: row for row in rows}
    if len(result) != len(rows):
        raise ValueError("Duplicate source identity")
    return result


@transaction.atomic
def import_snapshot(source, files=None):
    expected = {"auth.users", "profiles", "medical_centers", "doctors", "center_doctors", "appointments",
                "center_appointments", "doctor_schedules", "center_doctor_schedules", "patient_medical_history"}
    optional = {"patient_medical_records", "notifications", "portal_offers", "rep_accounts", "rep_visit_slots",
                "rep_appointments", "home_service_providers", "home_service_requests", "home_service_locations"}
    if not expected <= set(source) or set(source) - expected - optional:
        raise ValueError("Unmapped or missing tables")
    if Account.objects.exists():
        raise ValueError("Target must be empty")
    users, profiles = indexed(source["auth.users"]), indexed(source["profiles"])
    if users.keys() != profiles.keys():
        raise ValueError("Source identities and profiles differ")
    centers = {key: row["profile_id"] for key, row in indexed(source["medical_centers"]).items()}
    affiliated = {row["profile_id"] for row in source["center_doctors"]}
    roles = {key for key, _ in Account._meta.get_field("role").choices}
    for uid, profile in profiles.items():
        user = users[uid]
        role = profile["role"]
        if role not in roles or profile["approval_status"] not in ("approved", "pending", "suspended", "rejected"):
            raise ValueError("Unsupported account state")
        password = user["encrypted_password"]
        if not re.fullmatch(r"\$2[aby]\$(?:0[4-9]|1[0-6])\$[./a-zA-Z0-9]{53}", password or ""):
            raise ValueError("Unsupported password algorithm or cost")
        if role == "patient":
            name = identifier(profile["phone"])
            if not re.fullmatch(r"\+9647[0-9]{9}", name):
                raise ValueError("Invalid patient phone")
        else:
            name = user["email"].strip().lower()
        account = Account(id=uid, username=name, email="" if role == "patient" else name,
            full_name=profile["full_name"], age=profile.get("age"), governorate=profile.get("governorate", ""),
            password="bcrypt$" + password, role="center_doctor" if role == "doctor" and uid in affiliated else role,
            is_active=profile["approval_status"] == "approved" and bool(user.get("email_confirmed_at"))
                      and not user.get("banned_until") and not user.get("deleted_at"))
        account.full_clean(exclude=["age"] if account.age is None else [])
        account.save(force_insert=True)
    for kind, doctors, shifts, bookings, field in (
        ("doctor", "doctors", "doctor_schedules", "appointments", "doctor_id"),
        ("center_doctor", "center_doctors", "center_doctor_schedules", "center_appointments", "center_doctor_id"),
    ):
        mapped = {}
        for key, doctor in indexed(source[doctors]).items():
            uid = doctor["profile_id"]
            if not Account.objects.filter(pk=uid, role=kind).exists():
                raise ValueError("Doctor account role mismatch")
            center = centers[doctor["center_id"]] if kind == "center_doctor" else None
            if center and not Account.objects.filter(pk=center, role="medical_center").exists():
                raise ValueError("Center account mismatch")
            if doctor.get("is_active") is not True:
                Account.objects.filter(pk=uid).update(is_active=False)
            limits = {s.get("max_daily_patients") for s in source[shifts] if
                      s[field] == key and s["is_available"] and not s["unlimited_daily"]}
            if len(limits) > 1 or None in limits:
                raise ValueError("Day-specific capacity requires reconciliation")
            mapped[key] = Clinic.objects.create(legacy_id=key, doctor_id=uid, center_id=center, daily_limit=next(iter(limits), 2147483647))
        for row in source[shifts]:
            clinic = mapped[row[field]]
            if row["is_available"]:
                Shift.objects.create(clinic=clinic, weekday=row["day_of_week"], starts=row["start_time"], ends=row["end_time"])
        for key, row in indexed(source[bookings]).items():
            clinic = mapped[row[field]]
            if kind == "center_doctor" and str(clinic.center_id) != str(centers[row["center_id"]]):
                raise ValueError("Appointment center mismatch")
            if not Account.objects.filter(pk=row["patient_id"], role="patient").exists():
                raise ValueError("Appointment patient mismatch")
            status = row["status"]
            if status not in ("pending", "approved", "confirmed", "completed", "rejected", "cancelled"):
                raise ValueError("Unsupported appointment status")
            Appointment.objects.create(pk=key, clinic=clinic, patient_id=row["patient_id"],
                requested_date=row["requested_date"], appointment_at=row.get("appointment_at"),
                status="confirmed" if status == "approved" else status, notes=row.get("notes"),
                rejection_reason=row.get("rejection_reason"))
    for row in source["patient_medical_history"]:
        if not Account.objects.filter(pk=row["patient_id"], role="patient").exists():
            raise ValidationError("Invalid history owner")
        history = History.objects.create(patient_id=row["patient_id"], chronic_conditions=row["chronic_conditions"],
                                        current_complaints=row["current_complaints"])
        if row.get("updated_at"):
            History.objects.filter(pk=history.pk).update(updated_at=row["updated_at"])

    from .models import Notice, NoticeRead, Offer
    from .record_transfer import import_record
    for row in source.get("patient_medical_records", []):
        import_record(row, files)
    for row in source.get("notifications", []):
        owner = Account.objects.get(pk=row["user_id"])
        notice = Notice.objects.create(pk=row["id"], recipient=owner, body=row["message"], title=row["title"])
        Notice.objects.filter(pk=notice.pk).update(created_at=row["created_at"])
        if row["is_read"]:
            NoticeRead.objects.create(account=owner, notice=notice)
    for row in source.get("portal_offers", []):
        audience = {"doctor": "doctor", "medical_center": "center"}[row["audience"]]
        item = Offer.objects.create(legacy_id=row["id"], audience=audience, body=row["body"])
        Offer.objects.filter(pk=item.pk).update(created_at=row["published_at"])
    if source.get("notifications"):
        from django.core.management.color import no_style
        from django.db import connection
        with connection.cursor() as cursor:
            for statement in connection.ops.sequence_reset_sql(no_style(), [Notice]):
                cursor.execute(statement)

    from datetime import datetime
    from zoneinfo import ZoneInfo
    from .models import Contact, HomeProvider, HomeRequest, Membership, RepresentativeProfile, RepSlot, RepVisit

    def membership(account_id, row):
        started, expires = row.get("subscription_started_at"), row.get("subscription_expires_at")
        if bool(started) != bool(expires):
            raise ValueError("Incomplete subscription dates require reconciliation")
        if started:
            def day(value):
                return datetime.fromisoformat(value).astimezone(ZoneInfo("Asia/Baghdad")).date()
            Membership.objects.create(account_id=account_id, starts=day(started), ends=day(expires))

    for row in profiles.values():
        if row.get("phone"):
            Contact.objects.create(account_id=row["id"], phone=row["phone"])
    for row in source["medical_centers"] + source["doctors"]:
        membership(row["profile_id"], row)
        if row.get("admin_is_active") is False or row.get("is_active") is False:
            Account.objects.filter(pk=row["profile_id"]).update(is_active=False)
    for row in source.get("rep_accounts", []):
        rep = Account.objects.get(pk=row["profile_id"], role="representative")
        RepresentativeProfile.objects.create(account=rep, employer_type=row["employer_type"],
                    employer_name=row["employer_name"], status=row["status"])
        if row["status"] != "approved":
            Account.objects.filter(pk=rep.pk).update(is_active=False)
        membership(rep.pk, row)
    slots = {}
    for key, row in indexed(source.get("rep_visit_slots", [])).items():
        doctor = Clinic.objects.get(legacy_id=row["doctor_id"], center__isnull=True).doctor
        slots[key] = RepSlot.objects.create(legacy_id=key, doctor=doctor, day=row["visit_date"],
                    starts=row["start_time"], ends=row["end_time"], capacity=row["capacity"], is_open=row["is_open"])
    for key, row in indexed(source.get("rep_appointments", [])).items():
        slot = slots[row["slot_id"]]
        if str(slot.doctor.clinic.legacy_id) != str(row["doctor_id"]):
            raise ValueError("Representative slot and doctor mismatch")
        rep = Account.objects.get(pk=row["rep_profile_id"], role="representative")
        visit_at = row.get("visit_at")
        entry = datetime.fromisoformat(visit_at).astimezone(ZoneInfo("Asia/Baghdad")).time() if visit_at else None
        RepVisit.objects.create(legacy_id=key, representative=rep, doctor=slot.doctor, slot=slot,
                                day=slot.day, status=row["status"], entry_time=entry, notes=row.get("notes") or "")
    providers = {}
    for key, row in indexed(source.get("home_service_providers", [])).items():
        kind = {("laboratory", None): "lab", ("nurse","male"): "nurse_male",
                ("nurse","female"): "nurse_female"}[row["kind"], row.get("gender")]
        account = Account.objects.get(pk=row["account_id"], role="home_service_provider")
        providers[key] = HomeProvider.objects.create(account=account, kind=kind, legacy_id=key)
        if not row["approved"]:
            Account.objects.filter(pk=account.pk).update(is_active=False)
        membership(account.pk, row)
    locations = {row["request_id"]: row for row in source.get("home_service_locations", [])}
    for key, row in indexed(source.get("home_service_requests", [])).items():
        loc = locations.pop(key, {})
        arrival = row.get("scheduled_at")
        if row.get("arrival_date") and row.get("arrival_time"):
            arrival = datetime.fromisoformat(f"{row['arrival_date']}T{row['arrival_time']}").replace(tzinfo=ZoneInfo("Asia/Baghdad"))
        HomeRequest.objects.create(legacy_id=key, patient=Account.objects.get(pk=row["patient_id"], role="patient"),
            provider=providers[row["provider_id"]], description=row["description"], status=row["status"],
            quoted_price=row.get("quoted_price"), contact_phone=row.get("contact_phone") or "", arrival=arrival,
            latitude=loc.get("latitude"), longitude=loc.get("longitude"), address=loc.get("address") or "")
    if locations:
        raise ValueError("Orphan service location")
