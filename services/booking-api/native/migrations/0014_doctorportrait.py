from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("native", "0013_patient_name_index")]
    operations = [migrations.CreateModel(name="DoctorPortrait", fields=[
        ("clinic", models.OneToOneField(primary_key=True, serialize=False,
            on_delete=django.db.models.deletion.CASCADE, to="native.clinic")),
        ("content", models.BinaryField()), ("mime", models.CharField(max_length=40)),
    ])]
