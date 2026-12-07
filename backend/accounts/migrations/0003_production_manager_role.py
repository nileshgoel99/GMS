from django.db import migrations


def seed_production_manager(apps, schema_editor):
    Role = apps.get_model('accounts', 'Role')
    Role.objects.get_or_create(
        code='PRODUCTION_MANAGER',
        defaults={
            'name': 'Production Manager',
            'description': 'Shop floor and dispatches planned in the next 30 days',
            'is_admin': False,
            'is_system': True,
            'modules': ['dashboard', 'production', 'pi'],
        },
    )


class Migration(migrations.Migration):

    dependencies = [
        ('accounts', '0002_role_model'),
    ]

    operations = [
        migrations.RunPython(seed_production_manager, migrations.RunPython.noop),
    ]
