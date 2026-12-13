from hashlib import sha256

from django.db import migrations

from native.doctor_chat_policy import DOCTOR_TERMS, PATIENT_TERMS


def seed(apps, schema_editor):
    policy = apps.get_model("native", "DoctorChatPolicy")
    control = apps.get_model("native", "DoctorChatControl")
    patient = policy.objects.create(audience="patient", version=1, body=PATIENT_TERMS,
                                    digest=sha256(PATIENT_TERMS.encode()).hexdigest())
    doctor = policy.objects.create(audience="doctor", version=1, body=DOCTOR_TERMS,
                                   digest=sha256(DOCTOR_TERMS.encode()).hexdigest())
    control.objects.create(pk=1, patient_policy=patient, doctor_policy=doctor)


EVIDENCE_TABLES = ("doctorchatpolicy", "doctorchatconsent", "doctorchataudit")


def protect(apps, schema_editor):
    schema_editor.execute("""
        CREATE FUNCTION native_chat_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          RAISE EXCEPTION 'Doctor chat evidence is immutable' USING ERRCODE = '23514';
        END;
        $$;
    """)
    for table in EVIDENCE_TABLES:
        schema_editor.execute(f"""
            CREATE TRIGGER chat_immutable BEFORE UPDATE OR DELETE ON native_{table}
            FOR EACH ROW EXECUTE FUNCTION native_chat_immutable();
        """)
    schema_editor.execute("""
        CREATE FUNCTION native_chat_timeline() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF (OLD.id, OLD.patient, OLD.doctor, OLD.patient_revision, OLD.doctor_revision, OLD.requested_at)
              IS DISTINCT FROM
              (NEW.id, NEW.patient, NEW.doctor, NEW.patient_revision, NEW.doctor_revision, NEW.requested_at)
            OR (OLD.started_at IS NOT NULL AND OLD.started_at IS DISTINCT FROM NEW.started_at)
            OR (OLD.ended_at IS NOT NULL AND OLD.ended_at IS DISTINCT FROM NEW.ended_at)
            OR (OLD.ended_at IS NOT NULL AND OLD.started_at IS DISTINCT FROM NEW.started_at)
            OR (OLD.purged_at IS NOT NULL AND OLD.purged_at IS DISTINCT FROM NEW.purged_at)
          THEN
            RAISE EXCEPTION 'Doctor chat timeline is immutable' USING ERRCODE = '23514';
          END IF;
          RETURN NEW;
        END;
        $$;
        CREATE TRIGGER chat_timeline BEFORE UPDATE ON native_doctorthread
        FOR EACH ROW EXECUTE FUNCTION native_chat_timeline();
        CREATE TRIGGER chat_immutable BEFORE DELETE ON native_doctorthread
        FOR EACH ROW EXECUTE FUNCTION native_chat_immutable();
    """)


class Migration(migrations.Migration):
    dependencies = [("native", "0031_doctor_chat")]
    # Avoid a reverse migration that silently removes approvals or audit evidence.
    operations = [migrations.RunPython(seed), migrations.RunPython(protect)]
