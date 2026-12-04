from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('native', '0017_appointment_created_at'),
    ]

    operations = [
        migrations.AddIndex(
            model_name='homerequest',
            index=models.Index(condition=models.Q(('status__in', ('confirmed', 'en_route', 'arrived'))), fields=['provider', 'arrival', 'id'], name='native_home_active_arrival_idx'),
        ),
    ]
