"""Translate the supported subset of a relational Supabase export into an empty target."""

import re
from datetime import datetime
from zoneinfo import ZoneInfo
from django.core.exceptions import ValidationError
from django.db import transaction
from .models import (
    Account,
    Appointment,
    Clinic,
    History,
    Shift,
    Contact,
    HomeProvider,
    HomeRequest,
    Membership,
    RepresentativeProfile,
    RepSlot,
    RepVisit,
)
from .views import identifier
from .portrait_transfer import PortraitExport


def indexed(rows, key="id"):
    result = {row[key]: row for row in rows}
    if len(result) != len(rows):
        raise ValueError("Duplicate source identity")
    return result


def validate_snapshot(source):
    expected = {
        "auth.users",
        "profiles",
        "medical_centers",
        "doctors",
        "center_doctors",
        "appointments",
        "center_appointments",
        "doctor_schedules",
        "center_doctor_schedules",
        "patient_medical_history",
    }
    optional = {
        "patient_medical_records",
        "notifications",
        "portal_offers",
        "rep_accounts",
        "rep_visit_slots",
        "rep_appointments",
        "home_service_providers",
        "home_service_requests",
        "home_service_locations",
        "specialties",
        "clinics",
        "medical_center_doctors",
        "emergency_chats",
        "emergency_chat_messages",
        "emergency_doctor_accounts",
        "user_consents",
        "service_subscription_prices",
        "rep_subscription_payments",
        "home_document_objects",
        "doctor_photo_objects",
    }
    retired_tables = ("emergency_chats", "emergency_chat_messages", "emergency_doctor_accounts")
    if any(source.get(table) for table in retired_tables):
        raise ValueError("Retired emergency data must not be imported")
    if not expected <= set(source) or set(source) - expected - optional:
        raise ValueError("Unmapped or missing tables")
    if Account.objects.exists():
        raise ValueError("Target must be empty")


def validate_attachment_keys(source):
    # Both legacy buckets map into one private bucket addressed by patient/document UUID.
    # Check for collisions before the first S3 write; a database rollback cannot undo S3.
    from uuid import UUID

    owners = {
        UUID(row["id"]): UUID(row["patient_id"]) for row in source.get("home_service_requests", [])
    }
    keys = {
        (UUID(row["patient_id"]), UUID(row["id"]))
        for row in source.get("patient_medical_records", [])
    }
    for row in source.get("home_document_objects", []):
        request_id = UUID(row["name"].split("/", 1)[0])
        key = (owners[request_id], UUID(row["id"]))
        if key in keys:
            raise ValueError("Duplicate destination attachment key")
        keys.add(key)


def import_accounts(source):
    users, profiles = indexed(source["auth.users"]), indexed(source["profiles"])
    if users.keys() != profiles.keys():
        raise ValueError("Source identities and profiles differ")
    centers = {key: row["profile_id"] for key, row in indexed(source["medical_centers"]).items()}
    affiliated = {row["profile_id"] for row in source["center_doctors"]}
    roles = {key for key, _ in Account._meta.get_field("role").choices}
    approved_home = {
        row["account_id"] for row in source.get("home_service_providers", []) if row["approved"]
    }
    for uid, profile in profiles.items():
        import_account(uid, profile, users[uid], roles, affiliated, approved_home)
    return profiles, centers


def account_is_active(uid, profile, user, approved_home):
    from django.utils import timezone
    from django.utils.dateparse import parse_datetime

    approval = profile["approval_status"]
    approved = approval == "approved" or (
        profile["role"] == "home_service_provider"
        and approval == "pending"
        and uid in approved_home
    )
    return (
        approved
        and bool(user.get("email_confirmed_at") or user.get("phone_confirmed_at"))
        and (not user.get("banned_until") or parse_datetime(user["banned_until"]) <= timezone.now())
        and not user.get("deleted_at")
    )


def legacy_username(role, profile, user):
    if role != "patient":
        return user["email"].strip().lower()
    name = identifier(profile["phone"])
    if not re.fullmatch(r"\+9647[0-9]{9}", name):
        raise ValueError("Invalid patient phone")
    return name


def import_account(uid, profile, user, roles, affiliated, approved_home):
    role = profile["role"]
    if role not in roles or profile["approval_status"] not in (
        "approved",
        "pending",
        "suspended",
        "rejected",
    ):
        raise ValueError("Unsupported account state")
    password = user["encrypted_password"]
    if not re.fullmatch(r"\$2[aby]\$(?:0[4-9]|1[0-6])\$[./a-zA-Z0-9]{53}", password or ""):
        raise ValueError("Unsupported password algorithm or cost")
    name = legacy_username(role, profile, user)
    account = Account(
        id=uid,
        username=name,
        email="" if role == "patient" else name,
        full_name=profile["full_name"],
        age=profile.get("age"),
        governorate=profile.get("governorate", ""),
        password="bcrypt$" + password,
        role="center_doctor" if role == "doctor" and uid in affiliated else role,
        is_active=account_is_active(uid, profile, user, approved_home),
    )
    account.full_clean(exclude=["age"] if account.age is None else [])
    account.save(force_insert=True)


