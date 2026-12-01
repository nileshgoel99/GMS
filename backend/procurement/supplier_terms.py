"""Payment terms belong to the supplier and are reused on later bills."""

from rest_framework import serializers


def ensure_same_supplier(pos):
    """Reject a mix of supplier POs from different suppliers."""
    pos = list(pos or [])
    if len(pos) < 2:
        return
    supplier_ids = {po.supplier_id for po in pos if po.supplier_id}
    if len(supplier_ids) > 1:
        raise serializers.ValidationError({
            'purchase_orders': 'Select supplier POs for the same supplier.',
        })
    if len(supplier_ids) == 1:
        expected = next(
            (po.vendor_name or '').strip().lower()
            for po in pos if po.supplier_id
        )
        for po in pos:
            if po.supplier_id:
                continue
            if (po.vendor_name or '').strip().lower() != expected:
                raise serializers.ValidationError({
                    'purchase_orders': 'Select supplier POs for the same supplier.',
                })
        return
    names = {(po.vendor_name or '').strip().lower() for po in pos}
    names.discard('')
    if len(names) > 1:
        raise serializers.ValidationError({
            'purchase_orders': 'Select supplier POs for the same supplier.',
        })


def fixed_supplier_payment_terms(supplier, pos=()):
    """Terms saved on the supplier, otherwise the latest terms used for them."""
    if supplier is not None:
        stored = (getattr(supplier, 'payment_terms', None) or '').strip()
        if stored:
            return stored
        from .models import PurchaseBill, PurchaseOrder
        po = (
            PurchaseOrder.objects.filter(supplier_id=supplier.id)
            .exclude(payment_terms__isnull=True)
            .exclude(payment_terms='')
            .order_by('-order_date', '-id')
            .first()
        )
        if po and (po.payment_terms or '').strip():
            return po.payment_terms.strip()
        bill = (
            PurchaseBill.objects.filter(supplier_id=supplier.id)
            .exclude(payment_terms='')
            .order_by('-bill_date', '-id')
            .first()
        )
        if bill and (bill.payment_terms or '').strip():
            return bill.payment_terms.strip()
        named = (
            PurchaseOrder.objects.filter(vendor_name__iexact=supplier.name)
            .exclude(payment_terms__isnull=True)
            .exclude(payment_terms='')
            .order_by('-order_date', '-id')
            .first()
        )
        if named and (named.payment_terms or '').strip():
            return named.payment_terms.strip()
    for po in pos:
        text = (getattr(po, 'payment_terms', None) or '').strip()
        if text:
            return text
    return ''


def remember_supplier_payment_terms(supplier, terms):
    """Keep the supplier's terms in step with the latest PO or bill."""
    text = (terms or '').strip()
    if supplier is None or not text:
        return
    if (supplier.payment_terms or '').strip() == text:
        return
    supplier.payment_terms = text[:500]
    supplier.save(update_fields=['payment_terms', 'updated_at'])
