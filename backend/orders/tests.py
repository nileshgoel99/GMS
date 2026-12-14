from datetime import date, timedelta
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from botocore.exceptions import ClientError

from orders.dispatch_digest import buyer_pos_due_for_dispatch, render_dispatch_digest
from orders.models import BuyerPO, BuyerPOLine, DispatchEmailLog, ProformaInvoice


class DispatchDigestTests(TestCase):
    def setUp(self):
        self.today = date(2026, 12, 14)

    def _po(self, number, ex_factory, status='IN_PRODUCTION', pi=None):
        return BuyerPO.objects.create(
            po_number=number,
            po_date=self.today,
            buyer_name='SMI INT GROUP LTD',
            currency='USD',
            ex_factory_date=ex_factory,
            total_qty=140,
            total_value=Decimal('980.00'),
            status=status,
            pi=pi,
        )

    def test_window_keeps_overdue_and_drops_later_and_closed_orders(self):
        due = self._po('PO-DUE', self.today + timedelta(days=10))
        overdue = self._po('PO-LATE', self.today - timedelta(days=2))
        self._po('PO-FAR', self.today + timedelta(days=31))
        self._po('PO-SHIPPED', self.today + timedelta(days=3), status='SHIPPED')
        proved = ProformaInvoice.objects.create(
            pi_number='JBI/26-27/99',
            client_name='SMI INT GROUP LTD',
            order_date=self.today,
        )
        proved.dispatch_proof.save('proof.pdf', ContentFile(b'proof'), save=True)
        self._po('PO-PROVED', self.today + timedelta(days=4), pi=proved)

        numbers = list(
            buyer_pos_due_for_dispatch(self.today).values_list('po_number', flat=True)
        )
        self.assertEqual(numbers, ['PO-LATE', 'PO-DUE'])
        self.assertIn(overdue.po_number, numbers)
        self.assertIn(due.po_number, numbers)

    def test_brief_lists_product_codes_as_separate_sizes(self):
        po = self._po('PO787415', self.today + timedelta(days=12))
        BuyerPOLine.objects.create(
            po=po,
            line_number=1,
            item_name='ROKWEAR MARLEY CARGO TROUSER',
            color='BLACK',
            quantity=140,
            line_amount=Decimal('980.00'),
            size_breakdown=[
                {'qty': 120, 'size': '30', 'product_code': 'BK-30-R'},
                {'qty': 20, 'size': '30', 'product_code': 'BK-30-T'},
            ],
        )
        subject, html, text = render_dispatch_digest([po], self.today, 'J B International')
        self.assertIn('1 buyer order', subject)
        self.assertIn('BK-30-R 120', html)
        self.assertIn('BK-30-T 20', html)
        self.assertNotIn('BK-30-R 140', html)
        self.assertIn('SMI INT GROUP LTD', text)
        self.assertIn('USD 980.00', html)


@override_settings(
    AWS_SES_ACCESS_KEY_ID='test-key',
    AWS_SES_SECRET_ACCESS_KEY='test-secret',
    AWS_SES_REGION='ap-south-1',
    AWS_SES_FROM_EMAIL='brief@example.com',
    AWS_SES_FROM_NAME='Weavecore',
)
class DispatchDigestTestEmailApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        User = get_user_model()
        self.admin = User.objects.create_user(username='admin', password='secret', email='admin@example.com')
        self.other = User.objects.create_user(username='shivangi', password='secret', email='shivangi@example.com')

    @patch('boto3.client')
    def test_admin_can_send_the_brief_to_a_chosen_address(self, boto_client):
        boto_client.return_value.send_email.return_value = {'MessageId': 'msg-1'}
        self.client.force_authenticate(self.admin)
        response = self.client.post(
            '/api/orders/dispatch-digest/test/',
            {'email': 'executive@example.com'},
            format='json',
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['recipients'], ['executive@example.com'])
        self.assertEqual(response.data['message_id'], 'msg-1')
        kwargs = boto_client.return_value.send_email.call_args.kwargs
        self.assertEqual(kwargs['Destination']['ToAddresses'], ['executive@example.com'])
        self.assertEqual(kwargs['Source'], 'Weavecore <brief@example.com>')
        log = DispatchEmailLog.objects.get()
        self.assertEqual(log.status, DispatchEmailLog.STATUS_SENT)
        self.assertEqual(log.kind, DispatchEmailLog.KIND_TEST)
        self.assertEqual(log.recipients, ['executive@example.com'])

    @patch('boto3.client')
    def test_a_rejected_send_is_stored_with_the_error(self, boto_client):
        boto_client.return_value.send_email.side_effect = ClientError(
            {'Error': {'Code': 'MessageRejected', 'Message': 'Email address is not verified.'}},
            'SendEmail',
        )
        self.client.force_authenticate(self.admin)
        response = self.client.post(
            '/api/orders/dispatch-digest/test/',
            {'email': 'executive@example.com'},
            format='json',
        )
        self.assertEqual(response.status_code, 400)
        log = DispatchEmailLog.objects.get()
        self.assertEqual(log.status, DispatchEmailLog.STATUS_FAILED)
        self.assertIn('MessageRejected', log.error)
        self.assertIn('not verified', log.error)

    def test_admin_report_lists_sent_and_failed_addresses(self):
        DispatchEmailLog.objects.create(
            kind=DispatchEmailLog.KIND_SCHEDULED,
            status=DispatchEmailLog.STATUS_SENT,
            recipients=['one@example.com', 'two@example.com'],
            from_email='notifications@weavecore.in',
        )
        DispatchEmailLog.objects.create(
            kind=DispatchEmailLog.KIND_TEST,
            status=DispatchEmailLog.STATUS_FAILED,
            recipients=['three@example.com'],
            error='MessageRejected: Email address is not verified.',
        )
        self.client.force_authenticate(self.admin)
        response = self.client.get('/api/orders/dispatch-digest/report/')
        self.assertEqual(response.status_code, 200)
        day = response.data['days'][0]
        self.assertEqual(day['sent_count'], 2)
        self.assertEqual(day['failed_count'], 1)
        errors = [send['error'] for send in day['sends']]
        self.assertIn('MessageRejected: Email address is not verified.', errors)
        addresses = [address for send in day['sends'] for address in send['recipients']]
        self.assertEqual(addresses, ['three@example.com', 'one@example.com', 'two@example.com'])

    def test_other_users_cannot_read_the_report(self):
        self.client.force_authenticate(self.other)
        response = self.client.get('/api/orders/dispatch-digest/report/')
        self.assertEqual(response.status_code, 403)

    def test_other_users_cannot_send_a_test(self):
        self.client.force_authenticate(self.other)
        response = self.client.post(
            '/api/orders/dispatch-digest/test/',
            {'email': 'executive@example.com'},
            format='json',
        )
        self.assertEqual(response.status_code, 403)
