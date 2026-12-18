from datetime import date, timedelta
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from rest_framework.test import APIClient

from procurement.delivery_digest import render_supplier_delivery_digest, supplier_pos_for_delivery_brief
from procurement.models import PurchaseBill, PurchaseOrder, PurchaseOrderItem
from procurement.po_pdf import build_supplier_po_pdf, rupees_in_words
from suppliers.models import Supplier


class SupplierPoPdfTests(TestCase):
    def test_amount_in_words_uses_indian_grouping(self):
        self.assertEqual(rupees_in_words(Decimal('980')), 'Rupees Nine Hundred Eighty Only')
        self.assertEqual(rupees_in_words(Decimal('125000')), 'Rupees One Lakh Twenty Five Thousand Only')

    def test_pdf_is_a_vendor_purchase_order(self):
        po = PurchaseOrder.objects.create(
            po_number='JBI/PO/26-27/900',
            vendor_name='Laxmi Enterprise',
            order_date=date(2026, 12, 14),
            expected_delivery_date=date(2026, 12, 28),
            status='ORDERED',
            subtotal=Decimal('980.00'),
            total_amount=Decimal('980'),
            po_comments='Please confirm the delivery date.',
        )
        PurchaseOrderItem.objects.create(
            po=po,
            particulars='Zipper\nLength: 18 cm',
            hsn_code='9607',
            quantity_ordered=Decimal('10'),
            unit_price=Decimal('98'),
            total_price=Decimal('980'),
            unit='PCS',
        )
        pdf = build_supplier_po_pdf(po)
        self.assertTrue(pdf.startswith(b'%PDF'))
        self.assertGreater(len(pdf), 1000)


@override_settings(
    AWS_SES_ACCESS_KEY_ID='test-key',
    AWS_SES_SECRET_ACCESS_KEY='test-secret',
    AWS_SES_REGION='us-east-1',
    AWS_SES_FROM_EMAIL='notifications@weavecore.in',
)
class SupplierPoEmailApiTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        user = get_user_model().objects.create_superuser(
            username='po-admin',
            password='secret',
            email='admin@example.com',
        )
        self.client.force_authenticate(user)
        self.supplier = Supplier.objects.create(name='Laxmi Enterprise', country='India')
        self.po = PurchaseOrder.objects.create(
            po_number='JBI/PO/26-27/901',
            supplier=self.supplier,
            vendor_name='Laxmi Enterprise',
            order_date=date(2026, 12, 14),
            status='ORDERED',
            subtotal=Decimal('100.00'),
            total_amount=Decimal('100'),
        )
        PurchaseOrderItem.objects.create(
            po=self.po,
            particulars='Pocketing',
            quantity_ordered=Decimal('2'),
            unit_price=Decimal('50'),
            total_price=Decimal('100'),
        )

    def test_missing_email_asks_the_user_to_add_one(self):
        response = self.client.post(
            f'/api/procurement/po/{self.po.id}/send-to-supplier/',
            {},
            format='json',
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.data['code'], 'email_required')

    @patch('boto3.client')
    def test_a_new_address_is_saved_and_the_pdf_is_attached(self, boto_client):
        boto_client.return_value.send_raw_email.return_value = {'MessageId': 'msg-po'}
        response = self.client.post(
            f'/api/procurement/po/{self.po.id}/send-to-supplier/',
            {'email': 'orders@laxmi.example'},
            format='json',
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['email'], 'orders@laxmi.example')
        self.supplier.refresh_from_db()
        self.po.refresh_from_db()
        self.assertEqual(self.supplier.email, 'orders@laxmi.example')
        self.assertEqual(self.supplier.emails, ['orders@laxmi.example'])
        self.assertEqual(self.po.vendor_email, 'orders@laxmi.example')
        raw = boto_client.return_value.send_raw_email.call_args.kwargs['RawMessage']['Data']
        self.assertIn('notifications@weavecore.in', raw)
        self.assertIn('orders@laxmi.example', raw)
        self.assertIn('Cc: shivangi.jain@jbinternational.co.in, purchase@jbinternational.co.in', raw)
        destinations = boto_client.return_value.send_raw_email.call_args.kwargs['Destinations']
        self.assertEqual(destinations, [
            'orders@laxmi.example',
            'shivangi.jain@jbinternational.co.in',
            'purchase@jbinternational.co.in',
        ])
        self.assertIn('application/pdf', raw)
        self.assertIn('JBI-PO-26-27-901.pdf', raw)

    @patch('boto3.client')
    def test_every_saved_address_is_confirmed_and_sent(self, boto_client):
        boto_client.return_value.send_raw_email.return_value = {'MessageId': 'msg-many'}
        self.supplier.email = 'orders@laxmi.example'
        self.supplier.emails = ['orders@laxmi.example', 'accounts@laxmi.example']
        self.supplier.save(update_fields=['email', 'emails'])
        response = self.client.post(
            f'/api/procurement/po/{self.po.id}/send-to-supplier/',
            {'emails': ['orders@laxmi.example', 'accounts@laxmi.example', 'orders@laxmi.example']},
            format='json',
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['emails'], ['orders@laxmi.example', 'accounts@laxmi.example'])
        destinations = boto_client.return_value.send_raw_email.call_args.kwargs['Destinations']
        self.assertEqual(destinations, [
            'orders@laxmi.example',
            'accounts@laxmi.example',
            'shivangi.jain@jbinternational.co.in',
            'purchase@jbinternational.co.in',
        ])
        raw = boto_client.return_value.send_raw_email.call_args.kwargs['RawMessage']['Data']
        self.assertIn('To: orders@laxmi.example, accounts@laxmi.example', raw)


