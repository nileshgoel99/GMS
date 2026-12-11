from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('orders', '0038_pi_dispatch_proof'),
        ('procurement', '0015_po_item_indent_line'),
    ]

    operations = [
        migrations.AddField(
            model_name='purchaseorder',
            name='indent',
            field=models.ForeignKey(
                blank=True,
                help_text='Indent this supplier PO is raised against',
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='purchase_orders',
                to='orders.indent',
            ),
        ),
        migrations.AddField(
            model_name='purchaseorderitem',
            name='indent',
            field=models.ForeignKey(
                blank=True,
                help_text='Indent this line is ordered against. Other indents on the same PI stay unordered.',
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='purchase_order_items',
                to='orders.indent',
            ),
        ),
    ]
