from django.db import migrations, models


PROTECT = """
CREATE FUNCTION native_medical_access_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Medical access evidence is append-only';
END;
$$;
CREATE TRIGGER medical_access_append_only BEFORE UPDATE OR DELETE ON native_medicalaccessaudit
FOR EACH ROW EXECUTE FUNCTION native_medical_access_append_only();
"""
UNPROTECT = """
DROP TRIGGER medical_access_append_only ON native_medicalaccessaudit;
DROP FUNCTION native_medical_access_append_only();
"""


class Migration(migrations.Migration):
    dependencies = [("native", "0032_doctor_talk_evidence")]
    operations = [
        migrations.CreateModel(
            name="MedicalAccessAudit",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("actor_id", models.UUIDField()),
                ("patient_id", models.UUIDField(db_index=True)),
                ("object_id", models.CharField(blank=True, max_length=64)),
                ("route", models.CharField(max_length=160)),
                ("method", models.CharField(max_length=8)),
                ("request_id", models.CharField(max_length=32, unique=True)),
                ("network_fingerprint", models.CharField(blank=True, max_length=64)),
                ("occurred_at", models.DateTimeField(auto_now_add=True)),
            ],
            options={
                "permissions": [("review_medicalaccessaudit", "Can review medical access evidence")],
                "indexes": [models.Index(fields=["patient_id", "-occurred_at"], name="medical_access_patient_time")],
            },
        ),
        migrations.RunSQL(PROTECT, UNPROTECT),
    ]
