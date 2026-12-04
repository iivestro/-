from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('native', '0019_booking_time_queue_index'),
    ]

    operations = [
        migrations.AddIndex(
            model_name='appointment',
            index=models.Index(models.OrderBy(models.F('created_at'), descending=True, nulls_last=True), models.OrderBy(models.F('id'), descending=True), name='native_admin_booking_order_idx'),
        ),
    ]
