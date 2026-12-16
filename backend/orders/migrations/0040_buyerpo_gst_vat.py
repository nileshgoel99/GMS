from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('orders', '0039_dispatch_email_log'),
    ]

    operations = [
        migrations.AddField(
            model_name='buyerpo',
            name='include_tax',
            field=models.BooleanField(
                default=False,
                help_text='Add GST for an Indian client or VAT for an Australian client',
            ),
        ),
        migrations.AddField(
            model_name='buyerpo',
            name='tax_kind',
            field=models.CharField(
                blank=True,
                default='',
                help_text='GST or VAT, set from the client country when tax is included',
                max_length=8,
            ),
        ),
        migrations.AddField(
            model_name='buyerpo',
            name='tax_percent',
            field=models.DecimalField(
                blank=True,
                decimal_places=2,
                help_text='GST or VAT percent added after discounts',
                max_digits=5,
                null=True,
            ),
        ),
    ]
