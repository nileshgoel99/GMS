from decimal import Decimal, ROUND_HALF_UP

from django.db.models import Sum
from rest_framework import serializers

from suppliers.models import Supplier
from .models import (
    PurchaseOrder, PurchaseOrderItem, POReceipt, POReceiptItem,
    PurchaseBill, PurchaseBillLine, PurchaseBillDocument,
)
from .po_numbering import next_supplier_po_number
from .bill_numbering import next_purchase_bill_ref
from .payment_due import compute_payment_due_date, compute_bill_due_date, parse_payment_days
from .stock_receive import post_purchase_bill_to_stock, reverse_purchase_bill_stock
from .supplier_terms import (
    ensure_same_supplier,
    fixed_supplier_payment_terms,
    remember_supplier_payment_terms,
)
from inventory.models import InventoryLog
from inventory.serializers import InventoryItemListSerializer


def _sync_supplier_fields(validated_data):
    supplier = validated_data.get('supplier')
    if not supplier:
        return validated_data
    if not isinstance(supplier, Supplier):
        supplier = Supplier.objects.get(pk=supplier)
    validated_data['supplier'] = supplier
    validated_data['vendor_name'] = supplier.name
    validated_data['vendor_address'] = '\n'.join(filter(None, [
        supplier.address,
        supplier.city,
        supplier.state_province,
        supplier.postal_code,
        supplier.country,
    ]))
    addresses = supplier.email_addresses()
    if addresses:
        validated_data['vendor_email'] = addresses[0]
    if supplier.phone:
        validated_data['vendor_phone'] = supplier.phone
    if supplier.contact_person and not validated_data.get('attention'):
        validated_data['attention'] = supplier.contact_person
    if not (validated_data.get('payment_terms') or '').strip() and (supplier.payment_terms or '').strip():
        validated_data['payment_terms'] = supplier.payment_terms.strip()
    return validated_data


def _sync_reference_strings(validated_data, instance=None):
    """
    Store PI / Buyer PO as free-text numbers.
    Optional FKs may be set when the user picks an existing record; they are never
    required, and typed values are never used to create new PI / Buyer PO rows.
    """
    pi = validated_data['pi'] if 'pi' in validated_data else (instance.pi if instance else None)
    buyer_po = validated_data['buyer_po'] if 'buyer_po' in validated_data else (
        instance.buyer_po if instance else None
    )

    if 'pi_number' in validated_data:
        pi_number = (validated_data.get('pi_number') or '').strip()
    elif instance is not None:
        pi_number = (instance.pi_number or '').strip()
    else:
        pi_number = ''
    if not pi_number and pi is not None:
        pi_number = getattr(pi, 'pi_number', '') or ''
    validated_data['pi_number'] = pi_number

    if 'reference_number' in validated_data:
        reference_number = (validated_data.get('reference_number') or '').strip()
    elif instance is not None:
        reference_number = (instance.reference_number or '').strip()
    else:
        reference_number = ''
    if not reference_number and buyer_po is not None:
        reference_number = getattr(buyer_po, 'po_number', '') or ''
    validated_data['reference_number'] = reference_number
    return validated_data


def _display_pi_number(obj):
    numbers = [p.pi_number for p in obj.reference_pis.all() if p.pi_number]
    if numbers:
        return ', '.join(numbers)
    return (obj.pi_number or '').strip() or (obj.pi.pi_number if obj.pi_id else '')


def _display_buyer_po_number(obj):
    numbers = [b.po_number for b in obj.reference_buyer_pos.all() if b.po_number]
    if numbers:
        return ', '.join(numbers)
    return (obj.reference_number or '').strip() or (obj.buyer_po.po_number if obj.buyer_po_id else '')


def _apply_reference_pis(po, pi_ids):
    """Link selected PIs and the buyer POs that belong to them."""
    from orders.models import BuyerPO, ProformaInvoice

    by_id = {p.id: p for p in ProformaInvoice.objects.filter(pk__in=pi_ids or [])}
    ordered = [by_id[i] for i in (pi_ids or []) if i in by_id]
    po.reference_pis.set(ordered)
    buyer_pos = list(
        BuyerPO.objects.filter(pi_id__in=[p.id for p in ordered]).order_by('po_number', 'id')
    )
    po.reference_buyer_pos.set(buyer_pos)
    po.pi = ordered[0] if ordered else None
    po.buyer_po = buyer_pos[0] if buyer_pos else None
    po.pi_number = ', '.join(p.pi_number for p in ordered if p.pi_number)
    po.reference_number = ', '.join(b.po_number for b in buyer_pos if b.po_number)
    po.save(update_fields=['pi', 'buyer_po', 'pi_number', 'reference_number', 'updated_at'])


