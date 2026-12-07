"""Remove retired emergency-only storage. No patient history or booking tables are affected."""
from django.db import migrations, models


def deactivate_retired_accounts(apps, schema_editor):
    Account = apps.get_model("native", "Account")
    Account.objects.using(schema_editor.connection.alias).filter(
        role="emergency_doctor"
    ).update(is_active=False)


class Migration(migrations.Migration):
    dependencies = [("native", "0022_cancellation_reasons")]
    operations = [
        migrations.RunPython(deactivate_retired_accounts, migrations.RunPython.noop),
        migrations.DeleteModel(name="ChatImage"),
        migrations.DeleteModel(name="ChatMessage"),
        migrations.DeleteModel(name="EmergencyChat"),
        migrations.AlterField(
            model_name="account",
            name="role",
            field=models.CharField(
                max_length=32,
                default="patient",
                choices=[(role, role) for role in (
                    "patient", "doctor", "center_doctor", "medical_center",
                    "representative", "home_service_provider", "staff", "admin",
                )],
            ),
        ),
    ]
