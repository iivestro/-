from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("native", "0035_complaint")]
    operations = [
        migrations.AddField(model_name="account", name="archived_at",
                            field=models.DateTimeField(null=True, blank=True, editable=False)),
        migrations.AddConstraint(model_name="account", constraint=models.CheckConstraint(condition=models.Q(archived_at__isnull=True) | models.Q(is_active=False), name="native_archived_account_inactive")),
        migrations.AddField(model_name="delegation", name="permissions", field=models.JSONField(default=list)),
        migrations.CreateModel(
            name="UserManagementGate",
            fields=[
                ("id", models.PositiveSmallIntegerField(primary_key=True, default=1, editable=False, serialize=False)),
                ("password_hash", models.CharField(max_length=256)),
                ("failed_attempts", models.PositiveSmallIntegerField(default=0)),
                ("blocked_until", models.DateTimeField(null=True, blank=True)),
            ],
        ),
    ]
