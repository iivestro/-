"""Owner-only timed second gate; no code stored in source."""
from datetime import timedelta
from django.contrib.auth.hashers import check_password
from django.utils import timezone
from django.utils.crypto import salted_hmac
from django.db import transaction
from .models import UserManagementGate

SESSION_KEY = "hader_user_management_gate"


def proof(request, gate):
    return salted_hmac("hader.user-management", f"{request.user.pk}:{gate.password_hash}",
                       algorithm="sha256").hexdigest()


def unlocked(request):
    gate = UserManagementGate.objects.filter(pk=1).first()
    stamp = request.session.get(SESSION_KEY, {})
    if gate is None or not isinstance(stamp, dict):
        return False
    return (stamp.get("proof") == proof(request, gate)
            and stamp.get("expires", 0) > timezone.now().timestamp())


@transaction.atomic
def unlock(request, code):
    gate = UserManagementGate.objects.select_for_update().filter(pk=1).first()
    if gate is None:
        return "لم يضبط المالك رمز إدارة المستخدمين على الخادم."
    now = timezone.now()
    if gate.blocked_until and gate.blocked_until > now:
        return "محاولات كثيرة. حاول بعد خمس دقائق."
    if len(code) > 128 or not check_password(code, gate.password_hash):
        gate.failed_attempts += 1
        if gate.failed_attempts >= 5:
            gate.failed_attempts = 0
            gate.blocked_until = now + timedelta(minutes=5)
        gate.save(update_fields=["failed_attempts", "blocked_until"])
        return "الرمز غير صحيح."
    gate.failed_attempts = 0
    gate.blocked_until = None
    gate.save(update_fields=["failed_attempts", "blocked_until"])
    request.session[SESSION_KEY] = {"proof": proof(request, gate),
                                    "expires": (now + timedelta(minutes=10)).timestamp()}
    return ""
