from datetime import date
from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import Role
from inventory.models import InventoryItem, InventoryLog
from procurement.models import PurchaseBill, PurchaseBillLine, PurchaseOrder, PurchaseOrderItem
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
        self.assertEqual(zipper['purchase_entries'], [])
        self.assertEqual(len(order['bills']), 1)

    def test_a_received_line_lists_each_purchase_entry(self):
        supplier = Supplier.objects.create(name='Laxmi Enterprise', country='India')
        po = PurchaseOrder.objects.create(
            po_number='JBI/PO/BILLED',
            supplier=supplier,
            vendor_name='Laxmi Enterprise',
            order_date=date(2026, 11, 1),
            expected_delivery_date=date(2026, 12, 20),
            status='PARTIAL',
            total_amount=Decimal('100.00'),
        )
        zipper = PurchaseOrderItem.objects.create(
            po=po, serial_no=1, particulars='Zipper',
            quantity_ordered=Decimal('10'), quantity_received=Decimal('6'), unit='PCS',
        )
        PurchaseOrderItem.objects.create(
            po=po, serial_no=2, particulars='Tape',
            quantity_ordered=Decimal('5'), quantity_received=Decimal('0'), unit='MTR',
        )
        first = PurchaseBill.objects.create(
            internal_ref='PB-21', bill_number='INV-21', supplier=supplier, purchase_order=po,
            supplier_name='Laxmi Enterprise', bill_date=date(2026, 11, 10), status='DUE',
            total_amount=Decimal('40.00'),
        )
        second = PurchaseBill.objects.create(
            internal_ref='PB-22', bill_number='INV-22', supplier=supplier, purchase_order=po,
            supplier_name='Laxmi Enterprise', bill_date=date(2026, 11, 18), status='PAID',
            total_amount=Decimal('20.00'),
        )
        cancelled = PurchaseBill.objects.create(
            internal_ref='PB-23', bill_number='INV-23', supplier=supplier, purchase_order=po,
            supplier_name='Laxmi Enterprise', bill_date=date(2026, 11, 12), status='CANCELLED',
            total_amount=Decimal('10.00'),
        )
        PurchaseBillLine.objects.create(bill=first, po_item=zipper, quantity_billed=Decimal('4'), unit='PCS')
        PurchaseBillLine.objects.create(bill=second, po_item=zipper, quantity_billed=Decimal('2'), unit='PCS')
        PurchaseBillLine.objects.create(bill=cancelled, po_item=zipper, quantity_billed=Decimal('1'), unit='PCS')

        payload = build_supplier_dashboard(date(2026, 12, 15), supplier_id=supplier.id)
        lines = payload['supplier']['purchase_orders'][0]['lines']
        entries = lines[0]['purchase_entries']
        self.assertEqual(
            [(entry['bill_number'], entry['quantity'], entry['id']) for entry in entries],
            [('INV-21', '4.00', first.id), ('INV-22', '2.00', second.id)],
        )
        self.assertEqual(lines[1]['purchase_entries'], [])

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


class MarkReceivedWithoutStockTests(TestCase):
    def setUp(self):
        self.supplier = Supplier.objects.create(name='Laxmi Enterprise', country='India')
        self.po = PurchaseOrder.objects.create(
            po_number='JBI/PO/OLD',
            supplier=self.supplier,
            vendor_name='Laxmi Enterprise',
            order_date=date(2024, 1, 1),
            expected_delivery_date=date(2024, 2, 1),
            status='PARTIAL',
            total_amount=Decimal('100.00'),
        )
        self.stock = InventoryItem.objects.create(
            item_code='ZIP-OLD',
            name='Zipper',
            category='ZIPPER',
            unit='PCS',
            current_stock=Decimal('12'),
        )
        self.zipper = PurchaseOrderItem.objects.create(
            po=self.po, serial_no=1, particulars='Zipper', item=self.stock,
            quantity_ordered=Decimal('10'), quantity_received=Decimal('4'), unit='PCS',
        )
        self.tape = PurchaseOrderItem.objects.create(
            po=self.po, serial_no=2, particulars='Tape',
            quantity_ordered=Decimal('5'), quantity_received=Decimal('0'), unit='MTR',
        )
        User = get_user_model()
        self.admin = User.objects.create_user('plant-admin', 'admin@example.com', 'secret')
        self.admin.profile.role = Role.objects.get(code='ADMIN')
        self.admin.profile.save(update_fields=['role'])
        buyer = User.objects.create_user('buyer', 'buyer@example.com', 'secret')
        buyer.profile.role = Role.objects.get(code='PURCHASING')
        buyer.profile.save(update_fields=['role'])
        self.client = APIClient()
        self.admin_client = APIClient()
        self.admin_client.force_authenticate(self.admin)
        self.buyer_client = APIClient()
        self.buyer_client.force_authenticate(buyer)

    def test_admin_closes_the_open_quantity_without_touching_stock(self):
        response = self.admin_client.post(
            f'/api/suppliers/{self.supplier.id}/lines/{self.zipper.id}/mark-received/',
        )
        self.assertEqual(response.status_code, 200)
        self.zipper.refresh_from_db()
        self.stock.refresh_from_db()
        self.po.refresh_from_db()
        self.assertEqual(self.zipper.quantity_received, Decimal('10'))
        self.assertEqual(self.zipper.quantity_closed_without_stock, Decimal('6'))
        self.assertEqual(self.stock.current_stock, Decimal('12'))
        self.assertEqual(InventoryLog.objects.count(), 0)
        self.assertEqual(self.po.status, 'PARTIAL')
        lines = response.data['supplier']['purchase_orders'][0]['lines']
        zipper = next(line for line in lines if line['particulars'] == 'Zipper')
        self.assertEqual(zipper['quantity_pending'], '0.00')
        self.assertEqual(zipper['quantity_closed_without_stock'], '6.00')
        self.assertEqual(response.data['summary']['lines_still_open'], 1)

    def test_a_purchasing_user_can_close_a_line_without_touching_stock(self):
        response = self.buyer_client.post(
            f'/api/suppliers/{self.supplier.id}/lines/{self.zipper.id}/mark-received/',
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.zipper.refresh_from_db()
        self.stock.refresh_from_db()
        self.assertEqual(self.zipper.quantity_received, Decimal('10'))
        self.assertEqual(self.zipper.quantity_closed_without_stock, Decimal('6'))
        self.assertEqual(self.stock.current_stock, Decimal('12'))
        self.assertEqual(InventoryLog.objects.count(), 0)

    def test_another_suppliers_line_is_rejected(self):
        other = Supplier.objects.create(name='Other Mill', country='India')
        response = self.admin_client.post(
            f'/api/suppliers/{other.id}/lines/{self.zipper.id}/mark-received/',
        )
        self.assertEqual(response.status_code, 404)
        self.zipper.refresh_from_db()
        self.assertEqual(self.zipper.quantity_received, Decimal('4'))
