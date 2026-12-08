import json
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from django.test import SimpleTestCase
from .upstream import ApiError

UID = "12345678-1234-1234-1234-123456789abc"
ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
AUTH = {"HTTP_AUTHORIZATION": "Bearer a.b.c"}


class ClinicalServiceTests(SimpleTestCase):
    def call(self, path, data, role, result=None, error=None):
        with (
            patch("booking.views.upstream.authenticate", return_value=(UID, role)),
            patch(
                "booking.clinical_services.upstream.request", return_value=result, side_effect=error
            ) as req,
        ):
            r = self.client.post(path, json.dumps(data), content_type="application/json", **AUTH)
            return r, req

    def test_representative_operations(self):
        for action, payload, role, result in [
            ("book_rep_visit", {"p_slot_id": ID, "p_notes": " note "}, "representative", ID),
            (
                "doctor_create_rep_visit_slot",
                {"p_start_time": "09:00", "p_end_time": "10:00", "p_capacity": 5},
                "doctor",
                ID,
            ),
            ("doctor_rep_appointment_details_v2", {}, "doctor", []),
            (
                "doctor_update_rep_appointment",
                {
                    "p_appointment_id": ID,
                    "p_new_status": "approved",
                    "p_visit_at": (datetime.now(timezone.utc) + timedelta(hours=1)).isoformat(),
                },
                "doctor",
                True,
            ),
        ]:
            with self.subTest(action=action):
                r, req = self.call(
                    "/v1/representatives", {"action": action, "data": payload}, role, result
                )
                self.assertEqual(r.status_code, 200)
                self.assertEqual(r.json(), {"success": True, "data": result})
                self.assertEqual(
                    req.call_args.args[:3], ("a.b.c", "/rest/v1/rpc/" + action, "POST")
                )

    def test_invalid_representative_and_role(self):
        for action, payload, role, status in [
            ("book_rep_visit", {"p_slot_id": ID, "p_notes": None}, "patient", 403),
            ("book_rep_visit", {"p_slot_id": "invalid", "p_notes": None}, "representative", 400),
            (
                "doctor_create_rep_visit_slot",
                {"p_start_time": "09:00", "p_end_time": "08:00", "p_capacity": 5},
                "doctor",
                400,
            ),
            (
                "doctor_create_rep_visit_slot",
                {"p_start_time": "09:00", "p_end_time": "10:00", "p_capacity": True},
                "doctor",
                400,
            ),
            (
                "doctor_update_rep_appointment",
                {"p_appointment_id": ID, "p_new_status": "approved", "p_visit_at": None},
                "doctor",
                400,
            ),
            ("doctor_rep_appointment_details_v2", {}, "representative", 403),
            ("admin_get_profile_phones", {}, "admin", 400),
        ]:
            r, req = self.call("/v1/representatives", {"action": action, "data": payload}, role)
            self.assertEqual(r.status_code, status)
            req.assert_not_called()

    def test_history_read(self):
        r, req = self.call(
            "/v1/medical/history",
            {"action": "read"},
            "patient",
            [{"chronic_conditions": "synthetic"}],
        )
        self.assertEqual(r.status_code, 200)
        self.assertTrue(req.call_args.args[1].endswith("patient_id=eq." + UID))
        self.assertEqual(r["Cache-Control"], "no-store")

    def test_history_save(self):
        r, req = self.call(
            "/v1/medical/history",
            {"action": "save", "chronic_conditions": " test ", "current_complaints": ""},
            "patient",
        )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(req.call_args.args[3]["patient_id"], UID)
        self.assertEqual(req.call_args.args[3]["chronic_conditions"], "test")
        self.assertEqual(
            req.call_args.kwargs["prefer"], "resolution=merge-duplicates,return=minimal"
        )

    def test_history_rejects_forged_identity(self):
        for role, data, status in [
            ("doctor", {"action": "read"}, 403),
            ("patient", {"action": "read", "patient_id": ID}, 400),
            (
                "patient",
                {"action": "save", "chronic_conditions": "x" * 8001, "current_complaints": ""},
                400,
            ),
        ]:
            r, req = self.call("/v1/medical/history", data, role)
            self.assertEqual(r.status_code, status)
            req.assert_not_called()

    def test_metadata_page_and_ownership(self):
        rows = [{"id": ID, "file_path": UID + "/synthetic.pdf"}] * 51
        r, req = self.call("/v1/medical/records", {"page": 1}, "patient", rows)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(len(r.json()["data"]["rows"]), 50)
        self.assertTrue(r.json()["data"]["hasMore"])
        self.assertIn("offset=50", req.call_args.args[1])
        r, _ = self.call(
            "/v1/medical/records", {"page": 0}, "patient", [{"file_path": ID + "/other.pdf"}]
        )
        self.assertEqual(r.status_code, 503)

    def test_emergency_operations(self):
        for data, result in [
            ({"action": "doctor_list"}, {"chats": []}),
            ({"action": "doctor_get", "chat_id": ID}, {"chat": {}, "messages": []}),
            ({"action": "doctor_send", "chat_id": ID, "message": " synthetic "}, {"success": True}),
            ({"action": "doctor_close", "chat_id": ID}, {"success": True}),
        ]:
            r, req = self.call("/v1/emergency/doctor", data, "emergency_doctor", result)
            self.assertEqual(r.status_code, 200)
            self.assertEqual(
                req.call_args.args[:3], ("a.b.c", "/functions/v1/emergency-chat", "POST")
            )

    def test_emergency_invalid_role_and_action(self):
        for role, data, status in [
            ("patient", {"action": "doctor_list"}, 403),
            ("doctor", {"action": "doctor_list"}, 403),
            ("emergency_doctor", {"action": "visitor_get", "chat_id": ID}, 400),
            ("emergency_doctor", {"action": "doctor_send", "chat_id": ID, "message": ""}, 400),
            ("emergency_doctor", {"action": "doctor_close", "chat_id": "invalid"}, 400),
        ]:
            r, req = self.call("/v1/emergency/doctor", data, role)
            self.assertEqual(r.status_code, status)
            req.assert_not_called()

    def test_ambiguous_write_not_retried(self):
        r, req = self.call(
            "/v1/emergency/doctor",
            {"action": "doctor_send", "chat_id": ID, "message": "synthetic"},
            "emergency_doctor",
            error=ApiError(503, "upstream_unavailable"),
        )
        self.assertEqual(r.status_code, 503)
        req.assert_called_once()

    def test_small_limit_preserved(self):
        r, req = self.call(
            "/v1/representatives",
            {"action": "book_rep_visit", "data": {"p_notes": "x" * 9000}},
            "representative",
        )
        self.assertEqual(r.status_code, 413)
        req.assert_not_called()
