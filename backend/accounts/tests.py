from django.contrib.auth import get_user_model
from django.test import TestCase

from accounts.models import Role
from accounts.serializers import UserCreateSerializer
from orders.dispatch_digest import admin_recipients, supplier_delivery_recipients


class EmailSubscriptionTests(TestCase):
    def test_each_morning_email_goes_only_to_its_subscribers(self):
        User = get_user_model()
        dispatch = User.objects.create_user('dispatch-sub', password='long-enough-password', email='dispatch@example.com')
        incoming = User.objects.create_user('incoming-sub', password='long-enough-password', email='incoming@example.com')
        User.objects.create_superuser('quiet-admin', password='long-enough-password', email='quiet@example.com')
        dispatch.profile.subscribe_dispatch_brief = True
        dispatch.profile.save(update_fields=['subscribe_dispatch_brief', 'updated_at'])
        incoming.profile.subscribe_supplier_deliveries = True
        incoming.profile.save(update_fields=['subscribe_supplier_deliveries', 'updated_at'])

        self.assertEqual(admin_recipients(), ['dispatch@example.com'])
        self.assertEqual(supplier_delivery_recipients(), ['incoming@example.com'])

    def test_subscription_requires_an_email_address(self):
        role = Role.objects.order_by('id').first()
        serializer = UserCreateSerializer(data={
            'username': 'nosubemail',
            'email': '',
            'password': 'long-enough-password',
            'role_id': role.id,
            'subscribe_dispatch_brief': True,
        })
        self.assertFalse(serializer.is_valid())
        self.assertIn('email', serializer.errors)
