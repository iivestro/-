import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("native", "0020_admin_booking_order_index")]
    operations = [
        migrations.CreateModel(
            name="CenterPortrait",
            fields=[
                ("center", models.OneToOneField(on_delete=django.db.models.deletion.CASCADE,
                                                primary_key=True, serialize=False, to="native.centerprofile")),
                ("content", models.BinaryField()),
                ("mime", models.CharField(max_length=40)),
            ],
        ),
    ]