def import_clinics_and_bookings(source, centers, portraits):
    for kind, doctors, shifts, bookings, field in (
        ("doctor", "doctors", "doctor_schedules", "appointments", "doctor_id"),
        (
            "center_doctor",
            "center_doctors",
            "center_doctor_schedules",
            "center_appointments",
            "center_doctor_id",
        ),
    ):
        mapped = import_clinics(source[doctors], kind, centers, portraits)
        import_shifts(source[shifts], mapped, field)
        import_bookings(source[bookings], mapped, field, kind, centers)


def import_clinics(rows, kind, centers, portraits):
    mapped = {}
    for key, doctor in indexed(rows).items():
        uid = doctor["profile_id"]
        if not Account.objects.filter(pk=uid, role=kind).exists():
            raise ValueError("Doctor account role mismatch")
        center = centers[doctor["center_id"]] if kind == "center_doctor" else None
        if center and not Account.objects.filter(pk=center, role="medical_center").exists():
            raise ValueError("Center account mismatch")
        if doctor.get("is_active") is not True:
            Account.objects.filter(pk=uid).update(is_active=False)
        mapped[key] = Clinic.objects.create(
            legacy_id=key,
            doctor_id=uid,
            center_id=center,
            daily_limit=2147483647,
            practice_id=doctor.get("clinic_id"),
            specialty_id=doctor.get("specialty_id"),
            specialty_name=doctor.get("specialty") or "",
            qualification=doctor.get("qualification") or "",
            bio=doctor.get("bio") or "",
            photo_url=doctor.get("photo_url") or "",
            experience_years=doctor.get("experience_years"),
            consultation_fee=doctor.get("consultation_fee"),
        )
        portraits.attach(mapped[key])
    return mapped


def import_shifts(rows, mapped, field):
    for row in rows:
        if not row["unlimited_daily"] and not row.get("max_daily_patients"):
            raise ValueError("Missing daily capacity")
        Shift.objects.create(
            clinic=mapped[row[field]],
            legacy_id=row.get("id"),
            weekday=row["day_of_week"],
            is_available=row["is_available"],
            starts=row["start_time"],
            ends=row["end_time"],
            daily_limit=None if row["unlimited_daily"] else row["max_daily_patients"],
        )


def import_bookings(rows, mapped, field, kind, centers):
    for key, row in indexed(rows).items():
        clinic = mapped[row[field]]
        if kind == "center_doctor" and str(clinic.center_id) != str(centers[row["center_id"]]):
            raise ValueError("Appointment center mismatch")
        if not Account.objects.filter(pk=row["patient_id"], role="patient").exists():
            raise ValueError("Appointment patient mismatch")
        status = row["status"]
        if status not in ("pending", "approved", "confirmed", "completed", "rejected", "cancelled"):
            raise ValueError("Unsupported appointment status")
        Appointment.objects.create(
            pk=key,
            clinic=clinic,
            patient_id=row["patient_id"],
            requested_date=row["requested_date"],
            appointment_at=row.get("appointment_at"),
            status="confirmed" if status == "approved" else status,
            notes=row.get("notes"),
            rejection_reason=row.get("rejection_reason"),
        )


def import_history(source):
    for row in source["patient_medical_history"]:
        if not Account.objects.filter(pk=row["patient_id"], role="patient").exists():
            raise ValidationError("Invalid history owner")
        history = History.objects.create(
            patient_id=row["patient_id"],
            chronic_conditions=row["chronic_conditions"],
            current_complaints=row["current_complaints"],
        )
        if row.get("updated_at"):
            History.objects.filter(pk=history.pk).update(updated_at=row["updated_at"])


def import_records_and_notices(source, files):
    from .models import Notice, NoticeRead, Offer
    from .record_transfer import import_record

    for row in source.get("patient_medical_records", []):
        import_record(row, files)
    for row in source.get("notifications", []):
        owner = Account.objects.get(pk=row["user_id"])
        notice = Notice.objects.create(
            legacy_id=row["id"], recipient=owner, body=row["message"], title=row["title"]
        )
        Notice.objects.filter(pk=notice.pk).update(created_at=row["created_at"])
        if row["is_read"]:
            NoticeRead.objects.create(account=owner, notice=notice)
    for row in source.get("portal_offers", []):
        audience = {"doctor": "doctor", "medical_center": "center"}[row["audience"]]
        item = Offer.objects.create(legacy_id=row["id"], audience=audience, body=row["body"])
        Offer.objects.filter(pk=item.pk).update(created_at=row["published_at"])


