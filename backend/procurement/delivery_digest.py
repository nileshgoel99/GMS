"""Morning brief of supplier purchase orders due this week or still open past the delivery date."""

from datetime import timedelta
from decimal import Decimal
from html import escape

from django.conf import settings
from django.db.models import Prefetch

from orders.dispatch_digest import (
    DispatchEmailError,
    digest_today,
    format_day,
    record_dispatch_email,
)
from orders.models import DispatchEmailLog

from .models import PurchaseOrder, PurchaseOrderItem

HORIZON_DAYS = 7
OPEN_STATUSES = ('ORDERED', 'PARTIAL')
STATUS_LABELS = {
    'ORDERED': 'Ordered',
    'PARTIAL': 'Partly received',
}


def supplier_pos_for_delivery_brief(today=None):
    """Open supplier POs due on or before today plus 7 days, including overdue ones."""
    today = today or digest_today()
    horizon = today + timedelta(days=HORIZON_DAYS)
    items = PurchaseOrderItem.objects.select_related('trim').order_by('serial_no', 'id')
    return (
        PurchaseOrder.objects
        .filter(status__in=OPEN_STATUSES)
        .exclude(expected_delivery_date__isnull=True)
        .filter(expected_delivery_date__lte=horizon)
        .select_related('supplier')
        .prefetch_related(Prefetch('items', queryset=items))
        .order_by('expected_delivery_date', 'vendor_name', 'po_number')
    )


def _money(amount):
    number = Decimal(amount or 0).quantize(Decimal('0.01'))
    return f'INR {number:,.2f}'


def _qty(value):
    number = Decimal(value or 0)
    if number == number.to_integral():
        return f'{int(number):,}'
    text = f'{number:,.2f}'.rstrip('0').rstrip('.')
    return text


def _line_label(item):
    raw = (item.particulars or '').strip()
    if not raw and item.trim_id:
        raw = item.trim.name or ''
    name = raw.split('\n', 1)[0].strip() or 'Item'
    pending = (item.quantity_ordered or 0) - (item.quantity_received or 0)
    if pending < 0:
        pending = 0
    unit = (item.unit or 'PCS').strip() or 'PCS'
    return f'{name} · {_qty(pending)} {unit} still open'


def _rows(orders, today):
    overdue = []
    due = []
    for po in orders:
        days = (po.expected_delivery_date - today).days
        row = {
            'id': po.id,
            'po_number': po.po_number or '',
            'supplier': po.vendor_name or (po.supplier.name if po.supplier_id else '') or '—',
            'delivery': po.expected_delivery_date,
            'days': days,
            'value': _money(po.total_amount),
            'status': STATUS_LABELS.get(po.status, po.status or '—'),
            'lines': [_line_label(item) for item in po.items.all()],
        }
        if days < 0:
            overdue.append(row)
        else:
            due.append(row)
    return overdue, due


def _when(days):
    if days < 0:
        late = abs(days)
        return '1 day overdue' if late == 1 else f'{late} days overdue'
    if days == 0:
        return 'Due today'
    if days == 1:
        return 'Due tomorrow'
    return f'Due in {days} days'


def render_supplier_delivery_digest(orders, today=None, company_name='J B International'):
    today = today or digest_today()
    overdue, due = _rows(orders, today)
    through = today + timedelta(days=HORIZON_DAYS)
    subject_date = today.strftime('%d %b %Y')
    if not overdue and not due:
        subject = f'Supplier deliveries · {subject_date} · nothing outstanding'
    else:
        subject = (
            f'Supplier deliveries · {subject_date} · '
            f'{len(overdue)} overdue · {len(due)} due this week'
        )
    text = _plain(overdue, due, today, through, company_name)
    html = _html(overdue, due, today, through, company_name)
    return subject, html, text


