from decimal import Decimal

from django.db.models import Count, Sum, F, Exists, OuterRef
from django.utils import timezone
from rest_framework import serializers as drf_serializers
from rest_framework import viewsets, filters, status, parsers
from rest_framework.decorators import action
from rest_framework.response import Response
from django_filters.rest_framework import DjangoFilterBackend
from company.models import CompanyProfile
from orders.dispatch_digest import DispatchEmailError
from .models import PurchaseOrder, PurchaseOrderItem, POReceipt, PurchaseBill, PurchaseBillDocument
from .po_email import confirmed_supplier_emails, send_supplier_po, supplier_email_addresses
from .po_numbering import next_supplier_po_number
from .bill_numbering import next_purchase_bill_ref
from .payment_due import build_bills_payables_payload, month_bounds
from .stock_receive import reverse_purchase_bill_stock
from .supplier_terms import ensure_same_supplier, fixed_supplier_payment_terms
from inventory.models import InventoryLog
from .serializers import (
    PurchaseOrderSerializer,
    PurchaseOrderListSerializer,
    PurchaseOrderItemSerializer,
    POReceiptSerializer,
    PurchaseBillSerializer,
    PurchaseBillListSerializer,
    PurchaseBillDocumentSerializer,
)


def _pos_with_pending_receipt():
    """Supplier POs that still have at least one line not fully received."""
    has_pending = PurchaseOrderItem.objects.filter(
        po_id=OuterRef('pk'),
        quantity_received__lt=F('quantity_ordered'),
    )
    return (
        PurchaseOrder.objects
        .exclude(status__in=['DRAFT', 'CANCELLED'])
        .filter(Exists(has_pending))
        .select_related('pi', 'created_by')
        .prefetch_related('items')
        .order_by('-order_date', '-id')
    )


