"""Open supplier purchase orders, receipts, delivery dates, and payment schedule."""

from decimal import Decimal
from zoneinfo import ZoneInfo

from django.db import transaction
from django.db.models import Prefetch
from django.utils import timezone

from procurement.models import PurchaseBill, PurchaseOrder, PurchaseOrderItem
from procurement.payment_due import compute_payment_due_date

from .models import Supplier

IST = ZoneInfo('Asia/Kolkata')
OPEN_STATUSES = ('DRAFT', 'ORDERED', 'PARTIAL')
PENDING_STATUSES = ('ORDERED', 'PARTIAL')
UNPAID_BILL_STATUSES = ('DUE', 'OPEN', 'PARTIAL')
MONEY = Decimal('0.01')
QTY = Decimal('0.01')


def _today():
    return timezone.now().astimezone(IST).date()


def _money(value):
    return f'{Decimal(value or 0).quantize(MONEY)}'


def _qty(value):
    return f'{Decimal(value or 0).quantize(QTY)}'


def _iso(value):
    return value.isoformat() if value else None


def _po_bills(po):
    seen = {}
    for bill in list(po.bills.all()) + list(po.linked_bills.all()):
        if bill.status == 'CANCELLED' or bill.id in seen:
            continue
        seen[bill.id] = bill
    return list(seen.values())


def _bill_row(bill):
    due = bill.due_date
    balance = bill.balance_due
    return {
        'id': bill.id,
        'internal_ref': bill.internal_ref,
        'bill_number': bill.bill_number,
        'bill_date': _iso(bill.bill_date),
        'due_date': _iso(due),
        'payment_terms': bill.payment_terms or '',
        'status': bill.status,
        'total_amount': _money(bill.total_amount),
        'amount_paid': _money(bill.amount_paid),
        'balance_due': _money(balance),
        'purchase_order_ids': [po.id for po in bill.linked_pos()],
    }


def _purchase_entries(line):
    """Purchase bills that recorded a receipt of this line. Drafts and cancellations are omitted."""
    grouped = {}
    for bill_line in line.bill_lines.all():
        bill = bill_line.bill
        if bill is None or bill.status in ('CANCELLED', 'DRAFT'):
            continue
        billed = Decimal(bill_line.quantity_billed or 0)
        if billed <= 0:
            continue
        row = grouped.get(bill.id)
        if row is None:
            grouped[bill.id] = {
                'id': bill.id,
                'bill_number': (bill.bill_number or '').strip() or bill.internal_ref,
                'internal_ref': bill.internal_ref,
                'bill_date': _iso(bill.bill_date),
                'quantity': billed,
                'unit': (bill_line.unit or line.unit or '').strip(),
            }
        else:
            row['quantity'] += billed
    entries = sorted(grouped.values(), key=lambda row: (row['bill_date'] or '', row['id']))
    for row in entries:
        row['quantity'] = _qty(row['quantity'])
    return entries


def _line_row(line):
    ordered = Decimal(line.quantity_ordered or 0)
    received = Decimal(line.quantity_received or 0)
    pending = ordered - received
    if pending < 0:
        pending = Decimal('0')
    return {
        'id': line.id,
        'particulars': line.particulars or (line.trim.name if line.trim_id else ''),
        'unit': line.unit or '',
        'quantity_ordered': _qty(ordered),
        'quantity_received': _qty(received),
        'quantity_pending': _qty(pending),
        'quantity_closed_without_stock': _qty(line.quantity_closed_without_stock or 0),
        'purchase_entries': _purchase_entries(line),
    }


def _po_row(po, today):
    lines = [_line_row(line) for line in po.items.all()]
    delivery = po.expected_delivery_date
    days = (delivery - today).days if delivery else None
    overdue = bool(delivery and delivery < today and po.status in PENDING_STATUSES)
    payment_due = compute_payment_due_date(po)
    bills = sorted(_po_bills(po), key=lambda bill: (bill.due_date or today, bill.bill_number))
    received_lines = sum(1 for line in lines if Decimal(line['quantity_pending']) <= 0 and Decimal(line['quantity_ordered']) > 0)
    return {
        'id': po.id,
        'po_number': po.po_number,
        'status': po.status,
        'order_date': _iso(po.order_date),
        'expected_delivery_date': _iso(delivery),
        'actual_delivery_date': _iso(po.actual_delivery_date),
        'days_until_delivery': days,
        'overdue': overdue,
        'payment_terms': po.payment_terms or '',
        'payment_due_date': _iso(payment_due),
        'total_amount': _money(po.total_amount),
        'line_count': len(lines),
        'lines_received': received_lines,
        'lines': lines,
        'bills': [_bill_row(bill) for bill in bills],
    }


def _po_on_supplier(po, supplier):
    if po.supplier_id == supplier.id:
        return True
    name = supplier.name.strip().casefold()
    return not po.supplier_id and (po.vendor_name or '').strip().casefold() == name


def mark_line_received_without_stock(supplier, line_id):
    """Close the open quantity on one PO line without posting it to stock.

    Returns (line, error). error is 'missing' when the line is not on this
    supplier, a sentence when the line cannot be closed, or None on success.
    """
    try:
        line_id = int(line_id)
    except (TypeError, ValueError):
        return None, 'missing'

    with transaction.atomic():
        line = (
            PurchaseOrderItem.objects
            .select_for_update()
            .select_related('po')
            .filter(pk=line_id)
            .first()
        )
        if line is None or not _po_on_supplier(line.po, supplier):
            return None, 'missing'
        if line.po.status not in PENDING_STATUSES:
            return None, 'Only an open purchase order can be marked received.'
        ordered = Decimal(line.quantity_ordered or 0)
        received = Decimal(line.quantity_received or 0)
        pending = ordered - received
        if pending <= 0:
            return None, 'This item is already fully received.'
        line.quantity_closed_without_stock = (line.quantity_closed_without_stock or Decimal('0')) + pending
        line.quantity_received = ordered
        line.save(update_fields=['quantity_closed_without_stock', 'quantity_received', 'updated_at'])
        PurchaseOrder.objects.get(pk=line.po_id).update_status()
    line.refresh_from_db()
    return line, None


