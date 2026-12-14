from collections import OrderedDict

from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.utils import timezone
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .dispatch_digest import IST, DispatchEmailError, send_dispatch_digest
from .models import DispatchEmailLog

KIND_LABELS = {
    DispatchEmailLog.KIND_SCHEDULED: 'Morning brief',
    DispatchEmailLog.KIND_TEST: 'Test',
    DispatchEmailLog.KIND_SUPPLIER_DELIVERY: 'Supplier deliveries',
}


def _is_admin_username(user):
    return (getattr(user, 'username', '') or '').casefold() == 'admin'


def dispatch_email_report():
    """Group recent send attempts by the calendar day in India."""
    days = OrderedDict()
    for log in DispatchEmailLog.objects.all()[:300]:
        local = timezone.localtime(log.created_at, IST)
        key = local.date().isoformat()
        day = days.get(key)
        if day is None:
            day = {
                'date': key,
                'label': local.strftime('%d/%m/%Y'),
                'sent_count': 0,
                'failed_count': 0,
                'sends': [],
            }
            days[key] = day
        recipients = [str(item).strip() for item in (log.recipients or []) if str(item).strip()]
        sent = len(recipients) if log.status == DispatchEmailLog.STATUS_SENT else 0
        failed = (len(recipients) or 1) if log.status == DispatchEmailLog.STATUS_FAILED else 0
        day['sent_count'] += sent
        day['failed_count'] += failed
        day['sends'].append({
            'id': log.id,
            'time': local.strftime('%H:%M'),
            'kind': log.kind,
            'kind_label': KIND_LABELS.get(log.kind, log.kind),
            'status': log.status,
            'sent_count': sent,
            'recipients': recipients,
            'error': log.error or '',
            'from_email': log.from_email or '',
        })
    return {'days': list(days.values())}


class DispatchDigestTestView(APIView):
    """Send the morning dispatch brief to one address. Only the admin username may call this."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        if not _is_admin_username(request.user):
            return Response(
                {'detail': 'Only the admin user can send a test email.'},
                status=403,
            )
        email = str(request.data.get('email') or '').strip()
        try:
            validate_email(email)
        except ValidationError:
            return Response({'detail': 'Enter a valid email address.'}, status=400)
        try:
            result = send_dispatch_digest([email], kind=DispatchEmailLog.KIND_TEST)
        except DispatchEmailError as exc:
            return Response({'detail': str(exc)}, status=400)
        return Response(result)


class DispatchEmailReportView(APIView):
    """Daily log of dispatch emails. Only the admin username may read it."""

    permission_classes = [IsAuthenticated]

    def get(self, request):
        if not _is_admin_username(request.user):
            return Response(
                {'detail': 'Only the admin user can view the email report.'},
                status=403,
            )
        return Response(dispatch_email_report())
