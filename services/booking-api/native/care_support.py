"""Support tickets and administrator replies."""

from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView
from .care_common import TextForm, listing, one, read, require
from .models import Ticket


class TicketForm(TextForm):
    subject = serializers.CharField(max_length=120)


class Tickets(APIView):
    def get(self, request):
        rows = (
            Ticket.objects.all()
            if request.user.role == "admin"
            else Ticket.objects.filter(owner=request.user)
        )
        return listing(request, rows, "id", "subject", "body", "reply")

    def post(self, request):
        row = Ticket.objects.create(owner=request.user, **read(TicketForm, request))
        return Response({"id": row.pk}, 201)

    def patch(self, request, pk):
        require(request, "admin")
        row = one(Ticket.objects, pk=pk)
        row.reply = read(TextForm, request)["body"]
        row.save(update_fields=["reply"])
        return Response(status=204)
