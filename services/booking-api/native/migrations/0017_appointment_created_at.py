import django.utils.timezone
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("native", "0016_account_session_revision")]

    operations = [
        # Bookings created before this migration have no reliable creation timestamp.
        migrations.AddField(
            model_name="appointment",
            name="created_at",
            field=models.DateTimeField(null=True),
        ),
        migrations.AlterField(
            model_name="appointment",
            name="created_at",
            field=models.DateTimeField(db_index=True, default=django.utils.timezone.now, null=True),
        ),
    ]
