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
def import_snapshot(source):
    expected = {"auth.users", "profiles", "medical_centers", "doctors", "center_doctors", "appointments",
                "center_appointments", "doctor_schedules", "center_doctor_schedules", "patient_medical_history"}
    if set(source) != expected:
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
            mapped[key] = Clinic.objects.create(doctor_id=uid, center_id=center, daily_limit=next(iter(limits), 2147483647))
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
