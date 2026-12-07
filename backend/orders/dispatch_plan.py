"""PIs that still need a dispatch proof.

A PI stays on the plan until someone uploads a packing list or an invoice.
The window is the ex-factory date (linked buyer PO, otherwise the PI delivery
date) on or before today + 30 days, so a date that has already passed stays
open until the proof is uploaded.
"""
from datetime import date, timedelta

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
        .order_by('dispatch_on', 'pi_number')
    )


def dispatch_plan_payload(today=None):
    today = today or date.today()
    rows = []
    for pi in dispatch_plan_queryset(today):
        dispatch_on = pi.dispatch_on
        rows.append({
            'id': pi.id,
            'pi_number': pi.pi_number,
            'client_name': pi.client_name,
            'buyer_po_number': pi.buyer_po_number or '',
            'garment_type': pi.garment_type or '',
            'quantity': pi.quantity or 0,
            'status': pi.status,
            'ex_factory_date': dispatch_on.isoformat(),
            'days_remaining': (dispatch_on - today).days,
        })
    return {
        'horizon_days': DISPATCH_HORIZON_DAYS,
        'count': len(rows),
        'items': rows,
    }
