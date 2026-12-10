from django.contrib.postgres.operations import AddIndexConcurrently
from django.db import migrations, models


class Migration(migrations.Migration):
    atomic = False
    dependencies = [("native", "0024_scalability")]

    operations = [
        AddIndexConcurrently(
            model_name='appointment',
            index=models.Index(condition=models.Q(('status', 'confirmed')), fields=['appointment_at', 'id'], name='native_confirmed_due_idx'),
        ),
        AddIndexConcurrently(
            model_name='appointment',
            index=models.Index(fields=['patient', '-id'], name='native_patient_booking_idx'),
        ),
    ]
