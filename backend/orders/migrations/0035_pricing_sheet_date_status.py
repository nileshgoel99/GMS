from django.db import migrations, models
import django.utils.timezone


class Migration(migrations.Migration):

    dependencies = [
        ("orders", "0034_pricing_fabric_fields"),
    ]

    operations = [
        migrations.AddField(
            model_name="pricingsheet",
            name="priced_on",
            field=models.DateField(default=django.utils.timezone.localdate),
        ),
        migrations.AddField(
            model_name="pricingsheet",
            name="status",
            field=models.CharField(
                choices=[("draft", "Draft"), ("saved", "Saved")],
                default="saved",
                max_length=10,
            ),
        ),
        migrations.AlterField(
            model_name="pricingstyle",
            name="style_name",
            field=models.CharField(blank=True, default="", max_length=300),
        ),
    ]
