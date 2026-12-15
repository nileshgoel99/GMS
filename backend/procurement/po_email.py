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


def supplier_email_address(po):
    if po.supplier_id and (po.supplier.email or '').strip():
        return po.supplier.email.strip()
    return (po.vendor_email or '').strip()


def save_supplier_email(po, email):
    """Store an address the user just typed, on the supplier and on this order."""
    address = (email or '').strip()
    try:
        validate_email(address)
    except ValidationError as exc:
        raise DispatchEmailError('Enter a valid email address.') from exc
    if po.supplier_id and address != (po.supplier.email or '').strip():
        po.supplier.email = address
        po.supplier.save(update_fields=['email', 'updated_at'])
    if address != (po.vendor_email or '').strip():
        po.vendor_email = address
        po.save(update_fields=['vendor_email', 'updated_at'])
    return address


def send_supplier_po(po, email=None):
    """Email the purchase-order PDF. Raises DispatchEmailError with a message safe to show."""
    if email:
        address = save_supplier_email(po, email)
    else:
        address = supplier_email_address(po)
        if not address:
            raise DispatchEmailError('Add the supplier email address before sending this purchase order.')
        try:
            validate_email(address)
        except ValidationError as exc:
            raise DispatchEmailError('The supplier email address is not valid.') from exc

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
    copies = [copy for copy in PURCHASE_ORDER_COPIES if copy.lower() != address.lower()]
    message['Subject'] = f'Purchase order {po.po_number}'
    message['From'] = f'{company_name} <{from_email}>'
    message['To'] = address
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
            Destinations=[address, *copies],
            RawMessage={'Data': message.as_string()},
        )
    except ClientError as exc:
        error = exc.response.get('Error', {})
        code = error.get('Code', 'Error')
        detail = error.get('Message', 'Amazon SES rejected the message.')
        raise DispatchEmailError(f'{code}: {detail}') from exc

    return {
        'po_number': po.po_number,
        'email': address,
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
