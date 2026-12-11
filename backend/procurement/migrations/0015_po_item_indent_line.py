from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ('orders', '0038_pi_dispatch_proof'),
        ('procurement', '0014_purchasebill_due_status'),
    ]

    operations = [
        migrations.AddField(
            model_name='purchaseorderitem',
            name='indent_trim_line',
            field=models.ForeignKey(
                blank=True,
                help_text='The indent trim row this order is for. Other rows of the same trim stay unordered.',
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='supplier_po_lines',
                to='orders.indenttrimline',
            ),
        ),
        migrations.AddField(
            model_name='purchaseorderitem',
            name='indent_fabric_line',
            field=models.ForeignKey(
                blank=True,
                help_text='The indent fabric row this order is for.',
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name='supplier_po_lines',
                to='orders.indentfabricline',
            ),
        ),
    ]
