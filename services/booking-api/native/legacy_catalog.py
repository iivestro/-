"""Import supported catalog and operational history only."""

from .models import (
    Account,
    CenterAffiliation,
    CenterProfile,
    Clinic,
    Consent,
    Practice,
    RepPayment,
    ServicePrice,
    Specialty,
)


def import_catalog(source):
    for row in source.get("specialties", []):
        Specialty.objects.create(
            pk=row["id"],
            name_ar=row["name_ar"],
            name_en=row.get("name_en") or "",
            is_active=row["is_active"],
        )
    for row in source.get("clinics", []):
        Practice.objects.create(
            pk=row["id"],
            name=row["name"],
            phone=row.get("phone") or "",
            city=row.get("city") or "",
            is_active=row["is_active"],
            address=row.get("address") or "",
            maps_url=row.get("maps_url") or "",
            latitude=row.get("latitude"),
            longitude=row.get("longitude"),
        )
    for row in source["medical_centers"]:
        account = Account.objects.get(pk=row["profile_id"], role="medical_center")
        CenterProfile.objects.create(
            account=account,
            legacy_id=row["id"],
            name=row.get("name") or account.full_name,
            address=row.get("address") or "",
            city=row.get("city") or "",
            maps_url=row.get("maps_url") or "",
            image_url=row.get("image_url") or "",
        )


def import_related(source, centers):
    for row in source.get("medical_center_doctors", []):
        CenterAffiliation.objects.create(
            legacy_id=row["id"],
            doctor=Clinic.objects.get(legacy_id=row["doctor_id"]),
            center_id=centers[row["center_id"]],
        )
    for row in source.get("user_consents", []):
        Consent.objects.create(
            legacy_id=row["id"],
            account_id=row["user_id"],
            document=row["document"],
            version=row["version"],
            accepted_at=row["accepted_at"],
        )
    for row in source.get("service_subscription_prices", []):
        ServicePrice.objects.create(
            service=row["service"],
            monthly_fee=row["monthly_fee"],
            duration_days=row["duration_days"],
        )
    for row in source.get("rep_subscription_payments", []):
        RepPayment.objects.create(
            legacy_id=row["id"],
            representative=Account.objects.get(pk=row["profile_id"], role="representative"),
            amount=row["amount"],
            period_days=row["period_days"],
            paid_at=row["paid_at"],
            expires_at=row["expires_at"],
            recorded_by_id=row.get("recorded_by"),
        )
