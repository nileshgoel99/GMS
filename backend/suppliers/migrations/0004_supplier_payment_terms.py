from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('suppliers', '0003_supplier_supplies_in'),
    ]

    operations = [
        migrations.AddField(
            model_name='supplier',
            name='payment_terms',
            field=models.CharField(
                blank=True,
                default='',
                help_text='Payment terms fixed for this supplier, reused on purchase bills',
                max_length=500,
            ),
        ),
    ]
