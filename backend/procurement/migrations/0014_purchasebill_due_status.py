from django.db import migrations, models


def open_bills_to_due(apps, schema_editor):
    PurchaseBill = apps.get_model('procurement', 'PurchaseBill')
    PurchaseBill.objects.filter(status='OPEN').update(status='DUE')


class Migration(migrations.Migration):

    dependencies = [
        ('procurement', '0013_purchaseorder_delivery_reminders'),
    ]

    operations = [
        migrations.AlterField(
            model_name='purchasebill',
            name='status',
            field=models.CharField(
                choices=[
                    ('DRAFT', 'Draft'),
                    ('DUE', 'Due'),
                    ('OPEN', 'Due'),
                    ('PARTIAL', 'Partially Paid'),
                    ('PAID', 'Paid'),
                    ('CANCELLED', 'Cancelled'),
                ],
                default='DRAFT',
                max_length=20,
            ),
        ),
        migrations.RunPython(open_bills_to_due, migrations.RunPython.noop),
    ]
