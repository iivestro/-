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
