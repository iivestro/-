import uuid
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("native", "0037_home_service_catalog")]
    operations = [
        migrations.AlterField(model_name="account", name="role", field=models.CharField(
            choices=[(r, r) for r in ("patient", "doctor", "center_doctor", "medical_center", "representative",
                "home_service_provider", "staff", "talk_doctor", "admin", "hospital")], default="patient", max_length=32)),
        migrations.CreateModel(name="HospitalProfile", fields=[
            ("account", models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, primary_key=True, serialize=False, to="native.account")),
            ("ambulance_phone", models.CharField(max_length=11)),
            ("approved", models.BooleanField(default=False)),
        ]),
        migrations.CreateModel(name="AmbulanceRequest", fields=[
            ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
            ("name", models.CharField(max_length=150)),
            ("latitude", models.DecimalField(decimal_places=6, max_digits=9, null=True)),
            ("longitude", models.DecimalField(decimal_places=6, max_digits=9, null=True)),
            ("created_at", models.DateTimeField(auto_now_add=True)),
            ("status", models.CharField(default="pending", max_length=16)),
            ("hospital", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to="native.hospitalprofile")),
            ("patient", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to="native.account")),
        ], options={"indexes": [models.Index(fields=["hospital", "-created_at"], name="ambulance_hospital_time")]}),
    ]
