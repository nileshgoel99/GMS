from django.db import migrations, models


def copy_primary_email(apps, schema_editor):
    Supplier = apps.get_model('suppliers', 'Supplier')
    for supplier in Supplier.objects.exclude(email='').iterator():
        current = supplier.emails or []
        if any(str(item).strip().lower() == supplier.email.strip().lower() for item in current):
            continue
        supplier.emails = [supplier.email.strip(), *[str(item).strip() for item in current if str(item).strip()]]
        supplier.save(update_fields=['emails'])


class Migration(migrations.Migration):

    dependencies = [
        ('suppliers', '0004_supplier_payment_terms'),
    ]

    operations = [
        migrations.AddField(
            model_name='supplier',
            name='emails',
            field=models.JSONField(
                blank=True,
                default=list,
                help_text='Every email address for this supplier. The first one is also stored in email.',
            ),
        ),
        migrations.RunPython(copy_primary_email, migrations.RunPython.noop),
    ]
