import json
from datetime import date, timedelta
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.test import TestCase, override_settings
from rest_framework.exceptions import ValidationError
from rest_framework.test import APIClient

from botocore.exceptions import ClientError

from orders.dispatch_digest import buyer_pos_due_for_dispatch, render_dispatch_digest
from orders.monthly_receipts import clear_usd_inr_cache, monthly_order_receipts, usd_inr_rate
from customers.models import Customer
from orders.models import BuyerPO, BuyerPOLine, DispatchEmailLog, Indent, ProformaInvoice
from orders.indent_numbers import fiscal_year_label, next_indent_number
from orders.serializers import IndentSerializer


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
        self.assertNotIn('USD 980.00', html)
        self.assertNotIn('USD 980.00', text)
        self.assertNotIn('>Value<', html)
        self.assertNotIn('>Amount<', html)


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


class MonthlyOrderReceiptTests(TestCase):
    def _po(self, number, po_date, value, currency='USD', status='RECEIVED'):
        return BuyerPO.objects.create(
            po_number=number,
            po_date=po_date,
            buyer_name='COFRA',
            currency=currency,
            total_value=Decimal(value),
            status=status,
        )

    def test_sums_each_month_and_converts_inr_at_the_current_rate(self):
        today = date(2026, 12, 14)
        self._po('OLD', date(2025, 12, 31), '999')
        self._po('JAN', date(2026, 1, 15), '100')
        self._po('JUN-A', date(2026, 6, 1), '50.50')
        self._po('JUN-B', date(2026, 6, 20), '10')
        self._po('DEC-INR', date(2026, 12, 14), '500', currency='INR')
        self._po('CANCELLED', date(2026, 12, 1), '999', status='CANCELLED')
        rate = {'date': '2026-12-14', 'base': 'USD', 'quote': 'INR', 'rate': '92.29'}

        payload = monthly_order_receipts(today, rate=rate)
        self.assertEqual(payload['currency'], 'USD')
        self.assertEqual(payload['rate']['rate'], '92.29')
        self.assertEqual(len(payload['months']), 12)
        self.assertEqual(payload['months'][0]['key'], '2026-01')
        self.assertEqual(payload['months'][-1]['key'], '2026-12')
        january = payload['months'][0]
        june = payload['months'][5]
        december = payload['months'][-1]
        self.assertEqual(january['value'], '100.00')
        self.assertEqual(january['count'], 1)
        self.assertEqual(june['value'], '60.50')
        self.assertEqual(june['count'], 2)
        self.assertEqual(december['inr'], '500.00')
        self.assertEqual(december['inr_usd'], '5.42')
        self.assertEqual(december['value'], '5.42')
        self.assertEqual(december['count'], 1)

    def test_reads_the_frankfurter_usd_inr_rate(self):
        clear_usd_inr_cache()
        body = json.dumps({'date': '2026-12-14', 'base': 'USD', 'quote': 'INR', 'rate': 92.29}).encode()

        class Response:
            def read(self):
                return body

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        with patch('orders.monthly_receipts.urlopen', return_value=Response()):
            rate = usd_inr_rate()
        self.assertEqual(rate['rate'], '92.29')
        self.assertEqual(rate['date'], '2026-12-14')
        self.assertEqual(rate['base'], 'USD')
        self.assertEqual(rate['quote'], 'INR')
        clear_usd_inr_cache()

    @patch('orders.monthly_receipts.usd_inr_rate', return_value={'date': '2026-12-14', 'base': 'USD', 'quote': 'INR', 'rate': '92.29'})
    def test_only_an_admin_can_read_monthly_receipts(self, _rate):
        User = get_user_model()
        admin = User.objects.create_superuser('admin', 'admin@example.com', 'secret')
        other = User.objects.create_user('shivangi', password='secret')
        client = APIClient()

        client.force_authenticate(other)
        denied = client.get('/api/orders/buyer-pos/monthly-receipts/')
        self.assertEqual(denied.status_code, 403)

        client.force_authenticate(admin)
        allowed = client.get('/api/orders/buyer-pos/monthly-receipts/')
        self.assertEqual(allowed.status_code, 200)
        self.assertEqual(len(allowed.data['months']), 12)
        self.assertEqual(allowed.data['currency'], 'USD')
        self.assertEqual(allowed.data['rate']['rate'], '92.29')


class BuyerPoTaxTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        user = get_user_model().objects.create_superuser('po-tax', 'tax@example.com', 'secret')
        self.client.force_authenticate(user)
        self.india = Customer.objects.create(
            customer_code='IND',
            company_legal_name='Delhi Buyer',
            country='India',
        )
        self.australia = Customer.objects.create(
            customer_code='AUS',
            company_legal_name='Sydney Buyer',
            country='Australia',
        )
        self.italy = Customer.objects.create(
            customer_code='ITA',
            company_legal_name='Milan Buyer',
            country='Italy',
        )

    def _payload(self, customer, **extra):
        return {
            'po_number': extra.pop('po_number'),
            'po_date': '2026-12-16',
            'customer': customer.id,
            'buyer_name': customer.company_legal_name,
            'currency': 'INR',
            'lines': [{
                'item_name': 'Trouser',
                'quantity': '10',
                'unit_price': '100.00',
                'size_breakdown': [{'size': 'M', 'qty': 10}],
            }],
            **extra,
        }

    def test_gst_is_added_for_an_indian_client(self):
        response = self.client.post(
            '/api/orders/buyer-pos/',
            self._payload(self.india, po_number='PO-GST', include_tax=True, tax_percent='5'),
            format='json',
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['tax_kind'], 'GST')
        self.assertEqual(response.data['total_value'], '1050.00')

    def test_vat_is_added_for_an_australian_client(self):
        response = self.client.post(
            '/api/orders/buyer-pos/',
            self._payload(self.australia, po_number='PO-VAT', include_tax=True, tax_percent='10', currency='USD'),
            format='json',
        )
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['tax_kind'], 'VAT')
        self.assertEqual(response.data['total_value'], '1100.00')

    def test_other_countries_cannot_add_gst_or_vat(self):
        response = self.client.post(
            '/api/orders/buyer-pos/',
            self._payload(self.italy, po_number='PO-NONE', include_tax=True, tax_percent='18'),
            format='json',
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn('include_tax', response.data)


class IndentNumberTests(TestCase):
    def test_next_number_skips_a_missing_earlier_indent(self):
        pi = ProformaInvoice.objects.create(
            pi_number='PI-NUM',
            client_name='Buyer',
            order_date=date(2026, 12, 16),
        )
        label = fiscal_year_label(date.today())
        for suffix in ('001', '003'):
            Indent.objects.create(
                pi=pi,
                indent_number=f'IND/{label}/{suffix}',
                indent_date=date(2026, 12, 16),
            )
        self.assertEqual(next_indent_number(), f'IND/{label}/004')
        with self.assertRaises(ValidationError):
            IndentSerializer().validate_indent_number(f'IND/{label}/003')
        self.assertEqual(
            IndentSerializer().validate_indent_number(f'IND/{label}/004'),
            f'IND/{label}/004',
        )


class ZipperLengthTests(TestCase):
    def test_zipper_length_keeps_one_decimal(self):
        cleaned = IndentSerializer().validate_zipper_sizes({
            '13': {'L': '18.5', 'M': '18.59', 'S': '20', 'unit': 'CMS'},
        })
        self.assertEqual(cleaned['13']['L'], '18.5')
        self.assertEqual(cleaned['13']['M'], '18.5')
        self.assertEqual(cleaned['13']['S'], '20')
        self.assertEqual(cleaned['13']['unit'], 'CMS')

    def test_zipper_size_key_replaces_null_bytes(self):
        cleaned = IndentSerializer().validate_zipper_sizes({
            '79': {'unit': 'CMS', '30\x00BK-30-R': '18.5', '30\x00BK-30-T': '18'},
        })
        self.assertNotIn('\x00', repr(cleaned))
        self.assertEqual(cleaned['79']['30|BK-30-R'], '18.5')
        self.assertEqual(cleaned['79']['30|BK-30-T'], '18')

    def test_zipper_size_key_keeps_product_codes_apart(self):
        cleaned = IndentSerializer().validate_zipper_sizes({
            '79': {'unit': 'CMS', '30|BK-30-R': '18.5', '30|BK-30-T': '20'},
        })
        self.assertEqual(cleaned['79']['30|BK-30-R'], '18.5')
        self.assertEqual(cleaned['79']['30|BK-30-T'], '20')
