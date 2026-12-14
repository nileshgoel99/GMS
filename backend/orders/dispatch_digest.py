"""Morning brief of buyer POs due for dispatch in the next 30 days."""

import logging
from datetime import datetime, timedelta
from decimal import Decimal
from html import escape
from zoneinfo import ZoneInfo

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db.models import Q

from company.models import CompanyProfile
from orders.models import BuyerPO

logger = logging.getLogger(__name__)

IST = ZoneInfo('Asia/Kolkata')
HORIZON_DAYS = 30
CLOSED_STATUSES = ('CANCELLED', 'SHIPPED', 'COMPLETED')

STATUS_LABELS = {
    'RECEIVED': 'Received',
    'ACKNOWLEDGED': 'Acknowledged',
    'IN_PRODUCTION': 'In production',
    'SHIPPED': 'Shipped',
    'COMPLETED': 'Completed',
    'CANCELLED': 'Cancelled',
}


def digest_today():
    return datetime.now(IST).date()


def buyer_pos_due_for_dispatch(today=None):
    """Open buyer POs whose ex-factory date is today, overdue, or within 30 days.

    A linked PI that already has a packing list or invoice is treated as dispatched.
    """
    today = today or digest_today()
    horizon = today + timedelta(days=HORIZON_DAYS)
    return (
        BuyerPO.objects
        .exclude(status__in=CLOSED_STATUSES)
        .exclude(ex_factory_date__isnull=True)
        .filter(ex_factory_date__lte=horizon)
        .filter(Q(pi__isnull=True) | Q(pi__dispatch_proof=''))
        .exclude(pi__status='CANCELLED')
        .select_related('pi', 'customer')
        .prefetch_related('lines')
        .order_by('ex_factory_date', 'buyer_name', 'po_number')
    )


def _subscribed_recipients(flag):
    users = (
        get_user_model().objects
        .filter(is_active=True, **{f'profile__{flag}': True})
        .exclude(email='')
        .distinct()
    )
    return sorted({user.email.strip() for user in users if user.email and user.email.strip()})


def admin_recipients():
    """People subscribed to the buyer-order dispatch brief."""
    override = (getattr(settings, 'DISPATCH_DIGEST_TO', '') or '').strip()
    if override:
        return [part.strip() for part in override.split(',') if part.strip()]
    return _subscribed_recipients('subscribe_dispatch_brief')


def supplier_delivery_recipients():
    """People subscribed to the supplier delivery brief."""
    return _subscribed_recipients('subscribe_supplier_deliveries')


class DispatchEmailError(Exception):
    """The brief could not be sent. The message is safe to show to the admin user."""


def send_dispatch_digest(recipients, today=None, kind='scheduled'):
    """Send the morning brief to the given addresses and return a short result."""
    cleaned = []
    for address in recipients or []:
        value = str(address or '').strip()
        if value and value not in cleaned:
            cleaned.append(value)

    today = today or digest_today()
    subject = ''
    order_count = 0
    from_email = ''
    try:
        if not cleaned:
            raise DispatchEmailError('Enter an email address.')

        orders = list(buyer_pos_due_for_dispatch(today))
        order_count = len(orders)
        company_name, from_email = sender_address()
        if not from_email:
            raise DispatchEmailError('Set the company email or SES_FROM_EMAIL before sending.')
        access_key = (getattr(settings, 'AWS_SES_ACCESS_KEY_ID', '') or '').strip()
        secret_key = (getattr(settings, 'AWS_SES_SECRET_ACCESS_KEY', '') or '').strip()
        if not access_key or not secret_key:
            raise DispatchEmailError('Amazon SES is not configured on this server.')

        subject, html, text = render_dispatch_digest(orders, today, company_name)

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
            kind=kind,
            status='failed',
            recipients=cleaned,
            subject=subject,
            order_count=order_count,
            from_email=from_email,
            error=str(exc),
        )
        raise

    result = {
        'subject': subject,
        'order_count': order_count,
        'recipients': cleaned,
        'from_email': from_email,
        'message_id': response.get('MessageId', ''),
    }
    record_dispatch_email(
        kind=kind,
        status='sent',
        recipients=cleaned,
        subject=subject,
        order_count=order_count,
        from_email=from_email,
        message_id=result['message_id'],
    )
    return result


