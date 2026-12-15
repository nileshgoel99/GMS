from datetime import date
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from procurement.models import PurchaseBill, PurchaseOrder, PurchaseOrderItem
from suppliers.dashboard import build_supplier_dashboard
from suppliers.models import Supplier


class SupplierDashboardTests(TestCase):
    def test_pending_orders_show_receipts_delivery_and_payment(self):
        supplier = Supplier.objects.create(
            name='Laxmi Enterprise',
            country='India',
            payment_terms='30 days',
        )
        po = PurchaseOrder.objects.create(
            po_number='JBI/PO/26-27/13',
            supplier=supplier,
            vendor_name='Laxmi Enterprise',
            order_date=date(2026, 11, 1),
            expected_delivery_date=date(2026, 12, 1),
            status='PARTIAL',
            payment_terms='30 days',
            total_amount=Decimal('980.00'),
        )
        PurchaseOrderItem.objects.create(
            po=po, serial_no=1, particulars='Zipper', quantity_ordered=Decimal('10'),
            quantity_received=Decimal('4'), unit='PCS',
        )
        PurchaseOrderItem.objects.create(
            po=po, serial_no=2, particulars='Tape', quantity_ordered=Decimal('5'),
            quantity_received=Decimal('5'), unit='MTR',
        )
        PurchaseBill.objects.create(
            internal_ref='PB-1',
            bill_number='INV-88',
            supplier=supplier,
            purchase_order=po,
            supplier_name='Laxmi Enterprise',
            bill_date=date(2026, 12, 2),
            due_date=date(2026, 12, 20),
            status='PARTIAL',
            total_amount=Decimal('1000.00'),
            amount_paid=Decimal('200.00'),
        )
        PurchaseOrder.objects.create(
            po_number='JBI/PO/CANCELLED',
            supplier=supplier,
            vendor_name='Laxmi Enterprise',
            order_date=date(2026, 11, 1),
            status='CANCELLED',
        )

        payload = build_supplier_dashboard(date(2026, 12, 15))
        self.assertEqual(payload['summary']['pending_po_count'], 1)
        self.assertEqual(payload['summary']['overdue_po_count'], 1)
        self.assertEqual(payload['summary']['lines_still_open'], 1)
        self.assertEqual(payload['summary']['balance_due'], '800.00')

        section = payload['suppliers'][0]
        self.assertEqual(section['name'], 'Laxmi Enterprise')
        self.assertEqual(section['pending_po_count'], 1)
        self.assertEqual(section['payment_terms'], '30 days')
        self.assertEqual(section['payment_schedule'][0]['bill_number'], 'INV-88')
        self.assertEqual(section['payment_schedule'][0]['due_date'], '2026-12-20')
        self.assertEqual(section['payment_schedule'][0]['balance_due'], '800.00')

        order = section['purchase_orders'][0]
        self.assertEqual(order['po_number'], 'JBI/PO/26-27/13')
        self.assertTrue(order['overdue'])
        self.assertEqual(order['expected_delivery_date'], '2026-12-01')
        self.assertEqual(order['payment_due_date'], '2026-12-01')
        self.assertEqual(order['lines_received'], 1)
        zipper = order['lines'][0]
        self.assertEqual(zipper['quantity_ordered'], '10.00')
        self.assertEqual(zipper['quantity_received'], '4.00')
        self.assertEqual(zipper['quantity_pending'], '6.00')
        self.assertEqual(len(order['bills']), 1)

    def test_one_supplier_leaves_out_everyone_else(self):
        laxmi = Supplier.objects.create(name='Laxmi Enterprise', country='India')
        other = Supplier.objects.create(name='Other Mill', country='India')
        PurchaseOrder.objects.create(
            po_number='JBI/PO/LAXMI',
            supplier=laxmi,
            vendor_name='Laxmi Enterprise',
            order_date=date(2026, 11, 1),
            expected_delivery_date=date(2026, 12, 1),
            status='ORDERED',
            total_amount=Decimal('10.00'),
        )
        PurchaseOrder.objects.create(
            po_number='JBI/PO/UNLINKED',
            vendor_name='Laxmi Enterprise',
            order_date=date(2026, 11, 2),
            expected_delivery_date=date(2026, 12, 2),
            status='ORDERED',
            total_amount=Decimal('20.00'),
        )
        PurchaseOrder.objects.create(
            po_number='JBI/PO/OTHER',
            supplier=other,
            vendor_name='Laxmi Enterprise',
            order_date=date(2026, 11, 3),
            expected_delivery_date=date(2026, 12, 3),
            status='ORDERED',
            total_amount=Decimal('30.00'),
        )

        payload = build_supplier_dashboard(date(2026, 12, 15), supplier_id=laxmi.id)
        numbers = [po['po_number'] for po in payload['supplier']['purchase_orders']]
        self.assertEqual(numbers, ['JBI/PO/LAXMI', 'JBI/PO/UNLINKED'])
        self.assertEqual(payload['summary']['pending_po_count'], 2)
        self.assertIsNone(build_supplier_dashboard(date(2026, 12, 15), supplier_id=99999))

    def test_dashboard_api_is_available_to_an_admin(self):
        supplier = Supplier.objects.create(name='Laxmi Enterprise', country='India')
        User = get_user_model()
        admin = User.objects.create_superuser('admin', 'admin@example.com', 'secret')
        client = APIClient()
        client.force_authenticate(admin)
        response = client.get(f'/api/suppliers/{supplier.id}/dashboard/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['supplier']['name'], 'Laxmi Enterprise')
        self.assertIn('summary', response.data)
        missing = client.get('/api/suppliers/99999/dashboard/')
        self.assertEqual(missing.status_code, 404)