class PurchaseOrderItemSerializer(serializers.ModelSerializer):
    item_details = InventoryItemListSerializer(source='item', read_only=True)
    trim_name = serializers.CharField(source='trim.name', read_only=True)
    quantity_pending = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)

    class Meta:
        model = PurchaseOrderItem
        fields = '__all__'
        read_only_fields = ('po', 'quantity_received', 'total_price', 'created_at', 'updated_at')

    def validate(self, attrs):
        if not attrs.get('item') and not attrs.get('trim') and not (attrs.get('particulars') or '').strip():
            raise serializers.ValidationError('Each line needs a trim, inventory item, or particulars description.')
        return attrs


class PurchaseOrderSerializer(serializers.ModelSerializer):
    items = PurchaseOrderItemSerializer(many=True, required=False)
    created_by_name = serializers.CharField(source='created_by.username', read_only=True)
    buyer_po_number = serializers.SerializerMethodField()
    supplier_name = serializers.CharField(source='supplier.name', read_only=True)
    payment_due_date = serializers.SerializerMethodField()
    reference_pi_ids = serializers.ListField(
        child=serializers.IntegerField(), required=False, write_only=True,
    )
    reference_pis_detail = serializers.SerializerMethodField()
    indent_number = serializers.SerializerMethodField()
    reference_buyer_pos_detail = serializers.SerializerMethodField()

    class Meta:
        model = PurchaseOrder
        fields = '__all__'
        read_only_fields = (
            'created_by', 'created_at', 'updated_at',
            'subtotal', 'cgst_amount', 'sgst_amount', 'igst_amount', 'round_off', 'total_amount',
            'reference_pis', 'reference_buyer_pos', 'buyer_po',
        )

    def get_buyer_po_number(self, obj):
        return _display_buyer_po_number(obj)

    def get_indent_number(self, obj):
        return obj.indent.indent_number if obj.indent_id else ''

    def get_reference_pis_detail(self, obj):
        return [
            {'id': p.id, 'pi_number': p.pi_number, 'client_name': p.client_name}
            for p in obj.reference_pis.all()
        ]

    def get_reference_buyer_pos_detail(self, obj):
        return [
            {'id': b.id, 'po_number': b.po_number, 'buyer_name': b.buyer_name}
            for b in obj.reference_buyer_pos.all()
        ]

    def get_payment_due_date(self, obj):
        due = compute_payment_due_date(obj)
        return due.isoformat() if due else None

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['pi_number'] = _display_pi_number(instance)
        data['buyer_po_number'] = _display_buyer_po_number(instance)
        return data

    def create(self, validated_data):
        items_data = validated_data.pop('items', [])
        pi_ids = validated_data.pop('reference_pi_ids', None)
        if pi_ids is not None:
            validated_data.pop('buyer_po', None)
            validated_data.pop('pi', None)
        validated_data = _sync_supplier_fields(validated_data)
        validated_data = _sync_reference_strings(validated_data)
        if not (validated_data.get('po_number') or '').strip():
            validated_data['po_number'] = next_supplier_po_number()['po_number']
        validated_data['status'] = 'ORDERED'
        po = PurchaseOrder.objects.create(**validated_data)
        for idx, item_data in enumerate(items_data, start=1):
            item_data.pop('id', None)
            item_data.pop('po', None)
            if not item_data.get('serial_no'):
                item_data['serial_no'] = idx
            PurchaseOrderItem.objects.create(po=po, **item_data)
        if pi_ids is not None:
            _apply_reference_pis(po, pi_ids)
        po.recalculate_totals()
        remember_supplier_payment_terms(po.supplier, po.payment_terms)
        return po

    def update(self, instance, validated_data):
        items_data = validated_data.pop('items', None)
        pi_ids = validated_data.pop('reference_pi_ids', None)
        if pi_ids is not None:
            validated_data.pop('buyer_po', None)
            validated_data.pop('pi', None)
        validated_data = _sync_supplier_fields(validated_data)
        validated_data = _sync_reference_strings(validated_data, instance)

        validated_data['status'] = 'ORDERED'

        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        instance.save()

        if items_data is not None:
            instance.items.all().delete()
            for idx, item_data in enumerate(items_data, start=1):
                item_data.pop('id', None)
                item_data.pop('po', None)
                if not item_data.get('serial_no'):
                    item_data['serial_no'] = idx
                PurchaseOrderItem.objects.create(po=instance, **item_data)

        if pi_ids is not None:
            _apply_reference_pis(instance, pi_ids)
        instance.recalculate_totals()
        remember_supplier_payment_terms(instance.supplier, instance.payment_terms)
        return instance


