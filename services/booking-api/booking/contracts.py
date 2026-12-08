"""Domain input validation. No HTTP, database, or client-controlled identity."""

from dataclasses import dataclass
from datetime import date, datetime, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo
from typing import Literal, cast

Kind = Literal["doctor", "center"]
Action = Literal["confirm", "reject", "reschedule", "complete", "cancel"]
BAGHDAD = ZoneInfo("Asia/Baghdad")


def uuid_text(value: object) -> str:
    if not isinstance(value, str):
        raise ValueError("invalid id")
    return str(UUID(value))


def optional_text(value: object) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str) or len(value) > 1000:
        raise ValueError("invalid text")
    return value.strip() or None


@dataclass(frozen=True)
class BookingRequest:
    kind: Kind
    doctor_id: str
    center_id: str | None
    day: date
    notes: str | None

    @classmethod
    def parse(cls, data: dict, now: datetime | None = None) -> "BookingRequest":
        if set(data) - {"kind", "doctor_id", "center_id", "requested_date", "notes"}:
            raise ValueError("unknown input")
        kind = data["kind"]
        if kind not in ("doctor", "center"):
            raise ValueError("invalid kind")
        doctor = uuid_text(data["doctor_id"])
        center = uuid_text(data["center_id"]) if kind == "center" else None
        if kind == "doctor" and "center_id" in data:
            raise ValueError("unexpected center")
        raw = data["requested_date"]
        if not isinstance(raw, str):
            raise ValueError("invalid date")
        day = date.fromisoformat(raw)
        if raw != day.isoformat():
            raise ValueError("invalid date")
        today = (now or datetime.now(BAGHDAD)).astimezone(BAGHDAD).date()
        if day not in (today, today + timedelta(days=1)):
            raise ValueError("invalid day")
        return cls(cast(Kind, kind), doctor, center, day, optional_text(data.get("notes")))


@dataclass(frozen=True)
class BookingDecision:
    kind: Kind
    action: Action
    appointment_id: str
    appointment_at: str | None
    rejection_reason: str | None
    cancellation_reason: str | None = None

    @classmethod
    def parse(cls, data: dict, now: datetime | None = None) -> "BookingDecision":
        if set(data) - {
            "kind",
            "appointment_id",
            "action",
            "appointment_at",
            "rejection_reason",
            "cancellation_reason",
        }:
            raise ValueError("unknown input")
        kind, action = data["kind"], data["action"]
        if kind not in ("doctor", "center") or action not in (
            "confirm",
            "reject",
            "reschedule",
            "complete",
            "cancel",
        ):
            raise ValueError("invalid action")
        appointment = uuid_text(data["appointment_id"])
        at = data.get("appointment_at")
        reason = data.get("rejection_reason")
        if action in ("confirm", "reschedule"):
            if not isinstance(at, str):
                raise ValueError("invalid time")
            stamp = datetime.fromisoformat(at.replace("Z", "+00:00"))
            if stamp.tzinfo is None or stamp <= (now or datetime.now(BAGHDAD)):
                raise ValueError("invalid time")
            at = stamp.isoformat()
        elif at is not None:
            raise ValueError("unexpected time")
        if action == "reject":
            reason = optional_text(reason)
            if reason is None:
                raise ValueError("missing reason")
        elif reason is not None:
            raise ValueError("unexpected reason")
        cancellation_reason = optional_text(data.get("cancellation_reason"))
        if "cancellation_reason" in data and (action != "cancel" or cancellation_reason is None):
            raise ValueError("invalid cancellation reason")
        return cls(
            cast(Kind, kind), cast(Action, action), appointment, at, reason, cancellation_reason
        )
