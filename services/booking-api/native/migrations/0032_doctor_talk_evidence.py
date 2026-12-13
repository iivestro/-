"""Protect terms, approvals and the audit trail against update/delete."""
from django.db import migrations

# These version 1 seed values are frozen. Add future variants as new rows.
from native.doctor_talk_terms import DOCTOR_TEXT, DOCTOR_TITLE, PATIENT_TEXT, PATIENT_TITLE, terms_digest


IMMUTABLE = ("native_doctortalkterms", "native_doctortalkconsent", "native_doctortalkevent")
PROTECT = """
CREATE FUNCTION native_doctor_talk_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Doctor chat evidence is append-only';
END;
$$;
CREATE FUNCTION native_doctor_talk_room_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Doctor chat timing evidence is retained';
    END IF;
    IF ROW(NEW.id, NEW.patient_id, NEW.doctor_id, NEW.doctor_revision, NEW.requested_at)
       IS DISTINCT FROM ROW(OLD.id, OLD.patient_id, OLD.doctor_id, OLD.doctor_revision, OLD.requested_at)
       OR (OLD.started_at IS NOT NULL AND OLD.started_at IS DISTINCT FROM NEW.started_at)
       OR (OLD.ended_at IS NOT NULL AND ROW(OLD.started_at, OLD.ended_at)
           IS DISTINCT FROM ROW(NEW.started_at, NEW.ended_at))
       OR NEW.started_at < NEW.requested_at
       OR NEW.ended_at < COALESCE(NEW.started_at, NEW.requested_at) THEN
        RAISE EXCEPTION 'Invalid change to doctor chat timing evidence';
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER doctor_talk_room_evidence BEFORE UPDATE OR DELETE ON native_doctortalkroom
FOR EACH ROW EXECUTE FUNCTION native_doctor_talk_room_evidence();
"""
PROTECT += "".join(
    f"CREATE TRIGGER doctor_talk_evidence BEFORE UPDATE OR DELETE ON {table} "
    "FOR EACH ROW EXECUTE FUNCTION native_doctor_talk_append_only();"
    for table in IMMUTABLE
)
UNPROTECT = "".join(f"DROP TRIGGER doctor_talk_evidence ON {table};" for table in IMMUTABLE) + """
DROP TRIGGER doctor_talk_room_evidence ON native_doctortalkroom;
DROP FUNCTION native_doctor_talk_room_evidence();
DROP FUNCTION native_doctor_talk_append_only();
"""


def seed(apps, schema_editor):
    alias = schema_editor.connection.alias
    apps.get_model("native", "DoctorTalkPolicy").objects.using(alias).create(pk=1)
    terms = apps.get_model("native", "DoctorTalkTerms").objects.using(alias)
    for audience, title, content in (
        ("patient", PATIENT_TITLE, PATIENT_TEXT), ("doctor", DOCTOR_TITLE, DOCTOR_TEXT),
    ):
        terms.create(audience=audience, version="1", title=title, text=content,
                     digest=terms_digest(title, content))


class Migration(migrations.Migration):
    dependencies = [("native", "0031_doctor_talk")]
    operations = [migrations.RunPython(seed), migrations.RunSQL(PROTECT, UNPROTECT)]