def build_supplier_dashboard(today=None, supplier_id=None):
    today = today or _today()
    def open_bills():
        return PurchaseBill.objects.exclude(status='CANCELLED').prefetch_related('purchase_orders', 'purchase_order')

    orders = (
        PurchaseOrder.objects
        .filter(status__in=OPEN_STATUSES)
        .select_related('supplier')
        .prefetch_related(
            'items__trim',
            'items__bill_lines__bill',
            Prefetch('bills', queryset=open_bills()),
            Prefetch('linked_bills', queryset=open_bills()),
        )
        .order_by('expected_delivery_date', 'po_number')
    )

    suppliers = list(Supplier.objects.all().order_by('name'))
    by_id = {supplier.id: supplier for supplier in suppliers}
    by_name = {}
    for supplier in suppliers:
        by_name.setdefault(supplier.name.strip().casefold(), supplier)

    grouped = {supplier.id: [] for supplier in suppliers}
    unlinked = []
    for po in orders:
        supplier = po.supplier if po.supplier_id in by_id else None
        if supplier is None:
            supplier = by_name.get((po.vendor_name or '').strip().casefold())
        if supplier is None:
            unlinked.append(po)
        else:
            grouped[supplier.id].append(po)

    supplier_bills = (
        PurchaseBill.objects
        .filter(status__in=UNPAID_BILL_STATUSES)
        .select_related('supplier', 'purchase_order')
        .prefetch_related('purchase_orders')
        .order_by('due_date', 'bill_number')
    )
    bills_by_supplier = {}
    for bill in supplier_bills:
        if bill.balance_due <= 0 or not bill.supplier_id:
            continue
        bills_by_supplier.setdefault(bill.supplier_id, []).append(bill)

    def pack(supplier, pos):
        rows = [_po_row(po, today) for po in pos]
        rows.sort(key=lambda row: (
            0 if row['overdue'] else 1,
            0 if row['status'] in PENDING_STATUSES else 1,
            row['expected_delivery_date'] or '9999-99-99',
            row['po_number'],
        ))
        pending = [row for row in rows if row['status'] in PENDING_STATUSES]
        schedule = [_bill_row(bill) for bill in bills_by_supplier.get(getattr(supplier, 'id', None), [])]
        schedule.sort(key=lambda row: (row['due_date'] or '9999-99-99', row['bill_number']))
        balance = sum((Decimal(row['balance_due']) for row in schedule), Decimal('0'))
        if supplier is not None and hasattr(supplier, 'email_addresses'):
            addresses = supplier.email_addresses()
        else:
            primary = (getattr(supplier, 'email', '') or '').strip()
            addresses = [primary] if primary else []
        return {
            'id': getattr(supplier, 'id', None),
            'name': supplier.name if supplier else 'Not linked to a supplier',
            'city': getattr(supplier, 'city', '') or '',
            'country': getattr(supplier, 'country', '') or '',
            'contact_person': getattr(supplier, 'contact_person', '') or '',
            'phone': getattr(supplier, 'phone', '') or '',
            'email': addresses[0] if addresses else '',
            'emails': addresses,
            'payment_terms': getattr(supplier, 'payment_terms', '') or '',
            'pending_po_count': len(pending),
            'overdue_po_count': sum(1 for row in pending if row['overdue']),
            'open_value': _money(sum((Decimal(row['total_amount']) for row in pending), Decimal('0'))),
            'balance_due': _money(balance),
            'payment_schedule': schedule,
            'purchase_orders': rows,
        }

    sections = []
    for supplier in suppliers:
        pos = grouped.get(supplier.id) or []
        if not pos and supplier.id not in bills_by_supplier:
            continue
        sections.append(pack(supplier, pos))
    if unlinked:
        sections.append(pack(None, unlinked))

    if supplier_id is not None:
        try:
            supplier = Supplier.objects.filter(pk=supplier_id).first()
        except (TypeError, ValueError):
            return None
        if supplier is None:
            return None
        name_key = supplier.name.strip().casefold()
        own_orders = []
        for po in orders:
            if po.supplier_id == supplier.id:
                own_orders.append(po)
            elif not po.supplier_id and (po.vendor_name or '').strip().casefold() == name_key:
                own_orders.append(po)
        return _payload([pack(supplier, own_orders)], today, single=True)

    sections.sort(key=lambda row: (-row['overdue_po_count'], -row['pending_po_count'], row['name'].casefold()))
    return _payload(sections, today, single=False)


def _payload(sections, today, single):
    pending_pos = [po for section in sections for po in section['purchase_orders'] if po['status'] in PENDING_STATUSES]
    lines_open = 0
    for po in pending_pos:
        lines_open += sum(1 for line in po['lines'] if Decimal(line['quantity_pending']) > 0)
    balance = sum((Decimal(section['balance_due']) for section in sections), Decimal('0'))

    summary = {
        'pending_po_count': len(pending_pos),
        'overdue_po_count': sum(1 for po in pending_pos if po['overdue']),
        'lines_still_open': lines_open,
        'balance_due': _money(balance),
    }
    body = {'as_of': today.isoformat(), 'summary': summary}
    if single:
        body['supplier'] = sections[0]
        return body
    summary['supplier_count'] = sum(
        1 for section in sections if section['pending_po_count'] or Decimal(section['balance_due']) > 0
    )
    body['suppliers'] = sections
    return body