class PurchaseOrderViewSet(viewsets.ModelViewSet):
    queryset = PurchaseOrder.objects.all().select_related(
        'pi', 'buyer_po', 'created_by', 'indent',
    ).prefetch_related('items', 'items__indent', 'reference_pis', 'reference_buyer_pos')
    serializer_class = PurchaseOrderSerializer
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    filterset_fields = ['status', 'vendor_name', 'order_date', 'pi']
    search_fields = ['po_number', 'vendor_name', 'vendor_email', 'reference_number', 'pi_number', 'attention']
    ordering_fields = ['order_date', 'created_at', 'po_number']

    def get_serializer_class(self):
        if self.action == 'list':
            return PurchaseOrderListSerializer
        return PurchaseOrderSerializer

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    @action(detail=True, methods=['post'], url_path='send-reminder')
    def send_reminder(self, request, pk=None):
        """Record a delivery reminder and return an email the user can send."""
        po = self.get_object()
        addresses = supplier_email_addresses(po)
        email = ', '.join(addresses)
        if not email:
            return Response(
                {'detail': 'This supplier has no email address. Add one on the supplier, then send the reminder.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        po.reminder_count = (po.reminder_count or 0) + 1
        po.last_reminder_at = timezone.now()
        po.save(update_fields=['reminder_count', 'last_reminder_at', 'updated_at'])

        company = CompanyProfile.objects.filter(pk=1).first()
        company_name = ((company.legal_name if company else '') or '').strip() or 'Our team'
        delivery = po.expected_delivery_date.strftime('%d/%m/%Y') if po.expected_delivery_date else 'the agreed date'
        subject = f'Delivery reminder — {po.po_number}'
        body = (
            f'Dear {po.vendor_name},\n\n'
            f'This is a reminder for purchase order {po.po_number}.\n'
            f'Expected delivery date: {delivery}.\n\n'
            f'Please confirm the dispatch status.\n\n'
            f'Regards,\n{company_name}'
        )
        return Response({
            'id': po.id,
            'email': email,
            'subject': subject,
            'body': body,
            'reminder_count': po.reminder_count,
            'last_reminder_at': po.last_reminder_at.isoformat(),
        })

    @action(detail=True, methods=['post'], url_path='send-to-supplier')
    def send_to_supplier(self, request, pk=None):
        """Email the purchase-order PDF to every address the user confirms."""
        po = self.get_object()
        typed = confirmed_supplier_emails(request.data)
        if typed is not None and not typed:
            return Response(
                {'detail': 'Add at least one supplier email address before sending this purchase order.', 'code': 'email_required'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if typed is None and not supplier_email_addresses(po):
            return Response(
                {'detail': 'Add the supplier email address before sending this purchase order.', 'code': 'email_required'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            result = send_supplier_po(po, typed)
        except DispatchEmailError as exc:
            return Response({'detail': str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(result)

    @action(detail=False, methods=['get'], url_path='next-po-number')
    def next_po_number(self, request):
        """Return next supplier PO number: JBI/PO/YY-YY/<seq>."""
        return Response(next_supplier_po_number())

    @action(detail=True, methods=['post'])
    def add_item(self, request, pk=None):
        po = self.get_object()
        serializer = PurchaseOrderItemSerializer(data=request.data)

        if serializer.is_valid():
            serializer.save(po=po)
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

    @action(detail=False, methods=['get'])
    def pending(self, request):
        # Any non-draft/cancelled PO that still has open receipt qty (not status alone)
        pos = _pos_with_pending_receipt()
        serializer = PurchaseOrderListSerializer(pos, many=True)
        return Response(serializer.data)

    @action(detail=False, methods=['get'], url_path='payment-due-summary')
    def payment_due_summary(self, request):
        """Purchase bills payable this month (material received from suppliers)."""
        payload = build_bills_payables_payload(PurchaseBill.objects.all())
        items = PurchaseBillListSerializer(payload['payments_due_to_pay']['items'], many=True).data
        return Response({
            'current_month': payload['current_month'],
            'payments_due_to_pay': {
                **{k: v for k, v in payload['payments_due_to_pay'].items() if k != 'items'},
                'items': items,
            },
        })

    @action(detail=False, methods=['get'])
    def statistics(self, request):
        total = self.queryset.count()
        by_status = {}
        for choice in PurchaseOrder.STATUS_CHOICES:
            by_status[choice[0]] = self.queryset.filter(status=choice[0]).count()

        today, month_start, month_end = month_bounds()
        payables = build_bills_payables_payload(PurchaseBill.objects.all())
        due_pay_items = PurchaseBillListSerializer(
            payables['payments_due_to_pay']['items'], many=True,
        ).data

        receive_qs = PurchaseOrder.objects.filter(
            expected_delivery_date__gte=month_start,
            expected_delivery_date__lt=month_end,
            status__in=['ORDERED', 'PARTIAL'],
        ).select_related('buyer_po', 'supplier', 'pi').order_by('expected_delivery_date', 'po_number')
        receive_agg = receive_qs.aggregate(count=Count('id'), total=Sum('total_amount'))
        receive_total = receive_agg['total'] or Decimal('0')
        receive_items = PurchaseOrderListSerializer(receive_qs, many=True).data

        return Response({
            'total_pos': total,
            'by_status': by_status,
            'current_month': payables['current_month'],
            'payments_due_to_pay': {
                'count': payables['payments_due_to_pay']['count'],
                'total_amount': payables['payments_due_to_pay']['total_amount'],
                'items': due_pay_items,
            },
            'pos_due_to_receive': {
                'count': receive_agg['count'] or 0,
                'total_amount': str(receive_total),
                'items': receive_items,
            },
        })


class POReceiptViewSet(viewsets.ModelViewSet):
    queryset = POReceipt.objects.all().select_related('po', 'created_by').prefetch_related('items')
    serializer_class = POReceiptSerializer
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    filterset_fields = ['po', 'receipt_date']
    search_fields = ['receipt_number', 'po__po_number']
    ordering_fields = ['receipt_date', 'created_at']

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)


class PurchaseBillViewSet(viewsets.ModelViewSet):
    queryset = PurchaseBill.objects.all().select_related(
        'supplier', 'purchase_order', 'created_by',
    ).prefetch_related(
        'purchase_orders',
        'items__po_item__po', 'items__trim', 'documents__uploaded_by',
    )
    serializer_class = PurchaseBillSerializer
    filter_backends = [DjangoFilterBackend, filters.SearchFilter, filters.OrderingFilter]
    filterset_fields = ['status', 'supplier', 'purchase_order', 'bill_date']
    search_fields = [
        'internal_ref', 'bill_number', 'supplier_name',
        'purchase_order__po_number', 'purchase_orders__po_number',
    ]
    ordering_fields = ['bill_date', 'due_date', 'created_at', 'internal_ref']

    def get_serializer_class(self):
        if self.action == 'list':
            return PurchaseBillListSerializer
        return PurchaseBillSerializer

    def filter_queryset(self, queryset):
        return super().filter_queryset(queryset).distinct()

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    @action(detail=True, methods=['post'], url_path='mark-paid')
    def mark_paid(self, request, pk=None):
        bill = self.get_object()
        if bill.status == 'CANCELLED':
            return Response({'detail': 'A cancelled bill cannot be marked paid.'}, status=status.HTTP_400_BAD_REQUEST)
        bill.amount_paid = bill.total_amount or Decimal('0')
        bill.status = 'PAID'
        bill.save(update_fields=['amount_paid', 'status', 'updated_at'])
        return Response(PurchaseBillListSerializer(bill).data)

    @action(detail=False, methods=['get'], url_path='next-ref')
    def next_ref(self, request):
        return Response(next_purchase_bill_ref())

    @action(detail=False, methods=['get'], url_path='payment-due-summary')
    def payment_due_summary(self, request):
        payload = build_bills_payables_payload(PurchaseBill.objects.all())
        items = PurchaseBillListSerializer(payload['payments_due_to_pay']['items'], many=True).data
        return Response({
            'current_month': payload['current_month'],
            'payments_due_to_pay': {
                **{k: v for k, v in payload['payments_due_to_pay'].items() if k != 'items'},
                'items': items,
            },
        })

    def perform_destroy(self, instance):
        if InventoryLog.objects.filter(reference_type='BILL', reference_id=str(instance.id)).exists():
            reverse_purchase_bill_stock(instance)
        for doc in instance.documents.all():
            doc.file.delete(save=False)
        instance.delete()

    @action(
        detail=True,
        methods=['post'],
        url_path='upload-document',
        parser_classes=[parsers.MultiPartParser, parsers.FormParser],
    )
    def upload_document(self, request, pk=None):
        bill = self.get_object()
        uploaded = request.FILES.get('file')
        if not uploaded:
            return Response({'detail': 'No file provided.'}, status=status.HTTP_400_BAD_REQUEST)

        doc_type = (request.data.get('document_type') or 'ORIGINAL_INVOICE').strip().upper()
        valid_types = {choice[0] for choice in PurchaseBillDocument.DOCUMENT_TYPE_CHOICES}
        if doc_type not in valid_types:
            doc_type = 'OTHER'

        label = (request.data.get('label') or '').strip()
        if not label:
            label = dict(PurchaseBillDocument.DOCUMENT_TYPE_CHOICES).get(doc_type, 'Document')

        doc = PurchaseBillDocument.objects.create(
            bill=bill,
            document_type=doc_type,
            label=label,
            file=uploaded,
            uploaded_by=request.user if request.user.is_authenticated else None,
        )
        return Response(
            PurchaseBillDocumentSerializer(doc, context={'request': request}).data,
            status=status.HTTP_201_CREATED,
        )

    @action(detail=True, methods=['delete'], url_path='remove-document')
    def remove_document(self, request, pk=None):
        bill = self.get_object()
        doc_id = request.query_params.get('doc_id')
        if not doc_id:
            return Response({'detail': 'doc_id is required.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            doc = bill.documents.get(pk=doc_id)
        except PurchaseBillDocument.DoesNotExist:
            return Response({'detail': 'Document not found.'}, status=status.HTTP_404_NOT_FOUND)
        doc.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @action(detail=False, methods=['get'], url_path='prefill-from-po')
    def prefill_from_po(self, request):
        """Build a purchase bill draft from one or more supplier POs."""
        raw = request.query_params.get('po_ids') or request.query_params.get('po_id') or ''
        ids = []
        for part in str(raw).split(','):
            part = part.strip()
            if part.isdigit():
                ids.append(int(part))
        if not ids:
            return Response({'detail': 'po_id is required.'}, status=status.HTTP_400_BAD_REQUEST)

        found = {
            po.id: po
            for po in PurchaseOrder.objects.filter(pk__in=ids).select_related('supplier').prefetch_related('items__trim')
        }
        missing = [pk for pk in ids if pk not in found]
        if missing:
            return Response({'detail': 'Purchase order not found.'}, status=status.HTTP_404_NOT_FOUND)
        ordered = [found[pk] for pk in ids]
        try:
            ensure_same_supplier(ordered)
        except drf_serializers.ValidationError as exc:
            return Response(exc.detail, status=status.HTTP_400_BAD_REQUEST)

        supplier = next((po.supplier for po in ordered if po.supplier_id), None)
        first = ordered[0]
        items = []
        serial = 1
        for po in ordered:
            for line in po.items.all():
                ordered_qty = line.quantity_ordered or Decimal('0')
                received_prev = line.quantity_received or Decimal('0')
                pending = max(Decimal('0'), ordered_qty - received_prev)
                items.append({
                    'serial_no': serial,
                    'po_item': line.id,
                    'po_id': po.id,
                    'po_number': po.po_number,
                    'trim': line.trim_id,
                    'trim_name': line.trim.name if line.trim_id else '',
                    'particulars': line.particulars or (line.trim.name if line.trim_id else ''),
                    'hsn_code': line.hsn_code or '',
                    'quantity_ordered': str(ordered_qty),
                    'quantity_received_previous': str(received_prev),
                    'quantity_billed': str(pending) if pending > 0 else '',
                    'unit': line.unit or 'PCS',
                    'unit_price': str(line.unit_price or 0),
                })
                serial += 1

        return Response({
            'purchase_order': first.id,
            'purchase_orders': [po.id for po in ordered],
            'po_number': ', '.join(po.po_number for po in ordered if po.po_number),
            'linked_pos': [
                {
                    'id': po.id,
                    'po_number': po.po_number,
                    'vendor_name': po.vendor_name,
                    'supplier': po.supplier_id,
                    'payment_terms': (po.payment_terms or '').strip(),
                }
                for po in ordered
            ],
            'supplier': supplier.id if supplier else first.supplier_id,
            'supplier_name': supplier.name if supplier else first.vendor_name,
            'payment_terms': fixed_supplier_payment_terms(supplier, ordered),
            'tax_mode': first.tax_mode,
            'cgst_percent': str(first.cgst_percent or 0),
            'sgst_percent': str(first.sgst_percent or 0),
            'igst_percent': str(first.igst_percent or 0),
            'received_date': first.actual_delivery_date.isoformat() if first.actual_delivery_date else (
                first.expected_delivery_date.isoformat() if first.expected_delivery_date else None
            ),
            'items': items,
        })
