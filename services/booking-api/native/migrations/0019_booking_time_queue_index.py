from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('native', '0018_home_request_queue_index'),
    ]

    operations = [
        migrations.AddIndex(
            model_name='appointment',
            index=models.Index(condition=models.Q(('status', 'confirmed')), fields=['clinic', 'appointment_at'], name='native_booking_time_queue_idx'),
        ),
    ]