class PurchaseOrderListSerializer(serializers.ModelSerializer):
    created_by_name = serializers.CharField(source='created_by.username', read_only=True)
    buyer_po_number = serializers.SerializerMethodField()
    supplier_name = serializers.CharField(source='supplier.name', read_only=True)
    items_count = serializers.SerializerMethodField()
    payment_due_date = serializers.SerializerMethodField()

    class Meta:
        model = PurchaseOrder
        fields = [
            'id', 'po_number', 'vendor_name', 'supplier', 'supplier_name',
            'order_date', 'expected_delivery_date', 'payment_due_date', 'payment_terms',
            'transport_paid_by', 'status', 'subtotal', 'total_amount', 'reference_number',
            'pi', 'pi_number', 'buyer_po', 'buyer_po_number',
            'vendor_email', 'reminder_count', 'last_reminder_at',
            'created_by_name', 'items_count', 'created_at',
        ]

    def get_buyer_po_number(self, obj):
        return _display_buyer_po_number(obj)

    def get_items_count(self, obj):
        return obj.items.count()

    def get_payment_due_date(self, obj):
        due = compute_payment_due_date(obj)
        return due.isoformat() if due else None

    def to_representation(self, instance):
        data = super().to_representation(instance)
        data['pi_number'] = _display_pi_number(instance)
        data['buyer_po_number'] = _display_buyer_po_number(instance)
        return data

class POReceiptItemSerializer(serializers.ModelSerializer):
    po_item_details = serializers.SerializerMethodField()

    class Meta:
        model = POReceiptItem
        fields = '__all__'
        read_only_fields = ('created_at',)

    def get_po_item_details(self, obj):
        po_item = obj.po_item
        if po_item.item_id:
            return {
                'item_code': po_item.item.item_code,
                'item_name': po_item.item.name,
                'quantity_ordered': po_item.quantity_ordered,
                'quantity_pending': po_item.quantity_pending,
            }
        return {
            'item_code': '',
            'item_name': po_item.particulars or (po_item.trim.name if po_item.trim_id else ''),
            'quantity_ordered': po_item.quantity_ordered,
            'quantity_pending': po_item.quantity_pending,
        }


class POReceiptSerializer(serializers.ModelSerializer):
    items = POReceiptItemSerializer(many=True)
    created_by_name = serializers.CharField(source='created_by.username', read_only=True)
    po_number = serializers.CharField(source='po.po_number', read_only=True)

    class Meta:
        model = POReceipt
        fields = '__all__'
        read_only_fields = ('created_by', 'created_at')

    def create(self, validated_data):
        items_data = validated_data.pop('items')
        receipt = POReceipt.objects.create(**validated_data)

        for item_data in items_data:
            po_item = item_data['po_item']
            quantity = item_data['quantity_received']

            POReceiptItem.objects.create(receipt=receipt, **item_data)

            po_item.quantity_received += quantity
            po_item.save()

            if po_item.item_id:
                from inventory.models import InventoryLog

                InventoryLog.objects.create(
                    item=po_item.item,
                    transaction_type='RECEIVE',
                    quantity=quantity,
                    reference_type='PO',
                    reference_id=str(receipt.po.id),
                    reference_number=receipt.receipt_number,
                    vendor_supplier=receipt.po.vendor_name,
                    unit_cost=po_item.unit_price,
                    stock_before=po_item.item.current_stock,
                    stock_after=po_item.item.current_stock + quantity,
                    created_by=self.context['request'].user,
                )

                po_item.item.current_stock += quantity
                po_item.item.save()

        receipt.po.update_status()

        return receipt


