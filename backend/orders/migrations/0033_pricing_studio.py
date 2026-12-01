from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):

    dependencies = [
        ("customers", "0001_initial"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("orders", "0032_buyerpo_advance_received"),
    ]

    operations = [
        migrations.CreateModel(
            name="PricingStyleName",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("name", models.CharField(max_length=300)),
                ("name_key", models.CharField(max_length=300, unique=True)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
            ],
            options={"ordering": ["name"]},
        ),
        migrations.CreateModel(
            name="PricingSheet",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("company_name", models.CharField(blank=True, default="", max_length=255)),
                ("notes", models.TextField(blank=True, default="")),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("created_by", models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="pricing_sheets", to=settings.AUTH_USER_MODEL)),
                ("customer", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="pricing_sheets", to="customers.customer")),
            ],
            options={"ordering": ["-updated_at"]},
        ),
        migrations.CreateModel(
            name="PricingStyle",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("style_name", models.CharField(max_length=300)),
                ("sort_order", models.PositiveIntegerField(default=0)),
                ("sheet", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="styles", to="orders.pricingsheet")),
            ],
            options={"ordering": ["sort_order", "id"]},
        ),
        migrations.CreateModel(
            name="PricingCategory",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("name", models.CharField(max_length=120)),
                ("sort_order", models.PositiveIntegerField(default=0)),
                ("style", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="categories", to="orders.pricingstyle")),
            ],
            options={"ordering": ["sort_order", "id"]},
        ),
        migrations.CreateModel(
            name="PricingLine",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("item_name", models.CharField(max_length=500)),
                ("color", models.CharField(blank=True, default="", max_length=120)),
                ("quantity", models.DecimalField(decimal_places=4, default=0, max_digits=14)),
                ("rate", models.DecimalField(decimal_places=4, default=0, max_digits=14)),
                ("unit", models.CharField(blank=True, default="", max_length=40)),
                ("cost", models.DecimalField(decimal_places=2, default=0, max_digits=14)),
                ("sort_order", models.PositiveIntegerField(default=0)),
                ("category", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="lines", to="orders.pricingcategory")),
                ("trim", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="pricing_lines", to="orders.trimmaster")),
            ],
            options={"ordering": ["sort_order", "id"]},
        ),
    ]
