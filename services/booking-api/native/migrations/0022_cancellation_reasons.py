from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("native", "0021_centerportrait")]
    operations = [
        migrations.AddField(model_name="appointment", name="cancellation_reason", field=models.TextField(blank=True, default="")),
        migrations.AddField(model_name="homerequest", name="cancellation_reason", field=models.TextField(blank=True, default="")),
    ]