class RoundedDecimalField(serializers.DecimalField):
    """Keep the field's decimal places. Extra digits are rounded, not rejected."""

    def validate_precision(self, value):
        if self.decimal_places is not None:
            quantum = Decimal('1').scaleb(-self.decimal_places)
            value = value.quantize(quantum, rounding=ROUND_HALF_UP)
        return super().validate_precision(value)


class PurchaseBillLineSerializer(serializers.ModelSerializer):
    quantity_billed = RoundedDecimalField(max_digits=12, decimal_places=2)
    unit_price = RoundedDecimalField(max_digits=11, decimal_places=3, required=False)
    total_price = RoundedDecimalField(max_digits=12, decimal_places=2, required=False)
    trim_name = serializers.CharField(source='trim.name', read_only=True)
    po_number = serializers.SerializerMethodField()
    quantity_ordered = serializers.SerializerMethodField()
    quantity_received_previous = serializers.SerializerMethodField()

    class Meta:
        model = PurchaseBillLine
        fields = [
            'id', 'bill', 'po_item', 'po_number', 'serial_no', 'trim', 'trim_name', 'particulars', 'hsn_code',
            'quantity_billed', 'quantity_ordered', 'quantity_received_previous',
            'unit', 'unit_price', 'total_price',
        ]
        read_only_fields = (
            'bill', 'quantity_ordered', 'quantity_received_previous',
            'trim_name', 'po_number',
        )

    def get_po_number(self, obj):
        po_item = obj.po_item
        if po_item is not None and po_item.po_id:
            return po_item.po.po_number
        return ''

    def get_quantity_ordered(self, obj):
        if obj.po_item_id:
            return obj.po_item.quantity_ordered
        return None

    def get_quantity_received_previous(self, obj):
        if not obj.po_item_id:
            return None
        prev = (obj.po_item.quantity_received or Decimal('0')) - (obj.quantity_billed or Decimal('0'))
        return max(Decimal('0'), prev)

    def validate(self, attrs):
        if not attrs.get('trim') and not (attrs.get('particulars') or '').strip():
            raise serializers.ValidationError('Each line needs a trim or particulars description.')
        return attrs


def _clean_bill_line_data(item_data):
    """Drop read-only line fields. Return an entered amount for lines with no PO."""
    item_data = {**item_data}
    entered_amount = item_data.pop('total_price', None)
    for key in (
        'quantity_ordered', 'quantity_received_previous', 'trim_name', 'po_number', 'po_id',
        'id', 'bill',
    ):
        item_data.pop(key, None)
    po_item = item_data.get('po_item')
    po_item_id = getattr(po_item, 'id', po_item)
    if po_item_id or entered_amount in (None, ''):
        entered_amount = None
    return item_data, entered_amount


def _should_post_bill_stock(bill):
    return bill.status not in ('DRAFT', 'CANCELLED')


def _default_bill_due_date(validated_data):
    """Compute purchase-bill due date from payment terms + bill/received date."""
    if validated_data.get('due_date'):
        return validated_data['due_date']

    po = validated_data.get('purchase_order')
    if po and not hasattr(po, 'payment_terms'):
        from .models import PurchaseOrder
        try:
            po = PurchaseOrder.objects.get(pk=po)
        except PurchaseOrder.DoesNotExist:
            po = None

    terms = (validated_data.get('payment_terms') or '').strip()
    if not terms and po is not None:
        terms = (po.payment_terms or '').strip()

    bill_date = validated_data.get('bill_date')
    received = validated_data.get('received_date') or bill_date
    days = parse_payment_days(terms)
    if days is not None:
        terms_u = terms.upper()
        # Receipt/delivery-linked terms use goods date; otherwise invoice/bill date.
        if any(k in terms_u for k in ('DELIVERY', 'RECEIPT', 'GRN', 'DISPATCH', 'SUPPLY')):
            base = received or bill_date
        else:
            base = bill_date or received
        if base:
            from datetime import timedelta
            return base + timedelta(days=days)

    # Fallback: keep previous PO-anchor behaviour when terms are free text without days
    if po and received:
        class _Anchor:
            payment_terms = terms
            order_date = bill_date or po.order_date
            expected_delivery_date = received
            actual_delivery_date = received
        due = compute_payment_due_date(_Anchor())
        if due:
            return due
    return bill_date


