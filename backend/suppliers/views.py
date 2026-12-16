from rest_framework import status, viewsets, filters
from rest_framework.decorators import action
from rest_framework.response import Response
from django_filters.rest_framework import DjangoFilterBackend

from accounts.role_utils import user_is_admin

from .dashboard import build_supplier_dashboard, mark_line_received_without_stock
from .models import Supplier
from .serializers import SupplierSerializer, SupplierListSerializer


class SupplierViewSet(viewsets.ModelViewSet):
    queryset = Supplier.objects.all().select_related('created_by')
    serializer_class = SupplierSerializer
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    filterset_fields = ['country', 'is_active']
    search_fields = ['name', 'address', 'gst', 'country', 'contact_person', 'email', 'phone', 'city']
    ordering_fields = ['name', 'country', 'created_at']

    def get_serializer_class(self):
        if self.action == 'list':
            return SupplierListSerializer
        return SupplierSerializer

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    @action(detail=True, methods=['get'], url_path='dashboard')
    def dashboard(self, request, pk=None):
        try:
            payload = build_supplier_dashboard(supplier_id=pk)
        except (TypeError, ValueError):
            payload = None
        if payload is None:
            return Response({'detail': 'Not found.'}, status=status.HTTP_404_NOT_FOUND)
        return Response(payload)

    @action(detail=True, methods=['post'], url_path=r'lines/(?P<line_id>\d+)/mark-received')
    def mark_line_received(self, request, pk=None, line_id=None):
        """Close one open line for old PO tracking. Stock is left unchanged."""
        if not user_is_admin(request.user):
            return Response(
                {'detail': 'Only an admin can mark an item received without adding it to stock.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        supplier = self.get_object()
        line, error = mark_line_received_without_stock(supplier, line_id)
        if line is None:
            return Response(
                {'detail': 'This item is not on this supplier.'},
                status=status.HTTP_404_NOT_FOUND,
            )
        if error:
            return Response({'detail': error}, status=status.HTTP_400_BAD_REQUEST)
        return Response(build_supplier_dashboard(supplier_id=supplier.id))
