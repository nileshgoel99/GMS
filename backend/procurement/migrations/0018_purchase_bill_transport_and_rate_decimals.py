from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('procurement', '0017_po_item_closed_without_stock'),
    ]

    operations = [
        migrations.AddField(
            model_name='purchasebill',
            name='transport',
            field=models.CharField(blank=True, default='', help_text='Transporter name', max_length=120),
        ),
        migrations.AddField(
            model_name='purchasebill',
            name='lr_number',
            field=models.CharField(blank=True, default='', help_text='Lorry receipt number', max_length=40),
        ),
        migrations.AddField(
            model_name='purchasebill',
            name='vehicle_number',
            field=models.CharField(blank=True, default='', help_text='Vehicle number', max_length=30),
        ),
        migrations.AlterField(
            model_name='purchasebillline',
            name='unit_price',
            field=models.DecimalField(decimal_places=3, default=0, max_digits=11),
        ),
    ]
