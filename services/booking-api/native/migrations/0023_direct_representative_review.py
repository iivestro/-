from django.db import migrations


def review_without_email(apps, schema_editor):
    profile = apps.get_model("native", "RepresentativeProfile")
    profile.objects.filter(status="pending_email", account__is_active=False).update(status="pending")


class Migration(migrations.Migration):
    dependencies = [("native", "0022_cancellation_reasons")]
    operations = [migrations.RunPython(review_without_email, migrations.RunPython.noop)]
