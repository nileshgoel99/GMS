from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('orders', '0036_pricing_line_properties'),
    ]

    operations = [
        migrations.AddField(
            model_name='indent',
            name='include_zipper_size',
            field=models.BooleanField(
                default=False,
                help_text='Show a zipper length for each garment size on this indent',
            ),
        ),
        migrations.AddField(
            model_name='indent',
            name='zipper_sizes',
            field=models.JSONField(
                blank=True,
                default=dict,
                help_text='Zipper length per PI line and garment size, e.g. {"12": {"S": "18", "M": "20"}}',
            ),
        ),
    ]
