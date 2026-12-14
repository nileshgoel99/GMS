"""Email administrators the supplier POs due this week or still open past the delivery date."""

from django.core.management.base import BaseCommand, CommandError

from orders.dispatch_digest import DispatchEmailError, digest_today, supplier_delivery_recipients
from procurement.delivery_digest import (
    send_supplier_delivery_digest,
    supplier_pos_for_delivery_brief,
)


class Command(BaseCommand):
    help = 'Send the 11:00 IST supplier delivery brief to WeaveCore administrators.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Print the brief summary without sending email.',
        )

    def handle(self, *args, **options):
        today = digest_today()
        orders = list(supplier_pos_for_delivery_brief(today))
        recipients = supplier_delivery_recipients()
        overdue = sum(1 for po in orders if po.expected_delivery_date < today)
        self.stdout.write(
            f'{len(orders)} order(s) · {overdue} overdue · {len(recipients)} recipient(s)'
        )
        if options['dry_run']:
            for order in orders:
                self.stdout.write(
                    f'  {order.po_number}  {order.vendor_name}  {order.expected_delivery_date}'
                )
            return

        try:
            result = send_supplier_delivery_digest(recipients, today)
        except DispatchEmailError as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(self.style.SUCCESS(f'Sent {result["message_id"]}'))
