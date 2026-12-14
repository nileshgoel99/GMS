from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .dispatch_digest import DispatchEmailError, send_dispatch_digest


class DispatchDigestTestView(APIView):
    """Send the morning dispatch brief to one address. Only the admin username may call this."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        if (request.user.username or '').casefold() != 'admin':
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
            result = send_dispatch_digest([email])
        except DispatchEmailError as exc:
            return Response({'detail': str(exc)}, status=400)
        return Response(result)
