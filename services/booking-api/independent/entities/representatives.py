from uuid import uuid4
from django.db import models
from .accounts import Account


class RepresentativeSlot(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    doctor = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="representative_slots")
    day = models.DateField()
    starts = models.TimeField()
    ends = models.TimeField()
    capacity = models.PositiveSmallIntegerField(default=1)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(starts__lt=models.F("ends")), name="ind_rep_slot_hours"),
            models.CheckConstraint(condition=models.Q(capacity__gte=1, capacity__lte=30), name="ind_rep_slot_capacity"),
            models.UniqueConstraint(fields=["doctor","day","starts"], name="ind_rep_slot_unique"),
        ]


class RepresentativeVisit(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid4, editable=False)
    slot = models.ForeignKey(RepresentativeSlot, on_delete=models.PROTECT, related_name="visits")
    doctor = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="representative_visits")
    representative = models.ForeignKey(Account, on_delete=models.PROTECT, related_name="my_representative_visits")
    day = models.DateField()
    status = models.CharField(max_length=16, default="pending")
    arrival = models.DateTimeField(null=True)
    notes = models.CharField(max_length=500, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(status__in=["pending","approved","rejected","completed"]), name="ind_rep_visit_status"),
            models.UniqueConstraint(fields=["doctor","representative","day"], name="ind_one_rep_visit_daily"),
            models.UniqueConstraint(fields=["doctor","arrival"], condition=models.Q(status__in=["approved","completed"], arrival__isnull=False), name="ind_unique_rep_arrival"),
            models.CheckConstraint(condition=~models.Q(status__in=["approved","completed"]) | models.Q(arrival__isnull=False), name="ind_rep_arrival_required"),
        ]
