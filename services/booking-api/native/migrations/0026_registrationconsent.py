from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("native", "0025_scalability_indexes")]

    operations = [
        migrations.CreateModel(
            name="RegistrationConsent",
            fields=[
                ("account", models.OneToOneField(on_delete=django.db.models.deletion.CASCADE,
                                                primary_key=True, serialize=False, to="native.account")),
                ("document_version", models.CharField(max_length=64)),
                ("accepted_at", models.DateTimeField(auto_now_add=True)),
            ],
        ),
    ]
