"""Vendor-facing purchase order PDF."""

from decimal import Decimal, ROUND_HALF_UP
from io import BytesIO

from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import (
    Image as RLImage,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
    Table,
    TableStyle,
)

NAVY = colors.HexColor('#1E3A5F')
NAVY_DARK = colors.HexColor('#152a45')
GOLD = colors.HexColor('#C4A35A')
INK = colors.HexColor('#1a1a1a')
MUTED = colors.HexColor('#475569')
LINE = colors.HexColor('#d6dee8')
ZEBRA = colors.HexColor('#f4f7fb')
WHITE = colors.white

_BELOW_TWENTY = (
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten',
    'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen',
    'Eighteen', 'Nineteen',
)
_TENS = ('', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety')


def _two_digits(n):
    if n < 20:
        return _BELOW_TWENTY[n]
    ten, rest = divmod(n, 10)
    if rest:
        return f'{_TENS[ten]} {_BELOW_TWENTY[rest]}'
    return _TENS[ten]


def _three_digits(n):
    hundreds, rest = divmod(n, 100)
    if hundreds and rest:
        return f'{_BELOW_TWENTY[hundreds]} Hundred {_two_digits(rest)}'
    if hundreds:
        return f'{_BELOW_TWENTY[hundreds]} Hundred'
    return _two_digits(rest)


def rupees_in_words(amount):
    """Whole rupees, Indian grouping, for the amount payable on a purchase order."""
    number = int(Decimal(amount or 0).quantize(Decimal('1'), rounding=ROUND_HALF_UP))
    if number < 0:
        number = abs(number)
    if number == 0:
        return 'Rupees Zero Only'
    crore, number = divmod(number, 10_000_000)
    lakh, number = divmod(number, 100_000)
    thousand, rest = divmod(number, 1_000)
    parts = []
    if crore:
        parts.append(f'{_three_digits(crore)} Crore')
    if lakh:
        parts.append(f'{_two_digits(lakh)} Lakh')
    if thousand:
        parts.append(f'{_two_digits(thousand)} Thousand')
    if rest:
        parts.append(_three_digits(rest))
    return f"Rupees {' '.join(parts)} Only"


def _esc(value):
    return (
        str(value or '')
        .replace('&', '&amp;')
        .replace('<', '&lt;')
        .replace('>', '&gt;')
        .replace('\n', '<br/>')
    )


def _date(value):
    if not value:
        return '—'
    return value.strftime('%d/%m/%Y')


def _money(value):
    number = Decimal(value or 0).quantize(Decimal('0.01'))
    return f'{number:,.2f}'


def _line_parts(item):
    raw = (item.particulars or '').strip()
    if not raw and item.trim_id:
        raw = item.trim.name or ''
    if '\n' in raw:
        name, _, props = raw.partition('\n')
    else:
        name, props = raw, ''
    props = '\n'.join(
        line.strip()
        for line in props.splitlines()
        if line.strip() and not line.strip().startswith('_pi_fabric_key:')
    )
    return (name or 'Item').strip(), props.strip()


def _company_lines(company):
    if not company:
        return []
    city = ', '.join(part for part in [company.city, company.region_state, company.postal_code] if part)
    lines = [company.address_line1, company.address_line2, city, company.country]
    contact = ' · '.join(part for part in [
        f'Tel {company.phone}' if company.phone else '',
        company.email or '',
    ] if part)
    if contact:
        lines.append(contact)
    if company.tax_registration:
        lines.append(f'GSTIN {company.tax_registration}')
    return [line for line in lines if (line or '').strip()]


def build_supplier_po_pdf(po, company=None) -> bytes:
    from company.models import CompanyProfile

    if company is None:
        company = CompanyProfile.get_solo()
    company_name = (company.legal_name if company else '') or 'J B International'
    supplier = po.supplier if po.supplier_id else None

    buf = BytesIO()
    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=14 * mm,
        rightMargin=14 * mm,
        topMargin=12 * mm,
        bottomMargin=14 * mm,
        title=f'Purchase Order {po.po_number}',
        author=company_name,
    )
    width = A4[0] - 28 * mm
    body = ParagraphStyle('PoBody', fontName='Times-Roman', fontSize=9, leading=12, textColor=INK)
    small = ParagraphStyle('PoSmall', parent=body, fontName='Times-Roman', fontSize=8, leading=11, textColor=MUTED)
    label = ParagraphStyle(
        'PoLabel', parent=body, fontName='Times-Bold', fontSize=7.5, leading=9,
        textColor=NAVY,
    )
    strong = ParagraphStyle('PoStrong', parent=body, fontName='Times-Bold', fontSize=10, leading=13, textColor=INK)
    white = ParagraphStyle('PoWhite', parent=body, fontName='Times-Roman', fontSize=8, leading=11, textColor=WHITE)
    white_strong = ParagraphStyle('PoWhiteStrong', parent=white, fontName='Times-Bold', fontSize=13, leading=16)
    head_cell = ParagraphStyle(
        'PoHeadCell', fontName='Times-Bold', fontSize=8, leading=10, textColor=WHITE,
    )
    head_right = ParagraphStyle('PoHeadRight', parent=head_cell, alignment=TA_RIGHT)
    cell = ParagraphStyle('PoCell', fontName='Times-Roman', fontSize=8.5, leading=11, textColor=INK)
    cell_right = ParagraphStyle('PoCellRight', parent=cell, alignment=TA_RIGHT)
    cell_muted = ParagraphStyle('PoCellMuted', parent=cell, fontSize=7.5, leading=10, textColor=MUTED)

    story = []
    logo = Spacer(16 * mm, 1 * mm)
    if company and company.logo and company.logo.name:
        try:
            logo = RLImage(company.logo.path, width=16 * mm, height=16 * mm, kind='proportional')
        except (OSError, ValueError):
            logo = Spacer(16 * mm, 1 * mm)

    identity = '<br/>'.join(_esc(line) for line in _company_lines(company))
    left = [Paragraph(_esc(company_name), white_strong)]
    if company and company.tagline:
        left.append(Paragraph(_esc(company.tagline), white))
    if identity:
        left.append(Spacer(1, 2 * mm))
        left.append(Paragraph(identity, white))
    right = [
        Paragraph('PURCHASE ORDER', ParagraphStyle('PoKicker', parent=white, fontName='Times-Bold', fontSize=8, leading=10, alignment=TA_RIGHT)),
        Paragraph(_esc(po.po_number), ParagraphStyle('PoNum', parent=white_strong, fontSize=12, leading=15, alignment=TA_RIGHT)),
        Paragraph(_date(po.order_date), ParagraphStyle('PoDate', parent=white, alignment=TA_RIGHT)),
    ]
    banner = Table(
        [[logo, left, right]],
        colWidths=[18 * mm, width - 68 * mm, 50 * mm],
    )
    banner.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), NAVY),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('LEFTPADDING', (0, 0), (0, 0), 8),
        ('RIGHTPADDING', (0, 0), (0, 0), 4),
        ('LEFTPADDING', (1, 0), (1, 0), 4),
        ('RIGHTPADDING', (-1, 0), (-1, -1), 10),
        ('TOPPADDING', (0, 0), (-1, -1), 8),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 8),
        ('LINEBELOW', (0, 0), (-1, -1), 2.5, GOLD),
    ]))
    story.append(banner)
    story.append(Spacer(1, 3 * mm))
    story.append(Paragraph(
        'Please supply the goods described below and confirm acceptance of this order.',
        ParagraphStyle('PoIntro', parent=body, textColor=NAVY, fontName='Times-Italic', fontSize=9),
    ))
    story.append(Spacer(1, 3 * mm))

    def meta(title, value):
        return [Paragraph(title.upper(), label), Spacer(1, 1), Paragraph(_esc(value or '—'), strong)]

    transport = ''
    if po.transport_paid_by == 'SUPPLIER':
        transport = 'Paid by supplier'
    elif po.transport_paid_by == 'BUYER':
        transport = 'Paid by buyer'
    meta_row = Table(
        [[
            meta('Order date', _date(po.order_date)),
            meta('Delivery by', _date(po.expected_delivery_date)),
            meta('Payment', po.payment_terms or '—'),
            meta('Transport', transport or '—'),
        ]],
        colWidths=[width * 0.22, width * 0.22, width * 0.34, width * 0.22],
    )
    meta_row.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, -1), ZEBRA),
        ('BOX', (0, 0), (-1, -1), 0.4, LINE),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('LEFTPADDING', (0, 0), (-1, -1), 8),
        ('RIGHTPADDING', (0, 0), (-1, -1), 6),
        ('TOPPADDING', (0, 0), (-1, -1), 6),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 6),
    ]))
    story.append(meta_row)
    story.append(Spacer(1, 3.5 * mm))

    supplier_bits = [f'<b>{_esc(po.vendor_name)}</b>']
    if po.vendor_address:
        supplier_bits.append(_esc(po.vendor_address))
    if po.attention:
        supplier_bits.append(f'Attn: {_esc(po.attention)}')
    if po.vendor_phone:
        supplier_bits.append(_esc(po.vendor_phone))
    recipient_addresses = supplier.email_addresses() if supplier is not None else []
    if not recipient_addresses and po.vendor_email:
        recipient_addresses = [po.vendor_email]
    for address in recipient_addresses:
        supplier_bits.append(_esc(address))
    if supplier and supplier.gst:
        tax_label = (supplier.tax_id_type or 'GSTIN').strip() or 'GSTIN'
        supplier_bits.append(f'{_esc(tax_label)} {_esc(supplier.gst)}')

    def party(title, html):
        return [
            Paragraph(title.upper(), label),
            Spacer(1, 3),
            Paragraph(html or '—', small),
        ]

    parties = Table(
        [[
            party('Supplier', '<br/>'.join(supplier_bits)),
            party('Bill to', _esc(po.bill_to) or '—'),
            party('Ship to', _esc(po.ship_to) or '—'),
        ]],
        colWidths=[width / 3.0] * 3,
    )
    parties.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), WHITE),
        ('BOX', (0, 0), (0, 0), 0.4, LINE),
        ('BOX', (1, 0), (1, 0), 0.4, LINE),
        ('BOX', (2, 0), (2, 0), 0.4, LINE),
        ('LINEABOVE', (0, 0), (-1, 0), 2.2, NAVY),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('LEFTPADDING', (0, 0), (-1, -1), 8),
        ('RIGHTPADDING', (0, 0), (-1, -1), 8),
        ('TOPPADDING', (0, 0), (-1, -1), 7),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 8),
        ('RIGHTPADDING', (0, 0), (1, 0), 10),
        ('LEFTPADDING', (1, 0), (-1, 0), 10),
    ]))
    story.append(parties)
    story.append(Spacer(1, 4 * mm))

    header = [
        Paragraph('#', head_cell),
        Paragraph('Description', head_cell),
        Paragraph('HSN', head_cell),
        Paragraph('Qty', head_right),
        Paragraph('Unit', head_cell),
        Paragraph('Rate', head_right),
        Paragraph('Amount', head_right),
    ]
    rows = [header]
    items = list(po.items.all())
    for index, item in enumerate(items, start=1):
        name, props = _line_parts(item)
        desc = f'<b>{_esc(name)}</b>'
        if props:
            desc += f'<br/><font color="#475569">{_esc(props)}</font>'
        rows.append([
            Paragraph(str(item.serial_no or index), cell),
            Paragraph(desc, cell),
            Paragraph(_esc(item.hsn_code or '—'), cell),
            Paragraph(_money(item.quantity_ordered), cell_right),
            Paragraph(_esc(item.unit or 'PCS'), cell),
            Paragraph(_money(item.unit_price), cell_right),
            Paragraph(_money(item.total_price if item.total_price is not None else (item.quantity_ordered or 0) * (item.unit_price or 0)), cell_right),
        ])
    if len(rows) == 1:
        rows.append([Paragraph('—', cell), Paragraph('No items on this order.', cell_muted), '', '', '', '', ''])

    qty_w = 22 * mm
    unit_w = 16 * mm
    hsn_w = 18 * mm
    rate_w = 24 * mm
    amount_w = 26 * mm
    num_w = 10 * mm
    desc_w = width - (num_w + hsn_w + qty_w + unit_w + rate_w + amount_w)
    table = Table(rows, colWidths=[num_w, desc_w, hsn_w, qty_w, unit_w, rate_w, amount_w], repeatRows=1)
    style_cmds = [
        ('BACKGROUND', (0, 0), (-1, 0), NAVY),
        ('TEXTCOLOR', (0, 0), (-1, 0), WHITE),
        ('FONTNAME', (0, 0), (-1, 0), 'Times-Bold'),
        ('ALIGN', (3, 1), (3, -1), 'RIGHT'),
        ('ALIGN', (5, 1), (-1, -1), 'RIGHT'),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('GRID', (0, 0), (-1, -1), 0.3, LINE),
        ('LEFTPADDING', (0, 0), (-1, -1), 4),
        ('RIGHTPADDING', (0, 0), (-1, -1), 4),
        ('TOPPADDING', (0, 0), (-1, -1), 4),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 4),
        ('BACKGROUND', (0, 1), (-1, -1), WHITE),
    ]
    for row_index in range(1, len(rows)):
        if row_index % 2 == 0:
            style_cmds.append(('BACKGROUND', (0, row_index), (-1, row_index), ZEBRA))
    table.setStyle(TableStyle(style_cmds))
    story.append(table)
    story.append(Spacer(1, 3 * mm))

    tax_rows = [('Subtotal', _money(po.subtotal))]
    if po.tax_mode == 'IGST':
        tax_rows.append((f'IGST {po.igst_percent or 0}%', _money(po.igst_amount)))
    else:
        tax_rows.append((f'CGST {po.cgst_percent or 0}%', _money(po.cgst_amount)))
        tax_rows.append((f'SGST {po.sgst_percent or 0}%', _money(po.sgst_amount)))
    tax_rows.append(('Round off', _money(po.round_off)))
    totals = []
    for tax_label, amount in tax_rows:
        totals.append([Paragraph(_esc(tax_label), cell), Paragraph(amount, cell_right)])
    totals.append([
        Paragraph('Grand total', ParagraphStyle('Grand', parent=cell, fontName='Times-Bold', textColor=WHITE, fontSize=10)),
        Paragraph(f'INR {_money(po.total_amount)}', ParagraphStyle('GrandAmt', parent=cell_right, fontName='Times-Bold', textColor=WHITE, fontSize=10)),
    ])
    totals_table = Table(totals, colWidths=[32 * mm, 32 * mm])
    totals_table.setStyle(TableStyle([
        ('ALIGN', (1, 0), (1, -1), 'RIGHT'),
        ('LINEBELOW', (0, 0), (-1, -2), 0.2, LINE),
        ('BACKGROUND', (0, -1), (-1, -1), NAVY),
        ('TOPPADDING', (0, 0), (-1, -1), 3),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
        ('LEFTPADDING', (0, 0), (-1, -1), 6),
        ('RIGHTPADDING', (0, 0), (-1, -1), 6),
        ('BACKGROUND', (0, -1), (-1, -1), NAVY),
        ('TOPPADDING', (0, -1), (-1, -1), 6),
        ('BOTTOMPADDING', (0, -1), (-1, -1), 6),
    ]))
    words = Paragraph(rupees_in_words(po.total_amount), ParagraphStyle('Words', parent=body, fontName='Times-Italic', textColor=NAVY))
    terms_text = _esc((po.po_comments or '').strip() or 'Please confirm acceptance of this order and the delivery date.')
    if (po.notes or '').strip():
        terms_text += f'<br/><br/><b>Notes</b><br/>{_esc(po.notes)}'
    terms = [
        Paragraph('TERMS', label),
        Spacer(1, 1.5 * mm),
        Paragraph(terms_text, small),
        Spacer(1, 2 * mm),
        words,
    ]
    split = Table([[terms, totals_table]], colWidths=[width - 68 * mm, 68 * mm])
    split.setStyle(TableStyle([
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('LEFTPADDING', (0, 0), (-1, -1), 0),
        ('RIGHTPADDING', (0, 0), (-1, -1), 0),
        ('ALIGN', (1, 0), (1, 0), 'RIGHT'),
    ]))
    story.append(split)

    reference_bits = []
    if po.pi_number:
        reference_bits.append(f'Our reference: {po.pi_number}')
    if po.reference_number:
        reference_bits.append(f'Buyer order: {po.reference_number}')
    if reference_bits:
        story.append(Spacer(1, 2 * mm))
        story.append(Paragraph(_esc(' · '.join(reference_bits)), small))

    story.append(Spacer(1, 8 * mm))
    sign_style = ParagraphStyle('Sign', parent=small, textColor=INK, fontSize=8, leading=11)
    sign = Table(
        [[
            [
                Paragraph(f'For {_esc(company_name)}', ParagraphStyle('ForCo', parent=body, fontName='Times-Bold', textColor=NAVY)),
                Spacer(1, 16 * mm),
                Paragraph('Authorised signatory', sign_style),
                Paragraph(_esc(po.order_placed_by or ''), sign_style),
            ],
            [
                Paragraph('Accepted for the supplier', ParagraphStyle('ForSup', parent=body, fontName='Times-Bold', textColor=NAVY)),
                Spacer(1, 16 * mm),
                Paragraph('Authorised signatory', sign_style),
                Paragraph(_esc(po.supplier_ack_name or 'Name and date'), sign_style),
            ],
        ]],
        colWidths=[width / 2.0, width / 2.0],
    )
    sign.setStyle(TableStyle([
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('LINEABOVE', (0, 0), (-1, 0), 0.6, NAVY),
        ('LEFTPADDING', (0, 0), (0, 0), 0),
        ('RIGHTPADDING', (1, 0), (1, 0), 0),
        ('TOPPADDING', (0, 0), (-1, -1), 6),
        ('LEFTPADDING', (1, 0), (1, 0), 8),
    ]))
    story.append(sign)
    if company and (company.pdf_footer_note or '').strip():
        story.append(Spacer(1, 4 * mm))
        story.append(Paragraph(_esc(company.pdf_footer_note), ParagraphStyle('Foot', parent=small, alignment=1)))

    def draw_page(canvas, document):
        canvas.saveState()
        canvas.setFillColor(MUTED)
        canvas.setFont('Times-Roman', 8)
        canvas.drawString(14 * mm, 8 * mm, company_name[:80])
        canvas.drawRightString(A4[0] - 14 * mm, 8 * mm, f'Page {document.page}')
        canvas.restoreState()

    doc.build(story, onFirstPage=draw_page, onLaterPages=draw_page)
    return buf.getvalue()
