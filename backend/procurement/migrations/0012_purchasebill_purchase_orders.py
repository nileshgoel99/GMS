from django.db import migrations, models


def copy_bill_po_links(apps, schema_editor):
    PurchaseBill = apps.get_model('procurement', 'PurchaseBill')
    for bill in PurchaseBill.objects.exclude(purchase_order_id=None).iterator():
        bill.purchase_orders.add(bill.purchase_order_id)


def backfill_supplier_payment_terms(apps, schema_editor):
    Supplier = apps.get_model('suppliers', 'Supplier')
    PurchaseOrder = apps.get_model('procurement', 'PurchaseOrder')
    PurchaseBill = apps.get_model('procurement', 'PurchaseBill')

    def latest_terms(qs):
        row = qs.exclude(payment_terms__isnull=True).exclude(payment_terms='').first()
        return ((row.payment_terms or '').strip() if row else '')

    for supplier in Supplier.objects.all().iterator():
        terms = latest_terms(
            PurchaseOrder.objects.filter(supplier_id=supplier.id).order_by('-order_date', '-id')
        )
        if not terms:
            terms = latest_terms(
                PurchaseBill.objects.filter(supplier_id=supplier.id).order_by('-bill_date', '-id')
            )
        if not terms and supplier.name:
            terms = latest_terms(
                PurchaseOrder.objects.filter(vendor_name__iexact=supplier.name).order_by('-order_date', '-id')
            )
        if terms:
            supplier.payment_terms = terms[:500]
            supplier.save(update_fields=['payment_terms'])


class Migration(migrations.Migration):

    dependencies = [
        ('procurement', '0011_purchaseorder_reference_pis'),
        ('suppliers', '0004_supplier_payment_terms'),
    ]

    operations = [
        migrations.AddField(
            model_name='purchasebill',
            name='purchase_orders',
            field=models.ManyToManyField(
                blank=True,
                related_name='linked_bills',
                to='procurement.purchaseorder',
            ),
        ),
        migrations.RunPython(copy_bill_po_links, migrations.RunPython.noop),
        migrations.RunPython(backfill_supplier_payment_terms, migrations.RunPython.noop),
    ]