def record_dispatch_email(*, kind, status, recipients, subject='', order_count=0, from_email='', message_id='', error=''):
    """Persist one send attempt. A logging failure must not hide the send result."""
    from orders.models import DispatchEmailLog

    try:
        DispatchEmailLog.objects.create(
            kind=kind or DispatchEmailLog.KIND_SCHEDULED,
            status=status,
            recipients=list(recipients or []),
            subject=(subject or '')[:300],
            order_count=order_count or 0,
            from_email=(from_email or '')[:254],
            message_id=(message_id or '')[:200],
            error=error or '',
        )
    except Exception:
        logger.exception('Could not record the dispatch email attempt')


def sender_address():
    explicit = (getattr(settings, 'AWS_SES_FROM_EMAIL', '') or '').strip()
    explicit_name = (getattr(settings, 'AWS_SES_FROM_NAME', '') or '').strip()
    company = CompanyProfile.objects.filter(pk=1).first()
    name = explicit_name or ((company.legal_name if company else '') or 'J B International')
    email = explicit or ((company.email if company else '') or '').strip()
    return name, email


def _plain_number(value):
    if value in (None, ''):
        return None
    number = Decimal(str(value))
    if number == number.to_integral():
        return int(number)
    return number


def format_qty(value):
    number = _plain_number(value)
    if number is None:
        return '—'
    if isinstance(number, int):
        return f'{number:,}'
    return f'{number:,.3f}'.rstrip('0').rstrip('.')


def format_money(amount, currency):
    number = _plain_number(amount)
    if number is None:
        return '—'
    code = (currency or 'USD').strip().upper() or 'USD'
    return f'{code} {number:,.2f}'


def format_day(value):
    return value.strftime('%d %b %Y') if value else '—'


def days_label(days):
    if days > 1:
        return f'{days} days'
    if days == 1:
        return '1 day'
    if days == 0:
        return 'Today'
    overdue = abs(days)
    return '1 day overdue' if overdue == 1 else f'{overdue} days overdue'


def _tone(days):
    if days < 0:
        return {'label': '#991b1b', 'bg': '#fef2f2', 'bar': '#b91c1c'}
    if days <= 7:
        return {'label': '#92400e', 'bg': '#fffbeb', 'bar': '#d97706'}
    return {'label': '#115e59', 'bg': '#f0fdfa', 'bar': '#0f766e'}


def _size_summary(line):
    parts = []
    for entry in line.size_breakdown or []:
        if not isinstance(entry, dict):
            continue
        code = str(entry.get('product_code') or '').strip()
        size = str(entry.get('size') or '').strip()
        label = code or size
        qty = _plain_number(entry.get('qty'))
        if not label or not qty:
            continue
        parts.append(f'{label} {format_qty(qty)}')
    if len(parts) > 8:
        return ', '.join(parts[:8]) + f' +{len(parts) - 8} more'
    return ', '.join(parts)


def _po_rows(orders, today):
    rows = []
    for po in orders:
        days = (po.ex_factory_date - today).days
        lines = []
        for line in po.lines.all():
            lines.append({
                'item_code': line.item_code or '',
                'item_name': line.item_name or '',
                'color': line.color or '',
                'qty': format_qty(line.quantity),
                'uom': line.uom or 'PCS',
                'amount': format_money(line.line_amount, po.currency),
                'sizes': _size_summary(line),
            })
        rows.append({
            'id': po.id,
            'po_number': po.po_number or '',
            'buyer': po.buyer_name or (po.customer.company_legal_name if po.customer_id else '') or '—',
            'pi_number': po.pi.pi_number if po.pi_id else (po.pi_ref or ''),
            'ex_factory': po.ex_factory_date,
            'days': days,
            'days_label': days_label(days),
            'tone': _tone(days),
            'qty': format_qty(po.total_qty),
            'value': format_money(po.total_value, po.currency),
            'status': STATUS_LABELS.get(po.status, po.status or '—'),
            'lines': lines,
        })
    return rows


def _counts(rows):
    overdue = sum(1 for row in rows if row['days'] < 0)
    soon = sum(1 for row in rows if 0 <= row['days'] <= 7)
    return overdue, soon, len(rows)


