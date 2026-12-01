"""Independent synthetic booking domain; no Supabase calls or credentials."""
from datetime import datetime
from django.db import transaction, IntegrityError
from django.utils import timezone
from booking.contracts import BAGHDAD, BookingRequest, BookingDecision
from .models import Account, Appointment, BookingTarget, BookingDay

ACTIVE = ("pending", "confirmed")
COUNTS = ("pending", "confirmed", "completed")


class BookingError(Exception):
    def __init__(self, status, code):
        self.status, self.code = status, code


def serialize(row):
    return {
        "id": str(row.pk), "doctor_id": str(row.target_id),
        "kind": "center" if row.target.center_id else "doctor",
        "center_id": str(row.target.center_id) if row.target.center_id else None,
        "requested_date": row.day.isoformat(),
        "appointment_at": row.arrival_at.isoformat() if row.arrival_at else None,
        "status": row.status,
    }


def verify_target(target):
    doctor = target.doctor
    center = target.center
    if (not target.active or target.subscription_expires_at <= timezone.now()
        or doctor.role != Account.Role.DOCTOR or not doctor.approved
        or (center is not None and (center.role != Account.Role.CENTER or not center.approved))):
        raise BookingError(409, "provider_unavailable")


def locked_target(target_id):
    # All writes to a target serialize on its row on PostgreSQL.
    # SQLite tests only validate serial semantics, not PostgreSQL row-lock behavior.
    target = BookingTarget.objects.select_for_update().filter(pk=target_id).first()
    if target is None:
        raise BookingError(404, "not_found")
    return target


def matches_kind(target, kind):
    return bool(target.center_id) == (kind == "center")


def availability(target, day, arrival=None, excluding=None):
    verify_target(target)
    schedule = BookingDay.objects.filter(target=target, day=day, active=True).first()
    if schedule is None or day < timezone.localdate():
        raise BookingError(409, "schedule_unavailable")
    if arrival is not None:
        clock = arrival.astimezone(BAGHDAD).time()
        if not schedule.opens_at <= clock < schedule.closes_at:
            raise BookingError(409, "outside_schedule")
    rows = Appointment.objects.filter(target=target, day=day, status__in=COUNTS)
    if excluding is not None:
        rows = rows.exclude(pk=excluding)
    if schedule.capacity is not None and rows.count() >= schedule.capacity:
        raise BookingError(409, "daily_capacity")


@transaction.atomic
def create(account, data):
    if account.role != Account.Role.PATIENT or not account.approved:
        raise BookingError(403, "forbidden")
    request = BookingRequest.parse(data)
    target = locked_target(request.doctor_id)
    if not matches_kind(target, request.kind) or (request.center_id and request.center_id != str(target.center_id)):
        raise BookingError(404, "not_found")
    if Appointment.objects.filter(patient=account, target=target, day=request.day, status__in=ACTIVE).exists():
        raise BookingError(409, "duplicate_booking")
    availability(target, request.day)
    row = Appointment.objects.create(patient=account, target=target, day=request.day, notes=request.notes or "")
    return serialize(row)


@transaction.atomic
def decide(account, data):
    action = data.get("action")
    if not account.approved or (action == "cancel" and account.role != Account.Role.PATIENT) or (action != "cancel" and account.role not in (Account.Role.DOCTOR, Account.Role.CENTER)):
        raise BookingError(403, "forbidden")
    request = BookingDecision.parse(data)
    # Resolve only the identifier before locking; all writers acquire target first.
    target_id = Appointment.objects.filter(pk=request.appointment_id).values_list("target_id", flat=True).first()
    if target_id is None:
        raise BookingError(404, "not_found")
    target = locked_target(target_id)
    row = Appointment.objects.select_for_update().filter(pk=request.appointment_id, target=target).first()
    if row is None or not matches_kind(target, request.kind):
        raise BookingError(404, "not_found")
    if action == "cancel":
        permitted = row.patient_id == account.pk
    else:
        permitted = (account.role == Account.Role.DOCTOR and target.doctor_id == account.pk) or (account.role == Account.Role.CENTER and target.center_id == account.pk)
    if not permitted:
        raise BookingError(404, "not_found")
    transitions = {
        "confirm": ("pending",), "reschedule": ("confirmed",),
        "reject": ("pending",), "cancel": ACTIVE, "complete": ("confirmed",),
    }
    if row.status not in transitions[action]:
        raise BookingError(409, "invalid_transition")
    if action in ("confirm", "reschedule"):
        arrival = datetime.fromisoformat(request.appointment_at)
        day = arrival.astimezone(BAGHDAD).date()
        availability(target, day, arrival, excluding=row.pk)
        if Appointment.objects.filter(patient=row.patient, target=target, day=day, status__in=ACTIVE).exclude(pk=row.pk).exists():
            raise BookingError(409, "duplicate_booking")
        if Appointment.objects.filter(target=target, arrival_at=arrival, status__in=ACTIVE).exclude(pk=row.pk).exists():
            raise BookingError(409, "arrival_taken")
        row.day, row.arrival_at, row.status = day, arrival, "confirmed"
    elif action == "complete":
        if row.arrival_at is None or row.arrival_at > timezone.now():
            raise BookingError(409, "arrival_not_reached")
        row.status = "completed"
    else:
        row.status = {"reject": "rejected", "cancel": "cancelled"}[action]
        if action == "reject":
            row.rejection_reason = request.rejection_reason
    row.save(update_fields=["day", "arrival_at", "status", "rejection_reason", "updated_at"])
    # Attach locked target rather than another lookup.
    row.target = target
    return serialize(row)


def list_owned(account, page):
    if type(page) is not int or not 0 <= page <= 10000:
        raise ValueError("invalid page")
    rows = Appointment.objects.select_related("target").order_by("-created_at", "id")
    if account.role == Account.Role.PATIENT:
        rows = rows.filter(patient=account)
    elif account.role == Account.Role.DOCTOR:
        rows = rows.filter(target__doctor=account)
    elif account.role == Account.Role.CENTER:
        rows = rows.filter(target__center=account)
    else:
        raise BookingError(403, "forbidden")
    batch = list(rows[page * 50:page * 50 + 51])
    return {"rows": [serialize(row) for row in batch[:50]], "hasMore": len(batch) > 50}
