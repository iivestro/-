from copy import deepcopy
import json
from tempfile import NamedTemporaryFile
from uuid import uuid4
import bcrypt
from django.contrib.auth import authenticate
from django.core.management import call_command
from django.db import IntegrityError
from django.test import TestCase
from .models import Account, Appointment, History
from .transfer import import_snapshot


def fixture():
    patient, doctor, doctor_id = (str(uuid4()) for _ in range(3))
    hashed = bcrypt.hashpw(b"old-password", bcrypt.gensalt(rounds=4)).decode()
    source = {table: [] for table in ["center_doctors", "medical_centers", "center_appointments",
                                      "doctor_schedules", "center_doctor_schedules"]}
    source["auth.users"] = [{"id": uid, "email": f"{uid}@example.invalid", "encrypted_password": hashed,
                             "email_confirmed_at": "2026-01-01T00:00:00Z"} for uid in (patient, doctor)]
    source["profiles"] = [{"id": patient, "role": "patient", "full_name": "مراجع تجريبي", "age": 25,
                           "phone": "07700000001", "approval_status": "approved"},
                          {"id": doctor, "role": "doctor", "full_name": "Test Doctor", "approval_status": "approved"}]
    source["doctors"] = [{"id": doctor_id, "profile_id": doctor, "is_active": True}]
    source["appointments"] = [{"id": str(uuid4()), "doctor_id": doctor_id, "patient_id": patient,
                               "requested_date": "2026-12-02", "status": "approved",
                               "appointment_at": "2026-12-02T12:00:00+03:00"}]
    source["patient_medical_history"] = [{"patient_id": patient, "chronic_conditions": "fixture",
                                          "current_complaints": "", "updated_at": "2026-10-11T12:00:00Z"}]
    return source


