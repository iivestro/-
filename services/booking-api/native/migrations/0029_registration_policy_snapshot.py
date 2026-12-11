from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("native", "0028_compliance")]

    operations = [
        migrations.CreateModel(
            name="RegistrationPolicySnapshot",
            fields=[
                ("version", models.CharField(max_length=64, primary_key=True, serialize=False)),
                ("documents", models.JSONField()),
                ("captured_at", models.DateTimeField(auto_now_add=True)),
            ],
        ),
    ]