class PurchaseBillDocumentSerializer(serializers.ModelSerializer):
    file_url = serializers.SerializerMethodField()
    file_name = serializers.SerializerMethodField()
    uploaded_by_name = serializers.CharField(source='uploaded_by.username', read_only=True)
    display_label = serializers.CharField(read_only=True)

    class Meta:
        model = PurchaseBillDocument
        fields = [
            'id', 'document_type', 'label', 'display_label',
            'file', 'file_url', 'file_name', 'uploaded_at', 'uploaded_by_name',
        ]
        read_only_fields = fields

    def get_file_url(self, obj):
        if not obj.file:
            return None
        request = self.context.get('request')
        if request:
            return request.build_absolute_uri(obj.file.url)
        return obj.file.url

    def get_file_name(self, obj):
        if not obj.file:
            return ''
        return obj.file.name.rsplit('/', 1)[-1]


def _apply_bill_purchase_orders(bill, pos):
    if pos is None:
        return
    pos = list(pos)
    bill.purchase_orders.set(pos)
    primary_id = pos[0].id if pos else None
    if bill.purchase_order_id != primary_id:
        bill.purchase_order_id = primary_id
        bill.save(update_fields=['purchase_order', 'updated_at'])


class PurchaseBillSerializer(serializers.ModelSerializer):
    items = PurchaseBillLineSerializer(many=True, required=False)
    documents = PurchaseBillDocumentSerializer(many=True, read_only=True)
    created_by_name = serializers.CharField(source='created_by.username', read_only=True)
    supplier_name_display = serializers.CharField(source='supplier.name', read_only=True)
    po_number = serializers.SerializerMethodField()
    linked_pos = serializers.SerializerMethodField()
    balance_due = serializers.SerializerMethodField()
    payment_due_date = serializers.SerializerMethodField()

    class Meta:
        model = PurchaseBill
        fields = '__all__'
        read_only_fields = (
            'created_by', 'created_at', 'updated_at',
            'subtotal', 'cgst_amount', 'sgst_amount', 'igst_amount', 'round_off', 'total_amount',
        )
        extra_kwargs = {
            'internal_ref': {'required': False, 'allow_blank': True},
        }

    def get_po_number(self, obj):
        return ', '.join(po.po_number for po in obj.linked_pos() if po.po_number)

    def get_linked_pos(self, obj):
        return [
            {
                'id': po.id,
                'po_number': po.po_number,
                'vendor_name': po.vendor_name,
                'supplier': po.supplier_id,
                'payment_terms': (po.payment_terms or '').strip(),
            }
            for po in obj.linked_pos()
        ]

    def get_balance_due(self, obj):
        return str(obj.balance_due)

    def get_payment_due_date(self, obj):
        due = compute_bill_due_date(obj)
        return due.isoformat() if due else None

    def validate(self, attrs):
        if not (attrs.get('internal_ref') or '').strip():
            attrs.pop('internal_ref', None)
        if 'purchase_orders' not in attrs:
            return attrs
        pos = list(attrs.get('purchase_orders') or [])
        ensure_same_supplier(pos)
        if pos:
            primary = pos[0]
            current = attrs.get('purchase_order')
            current_id = getattr(current, 'id', current)
            if current_id not in {po.id for po in pos}:
                attrs['purchase_order'] = primary
            if not attrs.get('supplier') and primary.supplier_id:
                attrs['supplier'] = primary.supplier
            if not (attrs.get('supplier_name') or '').strip():
                attrs['supplier_name'] = primary.vendor_name
        else:
            attrs['purchase_order'] = None
        if not (attrs.get('payment_terms') or '').strip():
            supplier = attrs.get('supplier')
            if supplier is not None and not hasattr(supplier, 'payment_terms'):
                supplier = Supplier.objects.filter(pk=supplier).first()
            attrs['payment_terms'] = fixed_supplier_payment_terms(supplier, pos)
        return attrs

    def create(self, validated_data):
        items_data = validated_data.pop('items', [])
        pos = validated_data.pop('purchase_orders', None)
        supplier = validated_data.get('supplier')
        if supplier and not validated_data.get('supplier_name'):
            validated_data['supplier_name'] = supplier.name if hasattr(supplier, 'name') else str(supplier)
        if not (validated_data.get('internal_ref') or '').strip():
            validated_data['internal_ref'] = next_purchase_bill_ref()['internal_ref']
        validated_data['due_date'] = _default_bill_due_date({**validated_data, 'due_date': None})
        if validated_data.get('status') not in ('DRAFT', 'CANCELLED', 'PAID'):
            validated_data['status'] = 'DUE'
        bill = PurchaseBill.objects.create(**validated_data)
        if pos is not None:
            _apply_bill_purchase_orders(bill, pos)
        elif bill.purchase_order_id:
            bill.purchase_orders.add(bill.purchase_order_id)
        entered_amounts = {}
        for idx, item_data in enumerate(items_data, start=1):
            item_data, entered_amount = _clean_bill_line_data(item_data)
            if not item_data.get('serial_no'):
                item_data['serial_no'] = idx
            line = PurchaseBillLine.objects.create(bill=bill, **item_data)
            if entered_amount is not None:
                entered_amounts[line.id] = entered_amount
        bill.recalculate_totals(entered_amounts=entered_amounts)
        if bill.status != 'DRAFT':
            bill.sync_payment_status()
        if _should_post_bill_stock(bill):
            post_purchase_bill_to_stock(bill, self.context['request'].user)
        remember_supplier_payment_terms(bill.supplier, bill.payment_terms)
        return bill

    def update(self, instance, validated_data):
        items_data = validated_data.pop('items', None)
        pos = validated_data.pop('purchase_orders', None)
        supplier = validated_data.get('supplier', instance.supplier)
        if supplier and not validated_data.get('supplier_name'):
            validated_data['supplier_name'] = supplier.name if hasattr(supplier, 'name') else instance.supplier_name
        merged = {**{f.name: getattr(instance, f.name) for f in instance._meta.fields}, **validated_data, 'due_date': None}
        validated_data['due_date'] = _default_bill_due_date(merged)

        if InventoryLog.objects.filter(reference_type='BILL', reference_id=str(instance.id)).exists():
            reverse_purchase_bill_stock(instance)

        for attr, value in validated_data.items():
            setattr(instance, attr, value)
        instance.save()
        if pos is not None:
            _apply_bill_purchase_orders(instance, pos)

        entered_amounts = None
        if items_data is not None:
            instance.items.all().delete()
            entered_amounts = {}
            for idx, item_data in enumerate(items_data, start=1):
                item_data, entered_amount = _clean_bill_line_data(item_data)
                if not item_data.get('serial_no'):
                    item_data['serial_no'] = idx
                line = PurchaseBillLine.objects.create(bill=instance, **item_data)
                if entered_amount is not None:
                    entered_amounts[line.id] = entered_amount

        instance.recalculate_totals(entered_amounts=entered_amounts)
        if instance.status != 'DRAFT' and instance.status != 'CANCELLED':
            instance.sync_payment_status()
        if _should_post_bill_stock(instance):
            post_purchase_bill_to_stock(instance, self.context['request'].user)
        remember_supplier_payment_terms(instance.supplier, instance.payment_terms)
        return instance


class PurchaseBillListSerializer(serializers.ModelSerializer):
    created_by_name = serializers.CharField(source='created_by.username', read_only=True)
    po_number = serializers.SerializerMethodField()
    balance_due = serializers.SerializerMethodField()
    payment_due_date = serializers.SerializerMethodField()
    items_count = serializers.SerializerMethodField()

    class Meta:
        model = PurchaseBill
        fields = [
            'id', 'internal_ref', 'bill_number', 'supplier', 'supplier_name',
            'purchase_order', 'po_number', 'bill_date', 'received_date',
            'due_date', 'payment_due_date', 'payment_terms', 'status',
            'subtotal', 'total_amount', 'amount_paid', 'balance_due',
            'created_by_name', 'items_count', 'created_at',
        ]

    def get_po_number(self, obj):
        return ', '.join(po.po_number for po in obj.linked_pos() if po.po_number)

    def get_balance_due(self, obj):
        return str(obj.balance_due)

    def get_payment_due_date(self, obj):
        due = compute_bill_due_date(obj)
        return due.isoformat() if due else None

    def get_items_count(self, obj):
        return obj.items.count()

