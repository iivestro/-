from uuid import uuid4
from django.db import models
from .accounts import Account


class HomeProvider(models.Model):
    account = models.OneToOneField(Account, on_delete=models.PROTECT, primary_key=True)
    kind = models.CharField(max_length=16, choices=[("nurse_male","Male nurse"),("nurse_female","Female nurse"),("laboratory","Laboratory")])
    active = models.BooleanField(default=True)
    subscription_expires_at = models.DateTimeField()


class HomeRequest(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    patient = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="my_home_requests")
    provider = models.ForeignKey(HomeProvider, on_delete=models.PROTECT, related_name="requests")
    description = models.CharField(max_length=4000)
    address = models.CharField(max_length=500, blank=True)
    phone = models.CharField(max_length=11)
    latitude = models.FloatField(null=True)
    longitude = models.FloatField(null=True)
    status = models.CharField(max_length=16, default="pending")
    arrival = models.DateTimeField(null=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(status__in=["pending","quoted","confirmed","en_route","arrived","completed","cancelled"]), name="ind_home_status"),
            models.CheckConstraint(condition=models.Q(latitude__isnull=True,longitude__isnull=True) | models.Q(latitude__isnull=False,longitude__isnull=False,latitude__gte=-90,latitude__lte=90,longitude__gte=-180,longitude__lte=180), name="ind_home_coordinates"),
            models.CheckConstraint(condition=~models.Q(status__in=["quoted","confirmed","en_route","arrived","completed"]) | models.Q(arrival__isnull=False), name="ind_home_arrival"),
        ]
        indexes = [models.Index(fields=["provider","status","created_at"],name="ind_home_provider_status")]