def render_dispatch_digest(orders, today=None, company_name='J B International'):
    today = today or digest_today()
    rows = _po_rows(orders, today)
    overdue, soon, total = _counts(rows)
    through = today + timedelta(days=HORIZON_DAYS)
    subject_date = today.strftime('%d %b %Y')
    if total == 1:
        subject = f'Dispatch brief · {subject_date} · 1 buyer order'
    else:
        subject = f'Dispatch brief · {subject_date} · {total} buyer orders'
    text = _plain_text(rows, today, through, company_name, overdue, soon, total)
    html = _html(rows, today, through, company_name, overdue, soon, total)
    return subject, html, text


def _plain_text(rows, today, through, company_name, overdue, soon, total):
    lines = [
        company_name,
        f'Dispatch brief for {format_day(today)}',
        f'Buyer orders with ex-factory on or before {format_day(through)}.',
        f'{total} open · {overdue} overdue · {soon} due within 7 days',
        '',
    ]
    if not rows:
        lines.append('No buyer order is waiting for dispatch in this window.')
    for row in rows:
        pi = f' · PI {row["pi_number"]}' if row['pi_number'] else ''
        lines.append(
            f'{format_day(row["ex_factory"])} ({row["days_label"]}) · {row["buyer"]} · '
            f'PO {row["po_number"]}{pi} · {row["qty"]} pcs · {row["value"]} · {row["status"]}'
        )
        for line in row['lines']:
            colour = f' · {line["color"]}' if line['color'] else ''
            sizes = f' · {line["sizes"]}' if line['sizes'] else ''
            lines.append(f'  {line["item_name"]}{colour} · {line["qty"]} {line["uom"]}{sizes}')
        lines.append('')
    site = getattr(settings, 'SITE_URL', 'https://www.weavecore.in')
    lines.append(f'Open WeaveCore: {site}/buyer-pos')
    lines.append('Sent each morning at 11:00 IST.')
    return '\n'.join(lines)


def _stat(label, value, color):
    return (
        '<td width="33%" style="padding:0 6px;">'
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
        'style="background:#f8fafc;border:1px solid #e2e8f0;">'
        f'<tr><td style="padding:14px 12px;text-align:center;">'
        f'<div style="font-size:22px;line-height:1;font-weight:700;color:{color};">{value}</div>'
        f'<div style="margin-top:6px;font-size:11px;letter-spacing:0.08em;text-transform:uppercase;'
        f'color:#64748b;font-weight:700;">{escape(label)}</div>'
        '</td></tr></table></td>'
    )


def _html(rows, today, through, company_name, overdue, soon, total):
    site = getattr(settings, 'SITE_URL', 'https://www.weavecore.in')
    cards = ''.join(_po_card(row, site) for row in rows) or (
        '<p style="margin:0;padding:8px 4px 4px;font-size:14px;line-height:1.5;color:#334155;">'
        'No buyer order is waiting for dispatch in this window.'
        '</p>'
    )
    return f'''<!DOCTYPE html>
<html>
<body style="margin:0;padding:0;background:#eef2f6;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f6;">
<tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="width:640px;max-width:640px;background:#ffffff;border:1px solid #dbe3ea;">
<tr><td style="background:#0f172a;padding:22px 28px 18px;">
<div style="font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:#94a3b8;font-weight:700;">WeaveCore</div>
<div style="margin-top:8px;font-size:22px;line-height:1.25;color:#f8fafc;font-weight:700;font-family:Georgia,'Times New Roman',serif;">{escape(company_name)}</div>
<div style="margin-top:4px;font-size:13px;color:#cbd5e1;">Dispatch brief · {escape(format_day(today))}</div>
</td></tr>
<tr><td style="height:3px;background:#b45309;font-size:0;line-height:0;">&nbsp;</td></tr>
<tr><td style="padding:22px 28px 8px;font-family:Helvetica,Arial,sans-serif;color:#0f172a;">
<p style="margin:0 0 16px;font-size:14px;line-height:1.55;color:#334155;">
Buyer orders still to leave the factory, with ex-factory on or before {escape(format_day(through))}.
Orders already covered by a packing list or invoice are omitted.
</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 18px;">
<tr>
{_stat('Open orders', total, '#0f172a')}
{_stat('Overdue', overdue, '#b91c1c')}
{_stat('Due in 7 days', soon, '#b45309')}
</tr>
</table>
{cards}
</td></tr>
<tr><td style="padding:8px 28px 24px;font-family:Helvetica,Arial,sans-serif;">
<a href="{escape(site)}/buyer-pos" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;font-size:13px;font-weight:700;padding:10px 16px;">Open buyer orders</a>
<p style="margin:16px 0 0;font-size:12px;line-height:1.5;color:#64748b;">
Sent each morning at 11:00 IST to WeaveCore administrators.
</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>'''


