"""Email administrators the buyer POs due for dispatch in the next 30 days."""

from django.core.management.base import BaseCommand, CommandError

from orders.dispatch_digest import (
    DispatchEmailError,
    admin_recipients,
    buyer_pos_due_for_dispatch,
    digest_today,
    send_dispatch_digest,
)


class Command(BaseCommand):
    help = 'Send the 11:00 IST dispatch brief to WeaveCore administrators.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Print the brief summary without sending email.',
        )

    def handle(self, *args, **options):
        today = digest_today()
        orders = list(buyer_pos_due_for_dispatch(today))
        recipients = admin_recipients()
        self.stdout.write(
            f'{len(orders)} order(s) · {len(recipients)} recipient(s)'
        )
        if options['dry_run']:
            for order in orders:
                self.stdout.write(f'  {order.po_number}  {order.buyer_name}  {order.ex_factory_date}')
            return

        try:
            result = send_dispatch_digest(recipients, today)
        except DispatchEmailError as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(self.style.SUCCESS(f'Sent {result["message_id"]}'))
