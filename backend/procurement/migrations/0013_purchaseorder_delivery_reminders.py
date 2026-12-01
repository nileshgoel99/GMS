from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('procurement', '0012_purchasebill_purchase_orders'),
    ]

    operations = [
        migrations.AddField(
            model_name='purchaseorder',
            name='reminder_count',
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.AddField(
            model_name='purchaseorder',
            name='last_reminder_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
