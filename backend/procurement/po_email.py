"""Email a supplier purchase order PDF through Amazon SES."""

import re
from email.mime.application import MIMEApplication
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import validate_email

from orders.dispatch_digest import DispatchEmailError

from .po_pdf import build_supplier_po_pdf


# Internal copies on every supplier purchase-order email.
PURCHASE_ORDER_COPIES = (
    'shivangi.jain@jbinternational.co.in',
    'purchase@jbinternational.co.in',
)


def confirmed_supplier_emails(data):
    """The address list the user confirmed, or None when they sent no addresses.

    An empty list means they confirmed a send with nobody on it.
    A single `email` string is the older one-address request.
    """
    if not isinstance(data, dict):
        return None
    if 'emails' in data and data.get('emails') is not None:
        raw = data.get('emails')
        if isinstance(raw, str):
            return [part.strip() for part in raw.replace(';', ',').split(',') if part.strip()]
        if isinstance(raw, list):
            return [str(item or '').strip() for item in raw if str(item or '').strip()]
        return []
    single = str(data.get('email') or '').strip()
    if single:
        return [single]
    if 'email' in data:
        return []
    return None


def supplier_email_addresses(po):
    if po.supplier_id:
        return po.supplier.email_addresses()
    vendor = (po.vendor_email or '').strip()
    return [vendor] if vendor else []


def supplier_email_address(po):
    addresses = supplier_email_addresses(po)
    return addresses[0] if addresses else ''


def save_supplier_emails(po, emails):
    """Store the confirmed address list on the supplier and the first address on this order."""
    addresses = []
    seen = set()
    for raw in emails or []:
        address = str(raw or '').strip()
        if not address:
            continue
        try:
            validate_email(address)
        except ValidationError as exc:
            raise DispatchEmailError(f'{address} is not a valid email address.') from exc
        key = address.lower()
        if key in seen:
            continue
        seen.add(key)
        addresses.append(address)
    if not addresses:
        raise DispatchEmailError('Add at least one supplier email address before sending this purchase order.')
    if po.supplier_id:
        po.supplier.emails = addresses
        po.supplier.email = addresses[0]
        po.supplier.save(update_fields=['emails', 'email', 'updated_at'])
    if (po.vendor_email or '').strip() != addresses[0]:
        po.vendor_email = addresses[0]
        po.save(update_fields=['vendor_email', 'updated_at'])
    return addresses


def send_supplier_po(po, emails=None):
    """Email the purchase-order PDF to every confirmed supplier address.

    emails is the list the user confirmed. None means use the addresses already saved.
    A single string is accepted for the older one-address call.
    """
    if isinstance(emails, str):
        emails = [emails] if emails.strip() else []
    if emails is not None:
        addresses = save_supplier_emails(po, emails)
    else:
        addresses = supplier_email_addresses(po)
        if not addresses:
            raise DispatchEmailError('Add at least one supplier email address before sending this purchase order.')
        for address in addresses:
            try:
                validate_email(address)
            except ValidationError as exc:
                raise DispatchEmailError(f'{address} is not a valid email address.') from exc

    from company.models import CompanyProfile

    company = CompanyProfile.get_solo()
    company_name = (company.legal_name or '').strip() or 'J B International'
    from_email = (getattr(settings, 'AWS_SES_FROM_EMAIL', '') or '').strip() or (company.email or '').strip()
    if not from_email:
        raise DispatchEmailError('Set SES_FROM_EMAIL before sending purchase orders.')
    access_key = (getattr(settings, 'AWS_SES_ACCESS_KEY_ID', '') or '').strip()
    secret_key = (getattr(settings, 'AWS_SES_SECRET_ACCESS_KEY', '') or '').strip()
    if not access_key or not secret_key:
        raise DispatchEmailError('Amazon SES is not configured on this server.')

    pdf = build_supplier_po_pdf(po, company)
    filename = re.sub(r'[^A-Za-z0-9._-]+', '-', po.po_number or 'purchase-order').strip('-') or 'purchase-order'
    filename = f'{filename}.pdf'
    order_date = po.order_date.strftime('%d/%m/%Y') if po.order_date else ''
    delivery = po.expected_delivery_date.strftime('%d/%m/%Y') if po.expected_delivery_date else ''
    greeting = (po.attention or po.vendor_name or 'Sir or Madam').strip()
    delivery_line = f' The delivery date on this order is {delivery}.' if delivery else ''
    text = (
        f'Dear {greeting},\n\n'
        f'Please find attached purchase order {po.po_number}'
        f'{f" dated {order_date}" if order_date else ""}.\n'
        f'Kindly confirm acceptance and the delivery schedule.{delivery_line}\n\n'
        f'Regards,\n{company_name}\n'
    )
    html = (
        '<div style="font-family:Georgia,Times,serif;color:#1a1a1a;font-size:15px;line-height:1.5">'
        f'<p>Dear {_html(greeting)},</p>'
        f'<p>Please find attached purchase order <strong>{_html(po.po_number)}</strong>'
        f'{f" dated {_html(order_date)}" if order_date else ""}.</p>'
        f'<p>Kindly confirm acceptance and the delivery schedule.{_html(delivery_line)}</p>'
        f'<p>Regards,<br/>{_html(company_name)}</p>'
        '</div>'
    )
    message = MIMEMultipart('mixed')
    to_keys = {address.lower() for address in addresses}
    copies = [copy for copy in PURCHASE_ORDER_COPIES if copy.lower() not in to_keys]
    message['Subject'] = f'Purchase order {po.po_number}'
    message['From'] = f'{company_name} <{from_email}>'
    message['To'] = ', '.join(addresses)
    if copies:
        message['Cc'] = ', '.join(copies)
    body = MIMEMultipart('alternative')
    body.attach(MIMEText(text, 'plain', 'utf-8'))
    body.attach(MIMEText(html, 'html', 'utf-8'))
    message.attach(body)
    attachment = MIMEApplication(pdf, _subtype='pdf')
    attachment.add_header('Content-Disposition', 'attachment', filename=filename)
    message.attach(attachment)

    import boto3
    from botocore.exceptions import ClientError

    client = boto3.client(
        'ses',
        region_name=settings.AWS_SES_REGION,
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
    )
    try:
        response = client.send_raw_email(
            Source=from_email,
            Destinations=[*addresses, *copies],
            RawMessage={'Data': message.as_string()},
        )
    except ClientError as exc:
        error = exc.response.get('Error', {})
        code = error.get('Code', 'Error')
        detail = error.get('Message', 'Amazon SES rejected the message.')
        raise DispatchEmailError(f'{code}: {detail}') from exc

    return {
        'po_number': po.po_number,
        'email': addresses[0],
        'emails': addresses,
        'copies': copies,
        'from_email': from_email,
        'message_id': response.get('MessageId', ''),
    }


def _html(value):
    return (
        str(value or '')
        .replace('&', '&amp;')
        .replace('<', '&lt;')
        .replace('>', '&gt;')
    )
