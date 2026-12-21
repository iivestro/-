from secrets import token_urlsafe
from io import BytesIO
from unittest.mock import patch

from PIL import Image
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core import mail
from django.core.cache import cache
from django.test import Client, TestCase, override_settings

from .models import Account, CenterPortrait, CenterProfile, Clinic, DoctorPortrait, Membership, Practice, Specialty

_FIXTURE_CREDENTIAL_1 = "FixtureA1!" + token_urlsafe(24)
_FIXTURE_CREDENTIAL_2 = "FixtureA1!" + token_urlsafe(24)
_FIXTURE_CREDENTIAL_3 = "FixtureA1!" + token_urlsafe(24)
_FIXTURE_CREDENTIAL_4 = "FixtureA1!" + token_urlsafe(24)


class AdminAccountsPortalTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.admin = Account.objects.create_user("synthetic-admin", role="admin")
        cls.patient = Account.objects.create_user("synthetic-patient")
        cls.center = Account.objects.create_user("synthetic-center", role="medical_center")

    def setUp(self):
        cache.clear()
        self.client = Client(enforce_csrf_checks=True)

    def post_form(self, path, **fields):
        self.client.get(path, secure=True)
        return self.client.post(path, {"csrfmiddlewaretoken": self.client.cookies["csrftoken"].value, **fields},
                                secure=True, HTTP_ORIGIN="https://testserver")

    def test_accounts_listing_allows_get_and_restricts_mutations(self):
        path = "/portal/admin/accounts"
        self.assertEqual(self.client.get(path, secure=True).status_code, 403)
        self.client.force_login(self.patient)
        self.assertEqual(self.client.get(path, secure=True).status_code, 403)
        self.client.force_login(self.admin)
        response = self.client.get(path, secure=True)
        self.assertEqual(response.status_code, 200)
        self.assertIn("no-store", response["Cache-Control"])
        self.assertNotContains(response, 'id="create-account"')
        self.client.get(path+"?role=center_doctor",secure=True)
        csrf_headers = {
            "HTTP_X_CSRFTOKEN": self.client.cookies["csrftoken"].value,
            "HTTP_ORIGIN": "https://testserver",
        }
        self.assertEqual(self.client.put(path, secure=True, **csrf_headers).status_code, 405)
        self.assertEqual(self.client.delete(path, secure=True, **csrf_headers).status_code, 405)
        self.assertEqual(self.client.post(path, secure=True).status_code, 403)

    def test_admin_invites_center_doctor_and_recipient_activates(self):
        self.client.force_login(self.admin)
        self.assertContains(self.client.get("/admin.html"), "/portal/admin/accounts")
        with self.captureOnCommitCallbacks(execute=True):
            response = self.post_form("/portal/admin/accounts?role=center_doctor", role="center_doctor",
                                      center=str(self.center.pk), email="synthetic-doctor@stage.invalid",
                                      full_name="Synthetic Doctor", governorate="Najaf", specialty_name="طب الأطفال")
        self.assertEqual(response.status_code, 302)
        doctor = Account.objects.get(username="synthetic-doctor@stage.invalid")
        self.assertFalse(doctor.is_active)
        self.assertEqual(doctor.clinic.center_id, self.center.pk)
        self.assertEqual(doctor.clinic.specialty_name, "طب الأطفال")
        message = mail.outbox[-1]
        self.assertEqual(message.to, [doctor.email])
        self.assertIn(f"/portal/activate?account={doctor.pk}", message.body)
        token = message.body.strip().split()[-1]
        self.client.logout()
        password = _FIXTURE_CREDENTIAL_1
        result = self.post_form("/portal/activate", account_id=doctor.pk, token=token,
                                password=password, confirmation=password)
        self.assertEqual(result.status_code, 302)
        doctor.refresh_from_db()
        self.assertTrue(doctor.is_active)
        self.assertTrue(doctor.check_password(password))
        self.assertEqual(self.post_form("/portal/activate", account_id=doctor.pk, token=token,
                                        password=password, confirmation=password).status_code, 400)

    def test_admin_edits_center_directory_listing(self):
        path = f"/portal/admin/center-profile/{self.center.pk}"
        draft = {"name": "مركز حاضر التجريبي", "city": "النجف", "address": "عنوان تجريبي",
                 "maps_url": "https://maps.example.invalid/najaf"}
        self.client.force_login(self.patient)
        self.client.get("/", secure=True)
        self.assertEqual(self.post_form(path, **draft).status_code, 403)
        self.assertEqual(self.client.get("/v2/catalog/centers").json()["results"], [])
        self.client.force_login(self.admin)
        self.assertContains(self.client.get("/portal/admin/accounts?role=medical_center"), path)
        self.assertEqual(self.client.post(path, draft, secure=True).status_code, 403)
        self.assertEqual(self.post_form(path, **{**draft, "maps_url": "http://maps.example.invalid"}).status_code, 400)
        self.assertFalse(CenterProfile.objects.exists())
        self.assertEqual(self.post_form(path, **draft).status_code, 302)
        self.assertContains(self.client.get(path), "تم حفظ بيانات المركز.")
        self.assertEqual(self.post_form(path, **{**draft, "address": "عنوان محدّث"}).status_code, 302)
        self.assertEqual(CenterProfile.objects.count(), 1)

        self.client.force_login(self.patient)
        self.assertContains(self.client.get("/portal/centers"), "عنوان محدّث")
        rows = self.client.get("/v2/catalog/centers", {"q": draft["name"]}).json()["results"]
        self.assertEqual(rows, [{**draft, "account_id": str(self.center.pk), "address": "عنوان محدّث",
                                 "image_url": "", "latitude": None, "longitude": None}])
        self.client.force_login(self.admin)
        self.assertEqual(self.post_form(path, **draft, latitude=91, longitude=44.3).status_code, 400)
        self.assertEqual(self.post_form(path, **draft, latitude=32.0).status_code, 400)
        self.assertEqual(self.post_form(path, **{**draft, "address": "عنوان محدّث"}, latitude=32.0, longitude=44.3).status_code, 302)
        self.client.force_login(self.patient)
        rows = self.client.get("/v2/catalog/centers", {"q": draft["name"]}).json()["results"]
        self.assertEqual(rows, [{**draft, "account_id": str(self.center.pk), "address": "عنوان محدّث",
                                 "image_url": "", "latitude": 32.0, "longitude": 44.3}])
        near = self.client.post("/v2/providers/nearby?kind=centers", {"latitude": 32.0, "longitude": 44.3},
                                content_type="application/json", secure=True,
                                HTTP_X_CSRFTOKEN=self.client.cookies["csrftoken"].value,
                                HTTP_ORIGIN="https://testserver")
        self.assertEqual(near.status_code, 200)
        self.assertEqual(len(near.json()), 1)
        self.assertEqual(near.json()[0]["account_id"], str(self.center.pk))
        self.assertAlmostEqual(near.json()[0]["distance_km"], 0, places=3)
        self.center.is_active = False
        self.center.save(update_fields=["is_active"])
        self.assertEqual(self.client.get("/v2/catalog/centers").json()["results"], [])

    def test_clinical_directory_can_be_managed_from_a_clean_database(self):
        admin = self.admin
        doctor = Account.objects.create_user("listed-doctor", role="doctor", full_name="Listed Doctor")
        center_doctor = Account.objects.create_user("center-doctor", role="center_doctor", full_name="Center Doctor")
        shared = Practice.objects.create(name="Shared clinic", address="Original address", latitude=32, longitude=44)
        Clinic.objects.create(doctor=doctor, daily_limit=5, practice=shared)
        Clinic.objects.create(doctor=center_doctor, center=self.center, daily_limit=3, practice=shared)
        path = f"/portal/admin/clinic-profile/{doctor.pk}"
        self.client.force_login(self.patient)
        self.assertEqual(self.client.get(path).status_code, 403)
        self.assertEqual(self.client.get("/portal/admin/specialties").status_code, 404)
        self.client.force_login(admin)
        self.assertContains(self.client.get("/portal/admin/accounts?role=doctor"), path)
        self.assertEqual(self.client.get("/portal/admin/specialties").status_code, 404)
        self.assertFalse(Specialty.objects.exists())
        fields = {"specialty_name": "طب الأسرة", "qualification": "Board", "experience_years": 8,
                  "consultation_fee": "12000.00", "bio":"<b>Profile</b>", "name": "HADER Clinic",
                  "address": "New address", "city": "Najaf", "phone": "07700000111",
                  "maps_url": "https://maps.example.invalid/location"}
        self.assertEqual(self.client.post(path, fields, secure=True).status_code, 403)
        self.assertEqual(self.post_form(path, **{**fields, "consultation_fee": "-1"}).status_code, 400)
        self.assertEqual(self.post_form(path, **fields).status_code, 302)
        self.assertContains(self.client.get(path), "تم حفظ بيانات الطبيب والعيادة.")
        self.assertEqual(self.post_form(path, **fields).status_code, 302)
        self.assertEqual(Practice.objects.count(), 2)
        self.assertEqual(Clinic.objects.get(doctor=center_doctor).practice_id, shared.pk)
        shared.refresh_from_db()
        self.assertEqual(shared.address, "Original address")
        self.assertEqual(Clinic.objects.get(doctor=doctor).practice.latitude, 32)
        self.assertEqual(self.post_form(f"/portal/admin/clinic-profile/{center_doctor.pk}", **fields).status_code, 302)

        self.client.force_login(self.patient)
        listed = self.client.get("/portal/doctors?q=Listed").content.decode()
        self.assertIn("طب الأسرة", listed)
        self.assertIn("New address", listed)
        self.assertIn("&lt;b&gt;Profile&lt;/b&gt;", listed)
        catalog = self.client.get("/v2/catalog/doctors", {"center": self.center.pk}).json()["results"]
        self.assertEqual([row["doctor_id"] for row in catalog], [str(center_doctor.pk)])
        self.assertEqual(catalog[0]["specialty_name"], "طب الأسرة")
        self.assertFalse(Specialty.objects.exists())
        self.assertEqual(self.client.get("/v2/catalog/specialties").json()["results"], [])
        self.assertContains(self.client.get("/portal/doctors?q=Listed"), "طب الأسرة")

    def test_admin_subscription_edit_and_nonadmin_access_rejected(self):
        path = f"/portal/admin/membership/{self.center.pk}"
        self.client.force_login(self.patient)
        self.client.get("/", secure=True)
        self.assertEqual(self.client.get("/portal/admin/accounts").status_code, 403)
        self.assertEqual(self.post_form(path, starts="2026-12-01", ends="2026-12-20").status_code, 403)
        self.assertFalse(Membership.objects.exists())
        self.client.force_login(self.admin)
        self.assertEqual(self.post_form(path, starts="2026-12-20", ends="2026-12-01").status_code, 400)
        self.assertEqual(self.post_form(path, starts="2026-12-01", ends="2026-12-20").status_code, 302)
        self.assertEqual(Membership.objects.get(account=self.center).ends.isoformat(), "2026-12-20")
        self.assertEqual(self.client.get(f"/portal/admin/membership/{self.patient.pk}").status_code, 404)

    def test_admin_can_find_and_update_patient_phone_without_exposing_it_to_other_roles(self):
        from .models import Contact

        patient = Account.objects.create_user("+9647700000004", role="patient", full_name="Synthetic Patient",
                                              governorate="Najaf", password=_FIXTURE_CREDENTIAL_2)
        other_patient = Account.objects.create_user("+9647700000005", role="patient")
        path = f"/portal/admin/patient-phone/{patient.pk}"
        self.assertEqual(self.client.get(path, secure=True).status_code, 403)
        self.client.force_login(other_patient)
        self.assertEqual(self.client.get(path, secure=True).status_code, 403)

        self.client.force_login(self.admin)
        for query in ("07700000004", "%2B9647700000004", "Najaf"):
            self.assertContains(self.client.get(f"/portal/admin/accounts?role=patient&q={query}", secure=True), path)
        detail = self.client.get(path, secure=True)
        self.assertContains(detail, "+9647700000004")
        self.assertContains(detail, 'href="/portal/admin/accounts">إدارة الحسابات')
        self.assertContains(self.client.get("/portal/admin/accounts", secure=True), 'id="role"')
        self.assertIn("no-store", detail["Cache-Control"])
        self.assertEqual(self.client.post(path, {"phone": "07700000006"}, secure=True).status_code, 403)
        self.assertEqual(self.post_form(path, phone="invalid").status_code, 400)
        self.assertEqual(self.post_form(path, phone="07700000005").status_code, 409)
        patient.refresh_from_db()
        self.assertEqual(patient.username, "+9647700000004")
        self.assertFalse(Contact.objects.filter(account=patient).exists())
        self.assertEqual(self.post_form(path, phone="07700000006").status_code, 302)
        patient.refresh_from_db()
        self.assertEqual(patient.username, "+9647700000006")
        self.assertEqual(Contact.objects.get(account=patient).phone, patient.username)
        self.assertContains(self.client.get(path, secure=True), "تم حفظ رقم الهاتف.")
        self.assertEqual(self.client.get(f"/portal/admin/patient-phone/{self.center.pk}").status_code, 404)

        self.client.logout()
        result = self.post_form("/patients.html", identifier="07700000006", password=_FIXTURE_CREDENTIAL_2)
        self.assertEqual(result.status_code, 302)

    def test_center_image_lifecycle_and_permissions(self):
        CenterProfile.objects.create(account=self.center, name="Synthetic Center")
        path = f"/portal/admin/center-profile/{self.center.pk}"
        image_url = f"/center-portraits/{self.center.pk}"

        def picture(color):
            buffer = BytesIO()
            Image.new("RGB", (4, 4), color).save(buffer, "PNG")
            return buffer.getvalue()

        def upload(data):
            return self.post_form(path, photo_action="save",
                                  image=SimpleUploadedFile("center.png", data, "image/png"))

        first, second = picture("blue"), picture("green")
        self.client.force_login(self.patient)
        self.client.get("/", secure=True)
        self.assertEqual(upload(first).status_code, 403)
        self.client.force_login(self.admin)
        self.assertEqual(upload(first).status_code, 302)
        self.assertEqual(bytes(CenterPortrait.objects.get(pk=self.center.pk).content), first)
        directory = self.client.get("/portal/admin/accounts?role=medical_center", secure=True)
        self.assertContains(directory, f'src="{image_url}"')
        self.assertEqual(upload(b"invalid").status_code, 400)
        from .medical_files import MedicalScannerUnavailable
        with patch("native.chat_images.scan", side_effect=MedicalScannerUnavailable()):
            self.assertEqual(upload(second).status_code, 503)
        self.assertEqual(self.client.get(image_url, secure=True).content, first)
        self.assertEqual(upload(second).status_code, 302)
        self.client.force_login(self.patient)
        response = self.client.get(image_url, secure=True)
        self.assertEqual(response.content, second)
        self.assertEqual(response["Content-Type"], "image/png")
        self.assertIn("no-store", response["Cache-Control"])
        self.assertContains(self.client.get("/portal/centers", secure=True), image_url)
        self.assertEqual(self.post_form(path, photo_action="delete").status_code, 403)
        self.center.is_active = False
        self.center.save(update_fields=["is_active"])
        self.assertEqual(self.client.get(image_url, secure=True).status_code, 404)
        self.client.force_login(self.admin)
        self.assertEqual(self.post_form(path, photo_action="delete").status_code, 302)
        self.assertFalse(CenterPortrait.objects.exists())
        self.assertEqual(CenterProfile.objects.get(account=self.center).image_url, "")
        self.assertEqual(self.client.get(image_url, secure=True).status_code, 404)

    def test_admin_edits_profile_fields_without_changing_account_privileges(self):
        patient = Account.objects.create_user("profile-patient", role="patient", full_name="Old Name", age=24,
                                              governorate="Najaf", password=_FIXTURE_CREDENTIAL_3)
        doctor = Account.objects.create_user("profile-doctor", role="doctor", full_name="Old Doctor")
        path = f"/portal/admin/account-profile/{patient.pk}"
        self.assertEqual(self.client.get(path, secure=True).status_code, 403)
        self.client.force_login(self.patient)
        self.client.get("/", secure=True)
        self.assertEqual(self.post_form(path, full_name="Untrusted", age=25).status_code, 403)
        self.client.force_login(self.admin)
        self.assertContains(self.client.get("/portal/admin/accounts?role=patient"), path)
        self.assertEqual(self.post_form(path, full_name="New Name", age=121, governorate="Baghdad").status_code, 400)
        self.assertEqual(self.post_form(path, full_name="New Name", age=25, governorate="Baghdad",
                                        role="admin", is_active="false", password=_FIXTURE_CREDENTIAL_4).status_code, 302)
        patient.refresh_from_db()
        self.assertEqual((patient.full_name, patient.age, patient.governorate), ("New Name", 25, "Baghdad"))
        self.assertEqual(patient.role, "patient")
        self.assertTrue(patient.is_active)
        self.assertTrue(patient.check_password(_FIXTURE_CREDENTIAL_3))
        self.assertContains(self.client.get(path), "New Name")
        self.assertIn("no-store", self.client.get(path)["Cache-Control"])
        self.assertEqual(self.post_form(f"/portal/admin/account-profile/{doctor.pk}", full_name="New Doctor",
                                        role="admin", age=99).status_code, 302)
        doctor.refresh_from_db()
        self.assertEqual(doctor.full_name, "New Doctor")
        self.assertEqual(doctor.role, "doctor")
        self.assertIsNone(doctor.age)
        self.assertEqual(self.client.get(f"/portal/admin/account-profile/{self.admin.pk}").status_code, 404)
        self.client.force_login(patient)
        account = self.client.get("/v2/session").json()["account"]
        self.assertEqual(account["full_name"], "New Name")
        self.assertEqual(account["governorate"], "Baghdad")
        self.assertNotIn("password", account)

    @override_settings(HADER_MOBILE_ADMIN_ONLY=True)
    def test_center_creation_accepts_optional_validated_portrait(self):
        path = "/portal/admin/accounts?role=medical_center"
        buffer = BytesIO()
        Image.new("RGB", (4, 4), "blue").save(buffer, "PNG")
        image = buffer.getvalue()
        fields = dict(role="medical_center", full_name="New center", governorate="Najaf",
                      email="new-center@stage.invalid", password=_FIXTURE_CREDENTIAL_4,
                      confirmation=_FIXTURE_CREDENTIAL_4)
        self.client.force_login(self.admin)
        self.assertContains(self.client.get(path, secure=True), 'id="new-center-image"')
        from .medical_files import MedicalScannerUnavailable
        with patch("native.chat_images.scan", side_effect=MedicalScannerUnavailable()):
            response = self.post_form(path, **fields, image=SimpleUploadedFile("center.png", image, "image/png"))
        self.assertEqual(response.status_code, 503)
        self.assertFalse(Account.objects.filter(username=fields["email"]).exists())
        response = self.post_form(path, **fields, image=SimpleUploadedFile("center.png", b"invalid", "image/png"))
        self.assertEqual(response.status_code, 400)
        self.assertFalse(Account.objects.filter(username=fields["email"]).exists())
        response = self.post_form(path, **fields, image=SimpleUploadedFile("center.png", image, "image/png"))
        self.assertEqual(response.status_code, 302)
        account = Account.objects.get(username=fields["email"])
        profile = CenterProfile.objects.get(account=account)
        self.assertEqual(profile.name, "New center")
        self.assertTrue(profile.image_url.startswith(f"/center-portraits/{account.pk}?"))
        self.assertEqual(bytes(CenterPortrait.objects.get(center=profile).content), image)
        self.assertEqual(self.client.get(f"/center-portraits/{account.pk}", secure=True).content, image)
        no_photo = dict(fields, email="center-no-photo@stage.invalid")
        self.assertEqual(self.post_form(path, **no_photo).status_code, 302)
        self.assertTrue(Account.objects.filter(username=no_photo["email"]).exists())

    @override_settings(HADER_MOBILE_ADMIN_ONLY=True)
    def test_center_doctor_creation_accepts_scanned_optional_image(self):
        path = "/portal/admin/accounts?role=center_doctor"
        buffer = BytesIO()
        Image.new("RGB", (4, 4), "blue").save(buffer, "PNG")
        image = buffer.getvalue()
        fields = dict(role="center_doctor", full_name="New center doctor", governorate="Najaf",
                      email="new-center-doctor@stage.invalid", center=str(self.center.pk),
                      specialty_name="طب الأسرة", password=_FIXTURE_CREDENTIAL_4,
                      confirmation=_FIXTURE_CREDENTIAL_4)
        self.client.force_login(self.admin)
        page = self.client.get(path, secure=True)
        self.assertContains(page, 'enctype="multipart/form-data"')
        self.assertContains(page, 'id="new-doctor-image"')
        from .medical_files import MedicalScannerUnavailable
        with patch("native.chat_images.scan", side_effect=MedicalScannerUnavailable()):
            response = self.post_form(path, **fields, image=SimpleUploadedFile("doctor.png", image, "image/png"))
        self.assertEqual(response.status_code, 503)
        self.assertFalse(Account.objects.filter(username=fields["email"]).exists())
        response = self.post_form(path, **fields, image=SimpleUploadedFile("doctor.png", b"invalid", "image/png"))
        self.assertEqual(response.status_code, 400)
        self.assertFalse(Account.objects.filter(username=fields["email"]).exists())
        response = self.post_form(path, **fields, image=SimpleUploadedFile("doctor.png", image, "image/png"))
        self.assertEqual(response.status_code, 302)
        clinic = Clinic.objects.get(doctor__username=fields["email"])
        self.assertEqual(clinic.center_id, self.center.pk)
        self.assertEqual(clinic.specialty_name, "طب الأسرة")
        self.assertTrue(clinic.photo_url.startswith(f"/doctor-portraits/{clinic.pk}?"))
        self.assertEqual(bytes(DoctorPortrait.objects.get(clinic=clinic).content), image)
        self.assertEqual(self.client.get(f"/doctor-portraits/{clinic.pk}", secure=True).content, image)
        no_photo = dict(fields, email="center-doctor-no-photo@stage.invalid")
        self.assertEqual(self.post_form(path, **no_photo).status_code, 302)
        self.assertFalse(DoctorPortrait.objects.filter(clinic__doctor__username=no_photo["email"]).exists())