class SupplierDeliveryDigestTests(TestCase):
    def setUp(self):
        self.today = date(2026, 12, 14)

    def _po(self, number, delivery, status='ORDERED'):
        po = PurchaseOrder.objects.create(
            po_number=number,
            vendor_name='Laxmi Enterprise',
            order_date=self.today,
            expected_delivery_date=delivery,
            status=status,
            total_amount=Decimal('500.00'),
        )
        PurchaseOrderItem.objects.create(
            po=po,
            particulars='Zipper\nLength: 18 cm',
            quantity_ordered=Decimal('10'),
            quantity_received=Decimal('4') if status == 'PARTIAL' else Decimal('0'),
            unit='PCS',
            unit_price=Decimal('50'),
            total_price=Decimal('500'),
        )
        return po

    def test_window_keeps_overdue_and_this_week_only(self):
        self._po('PO-LATE', self.today - timedelta(days=2))
        self._po('PO-WEEK', self.today + timedelta(days=6), status='PARTIAL')
        self._po('PO-TODAY', self.today)
        self._po('PO-FAR', self.today + timedelta(days=8))
        self._po('PO-DONE', self.today - timedelta(days=1), status='COMPLETED')
        self._po('PO-CANCEL', self.today, status='CANCELLED')
        PurchaseOrder.objects.create(
            po_number='PO-NODATE',
            vendor_name='Laxmi Enterprise',
            order_date=self.today,
            status='ORDERED',
        )
        numbers = list(
            supplier_pos_for_delivery_brief(self.today).values_list('po_number', flat=True)
        )
        self.assertEqual(numbers, ['PO-LATE', 'PO-TODAY', 'PO-WEEK'])

    def test_brief_splits_overdue_from_this_week(self):
        late = self._po('PO-LATE', self.today - timedelta(days=3))
        week = self._po('PO-WEEK', self.today + timedelta(days=2), status='PARTIAL')
        subject, html, text = render_supplier_delivery_digest([late, week], self.today, 'J B International')
        self.assertIn('1 overdue', subject)
        self.assertIn('1 due this week', subject)
        self.assertIn('3 days overdue', html)
        self.assertIn('Due in 2 days', html)
        self.assertIn('6 PCS still open', html)
        self.assertIn('Laxmi Enterprise', text)
        self.assertLess(html.find('Overdue'), html.find('Due this week'))


class PurchaseBillRateRoundingTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        user = get_user_model().objects.create_superuser(
            username='bill-admin',
            password='secret',
            email='bills@example.com',
        )
        self.client.force_authenticate(user)

    def test_a_three_decimal_rate_is_kept_and_the_bill_saves(self):
        response = self.client.post(
            '/api/procurement/bills/',
            {
                'bill_number': 'INV-ROUND',
                'supplier_name': 'Valley Textile',
                'bill_date': '2026-12-17',
                'status': 'DUE',
                'transport': 'VRL Logistics',
                'lr_number': 'LR-4412',
                'vehicle_number': 'MH12AB1234',
                'items': [
                    {
                        'particulars': 'Velcro orange',
                        'quantity_billed': '1200',
                        'unit': 'MTRS',
                        'unit_price': '8.186',
                    },
                    {
                        'particulars': 'Velcro yellow',
                        'quantity_billed': '600.005',
                        'unit': 'MTRS',
                        'unit_price': 8.1864,
                    },
                    {
                        'particulars': 'Velcro navy',
                        'quantity_billed': '600',
                        'unit': 'MTRS',
                        'unit_price': '5.345',
                    },
                ],
            },
            format='json',
        )
        self.assertEqual(response.status_code, 201, response.data)
        bill = PurchaseBill.objects.get(bill_number='INV-ROUND')
        self.assertEqual(bill.transport, 'VRL Logistics')
        self.assertEqual(bill.lr_number, 'LR-4412')
        self.assertEqual(bill.vehicle_number, 'MH12AB1234')
        rates = list(bill.items.order_by('serial_no').values_list('unit_price', 'quantity_billed'))
        self.assertEqual(rates, [
            (Decimal('8.186'), Decimal('1200.00')),
            (Decimal('8.186'), Decimal('600.01')),
            (Decimal('5.345'), Decimal('600.00')),
        ])
