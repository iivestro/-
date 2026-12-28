from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("native", "0039_merge_home_queue_hospital")]

    operations = [
        migrations.AlterField(
            model_name="hospitalprofile",
            name="ambulance_phone",
            field=models.CharField(max_length=16),
        ),
    ]
