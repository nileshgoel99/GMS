from django.core.validators import MinValueValidator
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('procurement', '0016_purchaseorder_indent'),
    ]

    operations = [
        migrations.AddField(
            model_name='purchaseorderitem',
            name='quantity_closed_without_stock',
            field=models.DecimalField(
                decimal_places=2,
                default=0,
                help_text='Quantity marked received for old PO tracking, without a stock receipt.',
                max_digits=12,
                validators=[MinValueValidator(0)],
            ),
        ),
    ]
