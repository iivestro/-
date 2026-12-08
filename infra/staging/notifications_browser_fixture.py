"""Seed an inbox that exceeds one page and a private notice for a second account."""

from native.models import Account, Notice

patient = Account.objects.get(username="+9647700000002")
other = Account.objects.get(username="+9647700000121")
Notice.objects.bulk_create(
    [
        Notice(recipient=patient, title="تنبيه الاختبار الأول"),
        *[Notice(recipient=patient, title=f"تنبيه اصطناعي {number}") for number in range(1, 51)],
        Notice(recipient=other, title="تنبيه خاص بحساب آخر"),
    ]
)
