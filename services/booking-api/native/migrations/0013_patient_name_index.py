from django.db import migrations, models
from django.db.models.functions import Upper


class Migration(migrations.Migration):
    dependencies = [("native", "0012_centerprofile_practice_serviceprice_specialty_and_more")]
    operations = [
        migrations.AddIndex(
            model_name="account",
            index=models.Index(Upper("full_name"), condition=models.Q(role="patient"),
                               name="native_patient_name_ci"),
        ),
    ]
