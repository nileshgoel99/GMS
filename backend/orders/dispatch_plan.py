"""PIs that still need a dispatch proof.

A PI stays on the plan until someone uploads a packing list or an invoice.
The window is the ex-factory date (linked buyer PO, otherwise the PI delivery
date) on or before today + 30 days, so a date that has already passed stays
open until the proof is uploaded.
"""
from datetime import date, timedelta
from decimal import Decimal

from django.db.models import Min, Q
from django.db.models.functions import Coalesce

from .models import ProformaInvoice

DISPATCH_HORIZON_DAYS = 30


def dispatch_plan_queryset(today=None):
    today = today or date.today()
    horizon = today + timedelta(days=DISPATCH_HORIZON_DAYS)
    return (
        ProformaInvoice.objects
        .exclude(status='CANCELLED')
        .filter(Q(dispatch_proof='') | Q(dispatch_proof__isnull=True))
        .annotate(linked_ex_factory=Min('buyer_pos__ex_factory_date'))
        .annotate(dispatch_on=Coalesce('linked_ex_factory', 'delivery_date'))
        .filter(dispatch_on__isnull=False, dispatch_on__lte=horizon)
        .prefetch_related('lines', 'buyer_pos__lines')
        .order_by('dispatch_on', 'pi_number')
    )


def _plain_qty(value):
    if value in (None, ''):
        return 0
    number = Decimal(str(value))
    if number == number.to_integral():
        return int(number)
    return float(number)


def _size_rows(raw):
    rows = []
    for entry in raw or []:
        if not isinstance(entry, dict):
            continue
        size = str(entry.get('size') or '').strip()
        qty = entry.get('qty')
        if not size and qty in (None, '', 0, '0'):
            continue
        rows.append({'size': size, 'qty': _plain_qty(qty)})
    return rows


def _item_payload(line, qty):
    return {
        'item_code': line.item_code or '',
        'item_name': line.item_name or '',
        'color': getattr(line, 'color', '') or '',
        'quantity': _plain_qty(qty),
        'sizes': _size_rows(line.size_breakdown),
    }


def _pi_items(pi):
    lines = list(pi.lines.all())
    if lines:
        return [_item_payload(line, line.quantity_pcs) for line in lines]
    items = []
    for po in pi.buyer_pos.all():
        items.extend(_item_payload(line, line.quantity) for line in po.lines.all())
    return items


def _buyer_po_payload(pi):
    rows = []
    for po in pi.buyer_pos.all():
        rows.append({
            'id': po.id,
            'po_number': po.po_number or '',
            'ex_factory_date': po.ex_factory_date.isoformat() if po.ex_factory_date else None,
        })
    rows.sort(key=lambda row: row['id'])
    return rows


def dispatch_plan_item(pi, today):
    dispatch_on = pi.dispatch_on
    items = _pi_items(pi)
    return {
        'id': pi.id,
        'pi_number': pi.pi_number,
        'client_name': pi.client_name,
        'buyer_po_number': pi.buyer_po_number or '',
        'garment_type': pi.garment_type or '',
        'quantity': pi.quantity or sum(item['quantity'] for item in items),
        'status': pi.status,
        'ex_factory_date': dispatch_on.isoformat(),
        'days_remaining': (dispatch_on - today).days,
        'buyer_pos': _buyer_po_payload(pi),
        'lines': items,
    }


def dispatch_plan_item_for(pi_id, today=None):
    today = today or date.today()
    pi = dispatch_plan_queryset(today).filter(pk=pi_id).first()
    if not pi:
        return None
    return dispatch_plan_item(pi, today)


def dispatch_plan_payload(today=None):
    today = today or date.today()
    rows = [dispatch_plan_item(pi, today) for pi in dispatch_plan_queryset(today)]
    return {
        'horizon_days': DISPATCH_HORIZON_DAYS,
        'count': len(rows),
        'items': rows,
    }