class TransferTests(TestCase):
    def test_preserves_password_ownership_dates_and_status(self):
        source = fixture()
        import_snapshot(source)
        row = Appointment.objects.get()
        patient = authenticate(username="مراجع تجريبي", password="old-password")
        self.assertEqual(str(patient.pk), source["profiles"][0]["id"])
        self.assertEqual(row.patient_id, patient.pk)
        self.assertEqual(str(row.clinic_id), source["profiles"][1]["id"])
        self.assertEqual(str(row.pk), source["appointments"][0]["id"])
        self.assertEqual(row.status, "confirmed")
        self.assertTrue(Account.objects.get(pk=patient.pk).password.startswith("pbkdf2_sha256$"))
        self.assertEqual(History.objects.get(patient=patient).updated_at.date().isoformat(), "2026-10-11")
        with self.assertRaises(ValueError):
            import_snapshot(source)

    def test_broken_link_rolls_back_and_unknown_tables_fail(self):
        source = fixture()
        source["appointments"][0]["doctor_id"] = str(uuid4())
        with self.assertRaises(KeyError):
            import_snapshot(source)
        self.assertFalse(Account.objects.exists())
        with self.assertRaises(ValueError):
            import_snapshot({**source, "unmapped": []})

    def test_suspended_and_ambiguous_names(self):
        source = fixture()
        original = source["profiles"][0]
        uid = str(uuid4())
        source["auth.users"].append({**source["auth.users"][0], "id": uid})
        source["profiles"].append({**original, "id": uid, "phone": "07700000002"})
        source["profiles"][1]["approval_status"] = "suspended"
        import_snapshot(source)
        self.assertIsNone(authenticate(username=original["full_name"], password="old-password"))
        self.assertIsNone(authenticate(username=source["auth.users"][1]["email"], password="old-password"))

    def test_command_always_rolls_back(self):
        with NamedTemporaryFile(mode="w") as output:
            json.dump(fixture(), output)
            output.flush()
            call_command("rehearse_transfer", output.name)
        self.assertEqual(Account.objects.count(), 0)

    def test_center_home_rep_notifications_and_medical_file_transfer(self):
        from hashlib import sha256
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from django.test import Client
        from .models import Delivery, HomeRequest, NoticeRead, Offer, RepVisit
        from .record_transfer import rehearsal_bucket
        source = fixture()
        patient, doctor = [a["id"] for a in source["profiles"]]
        def account(role):
            uid = str(uuid4())
            source["auth.users"].append({**source["auth.users"][1], "id": uid, "email": f"{uid}@example.invalid"})
            source["profiles"].append({"id":uid, "role":role, "full_name":"Fixture", "approval_status":"approved"})
            return uid
        center, assigned, lab, rep = [account(r) for r in ("medical_center","doctor","home_service_provider","representative")]
        center_id, clinician, provider, slot, request_id, record = [str(uuid4()) for _ in range(6)]
        source["medical_centers"] = [{"id":center_id, "profile_id":center, "is_active":True}]
        source["center_doctors"] = [{"id":clinician, "profile_id":assigned, "center_id":center_id, "is_active":True}]
        source["center_appointments"] = [{"id":str(uuid4()), "patient_id":patient, "center_id":center_id,
                  "center_doctor_id":clinician, "requested_date":"2026-12-02", "status":"pending"}]
        source["rep_accounts"] = [{"profile_id":rep, "employer_type":"company", "employer_name":"Fixture", "status":"approved"}]
        original_doctor = source["doctors"][0]["id"]
        source["rep_visit_slots"] = [{"id":slot, "doctor_id":original_doctor, "visit_date":"2026-12-02",
                        "start_time":"08:00", "end_time":"12:00", "capacity":2, "is_open":False}]
        source["rep_appointments"] = [{"id":str(uuid4()), "doctor_id":original_doctor, "slot_id":slot,
                      "rep_profile_id":rep, "status":"approved", "visit_at":"2026-12-02T06:30:00Z"}]
        source["home_service_providers"] = [{"id":provider, "account_id":lab, "kind":"laboratory", "approved":True}]
        source["home_service_requests"] = [{"id":request_id,"patient_id":patient,"provider_id":provider,
                             "description":"Fixture test","status":"confirmed","quoted_price":3000}]
        source["home_service_locations"] = [{"request_id":request_id,"latitude":32,"longitude":44,"address":"Fixture"}]
        now = "2026-12-02T08:00:00Z"
        source["notifications"] = [{"id":123,"user_id":patient,"title":"Fixture","message":"Synthetic",
                                    "created_at":now,"is_read":True}]
        source["portal_offers"] = [{"id":str(uuid4()),"audience":"medical_center","body":"Sample","published_at":now}]
        data = b"%PDF-1.4\nsynthetic report\n%%EOF"
        key = f"{patient}/original.pdf"
        source["patient_medical_records"] = [{"id":record, "patient_id":patient, "title":"Fixture", "file_name":"report.pdf",
            "file_path":key, "file_size":len(data), "mime_type":"application/pdf", "record_date":"2026-12-01",
            "created_at":now, "sha256":sha256(data).hexdigest()}]
        with TemporaryDirectory() as tmp, rehearsal_bucket():
            path = Path(tmp)/key
            path.parent.mkdir()
            path.write_bytes(data)
            import_snapshot(source, tmp)
            self.assertEqual(str(HomeRequest.objects.get().provider_id), lab)
            self.assertEqual(RepVisit.objects.get().entry_time.isoformat(), "09:30:00")
            self.assertTrue(NoticeRead.objects.filter(notice_id=123, account_id=patient).exists())
            self.assertEqual(Offer.objects.get().audience, "center")
            self.assertFalse(Delivery.objects.exists())
            client = Client()
            for uid in [doctor, assigned]:
                client.force_login(Account.objects.get(pk=uid))
                path = f"/v2/clinical/patients/{patient}/records"
                metadata = client.get(path).json()["results"][0]
                self.assertEqual(metadata["record_date"], "2026-12-01")
                self.assertEqual(metadata["file_size"], len(data))
                self.assertEqual(b"".join(client.get(path+"/"+record).streaming_content), data)
            client.force_login(Account.objects.get(pk=rep))
            self.assertEqual(client.get(path+"/"+record).status_code, 404)

    def test_corrupt_record_prevents_import(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from .record_transfer import rehearsal_bucket
        source = fixture()
        patient = source["profiles"][0]["id"]
        row = {"id":str(uuid4()),"patient_id":patient,"file_path":f"{patient}/report.pdf","file_name":"report.pdf",
               "title":"Fixture","record_date":"2026-12-02","created_at":"2026-12-02T08:00:00Z",
               "file_size":3,"mime_type":"application/pdf","sha256":"0"*64}
        source["patient_medical_records"] = [row]
        with TemporaryDirectory() as tmp, rehearsal_bucket():
            file = Path(tmp)/row["file_path"]
            file.parent.mkdir()
            file.write_bytes(b"pdf")
            with self.assertRaisesRegex(ValueError,"digest mismatch"):
                import_snapshot(source, tmp)
            self.assertFalse(Account.objects.exists())
