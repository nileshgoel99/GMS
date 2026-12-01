from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("orders", "0035_pricing_sheet_date_status"),
    ]

    operations = [
        migrations.AddField(
            model_name="pricingline",
            name="property_values",
            field=models.JSONField(blank=True, default=dict),
        ),
        migrations.AlterField(
            model_name="pricingline",
            name="unit",
            field=models.CharField(blank=True, default="", max_length=80),
        ),
    ]
