from datetime import date
from django.utils import timezone


def subscription_display(starts, ends):
    if not starts or not ends:
        return None
    if isinstance(starts, str):
        starts = date.fromisoformat(starts)
    if isinstance(ends, str):
        ends = date.fromisoformat(ends)
    today = timezone.localdate()
    total = max(1, (ends - starts).days + 1)
    elapsed = min(total, max(0, (today - starts).days))
    return {"starts": starts, "ends": ends, "remaining": max(0, (ends - today).days),
            "elapsed": elapsed, "total": total,
            "status": "لم يبدأ" if today < starts else "منتهٍ" if today > ends else "ينتهي اليوم" if today == ends else "ساري",
            "expired": today > ends}