def membership(account_id, row):
    started, expires = row.get("subscription_started_at"), row.get("subscription_expires_at")
    if bool(started) != bool(expires):
        raise ValueError("Incomplete subscription dates require reconciliation")
    if started:

        def day(value):
            return datetime.fromisoformat(value).astimezone(ZoneInfo("Asia/Baghdad")).date()

        Membership.objects.create(account_id=account_id, starts=day(started), ends=day(expires))


def import_contacts_and_memberships(source, profiles):
    for row in profiles.values():
        if row.get("phone"):
            Contact.objects.create(account_id=row["id"], phone=row["phone"])
    for row in source["medical_centers"] + source["doctors"]:
        membership(row["profile_id"], row)
        if row.get("admin_is_active") is False or row.get("is_active") is False:
            Account.objects.filter(pk=row["profile_id"]).update(is_active=False)


def import_representatives(source):
    for row in source.get("rep_accounts", []):
        rep = Account.objects.get(pk=row["profile_id"], role="representative")
        RepresentativeProfile.objects.create(
            account=rep,
            employer_type=row["employer_type"],
            employer_name=row["employer_name"],
            status=row["status"],
        )
        if row["status"] != "approved":
            Account.objects.filter(pk=rep.pk).update(is_active=False)
        membership(rep.pk, row)
    slots = {}
    for key, row in indexed(source.get("rep_visit_slots", [])).items():
        doctor = Clinic.objects.get(legacy_id=row["doctor_id"], center__isnull=True).doctor
        slots[key] = RepSlot.objects.create(
            legacy_id=key,
            doctor=doctor,
            day=row["visit_date"],
            starts=row["start_time"],
            ends=row["end_time"],
            capacity=row["capacity"],
            is_open=row["is_open"],
        )
    for key, row in indexed(source.get("rep_appointments", [])).items():
        slot = slots[row["slot_id"]]
        if str(slot.doctor.clinic.legacy_id) != str(row["doctor_id"]):
            raise ValueError("Representative slot and doctor mismatch")
        rep = Account.objects.get(pk=row["rep_profile_id"], role="representative")
        visit_at = row.get("visit_at")
        entry = (
            datetime.fromisoformat(visit_at).astimezone(ZoneInfo("Asia/Baghdad")).time()
            if visit_at
            else None
        )
        RepVisit.objects.create(
            legacy_id=key,
            representative=rep,
            doctor=slot.doctor,
            slot=slot,
            day=slot.day,
            status=row["status"],
            entry_time=entry,
            notes=row.get("notes") or "",
        )


def import_home_services(source):
    providers = {}
    for key, row in indexed(source.get("home_service_providers", [])).items():
        kind = {
            ("laboratory", None): "lab",
            ("nurse", "male"): "nurse_male",
            ("nurse", "female"): "nurse_female",
        }[row["kind"], row.get("gender")]
        account = Account.objects.get(pk=row["account_id"], role="home_service_provider")
        providers[key] = HomeProvider.objects.create(account=account, kind=kind, legacy_id=key)
        if not row["approved"]:
            Account.objects.filter(pk=account.pk).update(is_active=False)
        membership(account.pk, row)
    locations = indexed(source.get("home_service_locations", []), "request_id")
    for key, row in indexed(source.get("home_service_requests", [])).items():
        loc = locations.pop(key, {})
        arrival = row.get("scheduled_at")
        if row.get("arrival_date") and row.get("arrival_time"):
            arrival = datetime.fromisoformat(
                f"{row['arrival_date']}T{row['arrival_time']}"
            ).replace(tzinfo=ZoneInfo("Asia/Baghdad"))
        HomeRequest.objects.create(
            legacy_id=key,
            patient=Account.objects.get(pk=row["patient_id"], role="patient"),
            provider=providers[row["provider_id"]],
            description=row["description"],
            status=row["status"],
            quoted_price=row.get("quoted_price"),
            contact_phone=row.get("contact_phone") or "",
            arrival=arrival,
            latitude=loc.get("latitude"),
            longitude=loc.get("longitude"),
            address=loc.get("address") or "",
        )
    if locations:
        raise ValueError("Orphan service location")


@transaction.atomic
def import_snapshot(source, files=None, *, require_local_doctor_photos=False):
    validate_snapshot(source)
    portraits = PortraitExport(
        source.get("doctor_photo_objects", []), files, required=require_local_doctor_photos
    )
    validate_attachment_keys(source)
    profiles, centers = import_accounts(source)
    from .legacy_catalog import import_catalog, import_related

    import_catalog(source)
    import_clinics_and_bookings(source, centers, portraits)
    portraits.verify_coverage()
    import_history(source)
    import_records_and_notices(source, files)
    import_contacts_and_memberships(source, profiles)
    import_representatives(source)
    import_home_services(source)
    import_related(source, centers)
    from .record_transfer import import_home_documents

    import_home_documents(source.get("home_document_objects", []), files)
