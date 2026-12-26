from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("native", "0037_home_service_catalog")]

    operations = [
        migrations.RemoveIndex(
            model_name="homerequest",
            name="native_home_active_arrival_idx",
        ),
        migrations.AddIndex(
            model_name="homerequest",
            index=models.Index(
                fields=["provider", "arrival", "id"],
                condition=models.Q(status__in=("accepted", "confirmed", "en_route", "arrived")),
                name="native_home_active_arrival_idx",
            ),
        ),
    ]