def _plain(overdue, due, today, through, company_name):
    lines = [
        company_name,
        f'Supplier deliveries for {format_day(today)}',
        f'Open purchase orders due by {format_day(through)}, and any still open after the delivery date.',
        f'{len(overdue)} overdue · {len(due)} due this week',
        '',
    ]
    if not overdue and not due:
        lines.append('No supplier order is overdue or due in the next 7 days.')
    for title, rows in (('Overdue', overdue), ('Due this week', due)):
        lines.append(title)
        if not rows:
            lines.append('  None')
        for row in rows:
            lines.append(
                f'  {format_day(row["delivery"])} ({_when(row["days"])}) · {row["supplier"]} · '
                f'PO {row["po_number"]} · {row["value"]} · {row["status"]}'
            )
            for line in row['lines']:
                lines.append(f'    {line}')
        lines.append('')
    site = getattr(settings, 'SITE_URL', 'https://www.weavecore.in')
    lines.append(f'Open WeaveCore: {site}/procurement')
    lines.append('Sent each morning at 11:00 IST.')
    return '\n'.join(lines)


def _html(overdue, due, today, through, company_name):
    site = getattr(settings, 'SITE_URL', 'https://www.weavecore.in')
    body = _section('Overdue', overdue, site, empty='No supplier order is past its delivery date.')
    body += _section('Due this week', due, site, empty=f'Nothing is due between today and {escape(format_day(through))}.')
    if not overdue and not due:
        body = (
            '<p style="margin:0 0 8px;font-size:14px;line-height:1.5;color:#334155;">'
            'No supplier order is overdue or due in the next 7 days.'
            '</p>'
        )
    return f'''<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;background:#eef2f6;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f6;">
<tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="width:640px;max-width:640px;background:#ffffff;border:1px solid #dbe3ea;">
<tr><td style="background:#1E3A5F;padding:22px 28px 18px;">
<div style="font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:#cbd5e1;font-weight:700;">WeaveCore</div>
<div style="margin-top:8px;font-size:22px;line-height:1.25;color:#f8fafc;font-weight:700;font-family:Georgia,'Times New Roman',serif;">{escape(company_name)}</div>
<div style="margin-top:4px;font-size:13px;color:#e2e8f0;">Supplier deliveries · {escape(format_day(today))}</div>
</td></tr>
<tr><td style="height:3px;background:#C4A35A;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="padding:22px 28px 8px;font-family:Helvetica,Arial,sans-serif;color:#0f172a;">
<p style="margin:0 0 16px;font-size:14px;line-height:1.55;color:#334155;">
Open supplier purchase orders due by {escape(format_day(through))}, and orders still not fully received after the delivery date.
</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;">
<tr>
<td width="50%" style="padding:0 6px 0 0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fef2f2;border:1px solid #fecaca;">
<tr><td style="padding:14px 12px;text-align:center;">
<div style="font-size:22px;line-height:1;font-weight:700;color:#b91c1c;">{len(overdue)}</div>
<div style="margin-top:6px;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;font-weight:700;">Overdue</div>
</td></tr></table>
</td>
<td width="50%" style="padding:0 0 0 6px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fffbeb;border:1px solid #fde68a;">
<tr><td style="padding:14px 12px;text-align:center;">
<div style="font-size:22px;line-height:1;font-weight:700;color:#b45309;">{len(due)}</div>
<div style="margin-top:6px;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#64748b;font-weight:700;">Due this week</div>
</td></tr></table>
</td>
</tr>
</table>
{body}
</td></tr>
<tr><td style="padding:8px 28px 24px;font-family:Helvetica,Arial,sans-serif;">
<a href="{escape(site)}/procurement" style="display:inline-block;background:#1E3A5F;color:#ffffff;text-decoration:none;font-size:13px;font-weight:700;padding:10px 16px;">Open supplier orders</a>
<p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:#64748b;">
Sent each morning at 11:00 IST to WeaveCore administrators.
</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>'''


def _section(title, rows, site, empty):
    cards = ''.join(_card(row, site) for row in rows) or (
        f'<p style="margin:0 0 14px;font-size:13px;color:#64748b;">{empty}</p>'
    )
    return (
        f'<div style="margin:0 0 6px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;'
        f'font-weight:700;color:#1E3A5F;">{escape(title)}</div>{cards}'
    )


