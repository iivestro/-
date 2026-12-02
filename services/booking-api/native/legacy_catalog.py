"""Import the remaining public catalog, operational history and open conversations."""
from pathlib import Path
from django.core.files.uploadedfile import SimpleUploadedFile
from .chat_images import Upload
from .models import (Account, CenterAffiliation, CenterProfile, ChatImage, ChatMessage, Clinic,
                     Consent, EmergencyChat, Practice, RepPayment, ServicePrice, Specialty)


def import_catalog(source):
    for row in source.get("specialties", []):
        Specialty.objects.create(pk=row["id"], name_ar=row["name_ar"], name_en=row.get("name_en") or "",
                                 is_active=row["is_active"])
    for row in source.get("clinics", []):
        Practice.objects.create(pk=row["id"], name=row["name"], phone=row.get("phone") or "", city=row.get("city") or "",
            is_active=row["is_active"], address=row.get("address") or "", maps_url=row.get("maps_url") or "",
            latitude=row.get("latitude"), longitude=row.get("longitude"))
    for row in source["medical_centers"]:
        account = Account.objects.get(pk=row["profile_id"], role="medical_center")
        CenterProfile.objects.create(account=account, legacy_id=row["id"], name=row.get("name") or account.full_name,
            address=row.get("address") or "", city=row.get("city") or "", maps_url=row.get("maps_url") or "",
            image_url=row.get("image_url") or "")


def import_related(source, centers, files):
    for row in source.get("medical_center_doctors", []):
        CenterAffiliation.objects.create(legacy_id=row["id"], doctor=Clinic.objects.get(legacy_id=row["doctor_id"]),
                                         center_id=centers[row["center_id"]])
    for row in source.get("user_consents", []):
        Consent.objects.create(legacy_id=row["id"], account_id=row["user_id"], document=row["document"],
                               version=row["version"], accepted_at=row["accepted_at"])
    for row in source.get("service_subscription_prices", []):
        ServicePrice.objects.create(service=row["service"], monthly_fee=row["monthly_fee"],duration_days=row["duration_days"])
    for row in source.get("rep_subscription_payments", []):
        RepPayment.objects.create(legacy_id=row["id"], representative=Account.objects.get(pk=row["profile_id"],role="representative"),
            amount=row["amount"], period_days=row["period_days"], paid_at=row["paid_at"], expires_at=row["expires_at"],
            recorded_by_id=row.get("recorded_by"))
    for row in source.get("emergency_doctor_accounts", []):
        doctor = Account.objects.get(pk=row["profile_id"], role="emergency_doctor")
        if not row["is_active"]:
            Account.objects.filter(pk=doctor.pk).update(is_active=False)
    chats = {}
    for row in source.get("emergency_chats", []):
        # Ended chats are deleted under the active service's retention rule.
        if row["status"] != "open":
            raise ValueError("Closed emergency chat requires retention reconciliation")
        chats[row["id"]] = EmergencyChat.objects.create(legacy_id=row["id"], visitor_name=row["visitor_name"],
                                                         visitor_digest=row["access_token_hash"])
        EmergencyChat.objects.filter(pk=chats[row["id"]].pk).update(created_at=row["created_at"])
    for row in source.get("emergency_chat_messages", []):
        msg = ChatMessage.objects.create(legacy_id=row["id"], chat=chats[row["chat_id"]], sender_type=row["sender_type"],
                                         sender_name=row["sender_name"], body=row["message"])
        ChatMessage.objects.filter(pk=msg.pk).update(created_at=row["created_at"])
        if row.get("attachment_path"):
            parts = row["attachment_path"].split("/")
            if not files or len(parts) != 3 or parts[:2] != [row["chat_id"],"visitor"] or parts[-1] in ("",".",".."):
                raise ValueError("Malformed emergency attachment path")
            root = (Path(files)/"emergency-chat-attachments").resolve(strict=True)
            path = root.joinpath(*parts).resolve(strict=True)
            if not path.is_relative_to(root/parts[0]) or path.stat().st_size > 5*1024**2:
                raise ValueError("Invalid emergency attachment")
            form = Upload(data={"image":SimpleUploadedFile(path.name,path.read_bytes())})
            form.is_valid(raise_exception=True)
            mime, data = form.validated_data["image"]
            if mime != row["attachment_mime"]:
                raise ValueError("Emergency attachment MIME mismatch")
            ChatImage.objects.create(message=msg, mime=mime, content=data)
