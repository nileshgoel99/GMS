from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("orders", "0033_pricing_studio"),
    ]

    operations = [
        migrations.AddField(
            model_name="pricingline",
            name="gsm",
            field=models.CharField(blank=True, default="", max_length=40),
        ),
        migrations.AddField(
            model_name="pricingline",
            name="roll_width",
            field=models.CharField(blank=True, default="", max_length=40),
        ),
        migrations.AddField(
            model_name="pricingline",
            name="layer",
            field=models.CharField(blank=True, default="", max_length=20),
        ),
        migrations.AlterField(
            model_name="pricingline",
            name="item_name",
            field=models.CharField(blank=True, default="", max_length=500),
        ),
    ]