def _card(row, site):
    late = row['days'] < 0
    bar = '#b91c1c' if late else '#d97706'
    ink = '#991b1b' if late else '#92400e'
    href = f'{site}/procurement/{row["id"]}'
    lines = ''.join(
        f'<div style="margin-top:4px;font-size:12px;color:#475569;">{escape(line)}</div>'
        for line in row['lines']
    )
    return f'''
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 12px;border:1px solid #e2e8f0;">
<tr>
<td width="4" style="background:{bar};font-size:0;line-height:0;">&nbsp;</td>
<td style="padding:12px 14px;font-family:Helvetica,Arial,sans-serif;">
<div style="font-size:12px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:{ink};">{escape(_when(row["days"]))} · {escape(format_day(row["delivery"]))}</div>
<div style="margin-top:4px;font-size:16px;font-weight:700;color:#0f172a;">
<a href="{escape(href)}" style="color:#0f172a;text-decoration:none;">PO {escape(row["po_number"])}</a>
</div>
<div style="margin-top:2px;font-size:13px;color:#334155;">{escape(row["supplier"])}</div>
<div style="margin-top:6px;font-size:13px;color:#0f172a;">{escape(row["value"])} · {escape(row["status"])}</div>
{lines}
</td>
</tr>
</table>'''


def send_supplier_delivery_digest(recipients, today=None):
    """Send the supplier delivery brief and record the attempt."""
    cleaned = []
    for address in recipients or []:
        value = str(address or '').strip()
        if value and value not in cleaned:
            cleaned.append(value)
    today = today or digest_today()
    orders = list(supplier_pos_for_delivery_brief(today))
    company_name, from_email = _sender()
    subject = ''
    try:
        if not cleaned:
            raise DispatchEmailError('No administrator has an email address.')
        if not from_email:
            raise DispatchEmailError('Set SES_FROM_EMAIL before sending.')
        access_key = (getattr(settings, 'AWS_SES_ACCESS_KEY_ID', '') or '').strip()
        secret_key = (getattr(settings, 'AWS_SES_SECRET_ACCESS_KEY', '') or '').strip()
        if not access_key or not secret_key:
            raise DispatchEmailError('Amazon SES is not configured on this server.')
        subject, html, text = render_supplier_delivery_digest(orders, today, company_name)
        import boto3
        from botocore.exceptions import ClientError

        client = boto3.client(
            'ses',
            region_name=settings.AWS_SES_REGION,
            aws_access_key_id=access_key,
            aws_secret_access_key=secret_key,
        )
        try:
            response = client.send_email(
                Source=f'{company_name} <{from_email}>',
                Destination={'ToAddresses': cleaned},
                Message={
                    'Subject': {'Data': subject, 'Charset': 'UTF-8'},
                    'Body': {
                        'Html': {'Data': html, 'Charset': 'UTF-8'},
                        'Text': {'Data': text, 'Charset': 'UTF-8'},
                    },
                },
            )
        except ClientError as exc:
            error = exc.response.get('Error', {})
            code = error.get('Code', 'Error')
            message = error.get('Message', 'Amazon SES rejected the message.')
            raise DispatchEmailError(f'{code}: {message}') from exc
    except DispatchEmailError as exc:
        record_dispatch_email(
            kind=DispatchEmailLog.KIND_SUPPLIER_DELIVERY,
            status='failed',
            recipients=cleaned,
            subject=subject,
            order_count=len(orders),
            from_email=from_email,
            error=str(exc),
        )
        raise

    record_dispatch_email(
        kind=DispatchEmailLog.KIND_SUPPLIER_DELIVERY,
        status='sent',
        recipients=cleaned,
        subject=subject,
        order_count=len(orders),
        from_email=from_email,
        message_id=response.get('MessageId', ''),
    )
    return {
        'subject': subject,
        'order_count': len(orders),
        'recipients': cleaned,
        'from_email': from_email,
        'message_id': response.get('MessageId', ''),
    }


def _sender():
    from orders.dispatch_digest import sender_address

    name, email = sender_address()
    explicit = (getattr(settings, 'AWS_SES_FROM_EMAIL', '') or '').strip()
    if explicit:
        from company.models import CompanyProfile
        company = CompanyProfile.objects.filter(pk=1).first()
        legal = (company.legal_name if company else '') or name or 'J B International'
        return legal, explicit
    return name, email