def _po_card(row, site):
    tone = row['tone']
    pi = escape(row['pi_number']) if row['pi_number'] else '—'
    style_rows = ''.join(_style_row(line) for line in row['lines']) or (
        '<tr><td colspan="4" style="padding:8px 10px;font-size:12px;color:#64748b;">No style lines</td></tr>'
    )
    href = f'{site}/buyer-pos/{row["id"]}'
    return f'''
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px;border:1px solid #e2e8f0;">
<tr>
<td width="4" style="background:{tone["bar"]};font-size:0;line-height:0;">&nbsp;</td>
<td style="padding:14px 14px 12px;font-family:Helvetica,Arial,sans-serif;">
<div style="font-size:12px;font-weight:700;letter-spacing:0.04em;text-transform:uppercase;color:{tone["label"]};">{escape(row["days_label"])} · {escape(format_day(row["ex_factory"]))}</div>
<div style="margin-top:4px;font-size:16px;font-weight:700;color:#0f172a;">
<a href="{escape(href)}" style="color:#0f172a;text-decoration:none;">PO {escape(row["po_number"])}</a>
</div>
<div style="margin-top:2px;font-size:13px;color:#334155;">{escape(row["buyer"])}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;">
<tr>
<td style="font-size:12px;color:#64748b;padding:2px 8px 2px 0;">PI</td>
<td style="font-size:12px;color:#0f172a;font-weight:700;">{pi}</td>
<td style="font-size:12px;color:#64748b;padding:2px 8px 2px 12px;">Quantity</td>
<td style="font-size:12px;color:#0f172a;font-weight:700;">{escape(row["qty"])}</td>
</tr>
<tr>
<td style="font-size:12px;color:#64748b;padding:2px 8px 2px 0;">Value</td>
<td style="font-size:12px;color:#0f172a;font-weight:700;">{escape(row["value"])}</td>
<td style="font-size:12px;color:#64748b;padding:2px 8px 2px 12px;">Status</td>
<td style="font-size:12px;color:#0f172a;font-weight:700;">{escape(row["status"])}</td>
</tr>
</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:10px;border-top:1px solid #e2e8f0;">
<tr>
<td style="padding:8px 10px 4px;font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;font-weight:700;">Style</td>
<td style="padding:8px 10px 4px;font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;font-weight:700;">Colour</td>
<td align="right" style="padding:8px 10px 4px;font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;font-weight:700;">Qty</td>
<td align="right" style="padding:8px 0 4px;font-size:10px;letter-spacing:0.06em;text-transform:uppercase;color:#64748b;font-weight:700;">Amount</td>
</tr>
{style_rows}
</table>
</td>
</tr>
</table>'''


def _style_row(line):
    name = escape(line['item_name'] or '—')
    if line['item_code']:
        name += f'<div style="margin-top:2px;font-size:11px;color:#64748b;">{escape(line["item_code"])}</div>'
    sizes = ''
    if line['sizes']:
        sizes = f'<div style="margin-top:3px;font-size:11px;line-height:1.4;color:#475569;">{escape(line["sizes"])}</div>'
    return (
        '<tr>'
        f'<td style="padding:6px 10px;font-size:12px;color:#0f172a;border-top:1px solid #f1f5f9;vertical-align:top;">{name}{sizes}</td>'
        f'<td style="padding:6px 10px;font-size:12px;color:#334155;border-top:1px solid #f1f5f9;vertical-align:top;">{escape(line["color"] or "—")}</td>'
        f'<td align="right" style="padding:6px 10px;font-size:12px;color:#0f172a;border-top:1px solid #f1f5f9;vertical-align:top;white-space:nowrap;">{escape(line["qty"])} {escape(line["uom"])}</td>'
        f'<td align="right" style="padding:6px 0;font-size:12px;color:#0f172a;border-top:1px solid #f1f5f9;vertical-align:top;white-space:nowrap;">{escape(line["amount"])}</td>'
        '</tr>'
    )
