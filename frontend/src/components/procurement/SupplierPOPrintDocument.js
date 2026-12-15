import React from 'react';
import { formatDateDisplay } from '../../utils/formatDate';
import { supplyTypeLabel } from '../../utils/gstSupplyType';
import { parseParticulars } from '../../utils/parseParticulars';
import { continuedPageRules, flowRulesCss, isolatePrintRootCss, pageNumberRules } from '../../utils/documentPrint';

/** Brand palette — Gold #F3E21A · Rich Black #000000 · Navy #1E3A5F */
const BRAND = {
  gold: '#F3E21A',
  black: '#000000',
  navy: '#1E3A5F',
  navyDark: '#152a45',
  navyLight: 'rgba(30, 58, 95, 0.06)',
  white: '#ffffff',
  border: 'rgba(30, 58, 95, 0.18)',
  textMuted: '#475569',
  pageBg: '#ffffff',
};

const FONT = {
  display: '"Libre Baskerville", "Georgia", "Times New Roman", serif',
  body: '"Source Sans 3", "Segoe UI", system-ui, sans-serif',
};

const SECTION_GAP = 10;

export function supplierPoPrintCss(header = '', footer = header) {
  return `
@import url('https://fonts.googleapis.com/css2?family=Libre+Baskerville:wght@400;700&family=Source+Sans+3:wght@400;500;600;700&display=swap');

@media print {
  @page {
    size: A4 portrait;
    margin: 14mm 9mm 18mm 9mm;
    ${pageNumberRules(FONT.body, { header, footer })}
  }
  ${continuedPageRules()}
  ${isolatePrintRootCss('supplier-po-print-root')}
  #supplier-po-print-root {
    padding: 0 !important;
    background: ${BRAND.pageBg} !important;
    font-family: ${FONT.body} !important;
  }
  ${flowRulesCss('#supplier-po-print-root')}
  #supplier-po-print-root .po-print-page {
    break-after: auto !important;
    page-break-after: auto !important;
  }
  #supplier-po-print-root .po-print-watermark {
    position: fixed !important;
    inset: 0 !important;
  }
}
@media screen {
  #supplier-po-print-root { display: none !important; }
}
`;
}

export const SUPPLIER_PO_PRINT_STYLE = supplierPoPrintCss();

const pageStyle = {
  fontFamily: FONT.body,
  fontSize: '9.5pt',
  lineHeight: 1.45,
  color: BRAND.black,
  width: '100%',
  maxWidth: '192mm',
  margin: '0 auto',
  padding: '0',
  boxSizing: 'border-box',
  backgroundColor: BRAND.pageBg,
  position: 'relative',
  overflow: 'visible',
};

const contentWrap = {
  position: 'relative',
  zIndex: 1,
  padding: '2mm 1mm',
};

const tabular = { fontVariantNumeric: 'tabular-nums' };

const fmtMoney = (n) => {
  const num = Number(n);
  if (Number.isNaN(num)) return '—';
  return num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const BELOW_TWENTY = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigits(n) {
  if (n < 20) return BELOW_TWENTY[n];
  const ten = Math.floor(n / 10);
  const rest = n % 10;
  return rest ? `${TENS[ten]} ${BELOW_TWENTY[rest]}` : TENS[ten];
}

function threeDigits(n) {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (hundreds && rest) return `${BELOW_TWENTY[hundreds]} Hundred ${twoDigits(rest)}`;
  if (hundreds) return `${BELOW_TWENTY[hundreds]} Hundred`;
  return twoDigits(rest);
}

function rupeesInWords(amount) {
  let n = Math.round(Number(amount) || 0);
  if (n < 0) n = Math.abs(n);
  if (!n) return 'Rupees Zero Only';
  const crore = Math.floor(n / 10000000);
  n %= 10000000;
  const lakh = Math.floor(n / 100000);
  n %= 100000;
  const thousand = Math.floor(n / 1000);
  const rest = n % 1000;
  const parts = [];
  if (crore) parts.push(`${threeDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (rest) parts.push(threeDigits(rest));
  return `Rupees ${parts.join(' ')} Only`;
}

const lineTotal = (row) => {
  const q = parseFloat(row.quantity_ordered);
  const p = parseFloat(row.unit_price);
  if (Number.isNaN(q) || Number.isNaN(p)) return 0;
  return q * p;
};

const applyRoundOff = ({ subtotal, cgst, sgst, igst }) => {
  const rawTotal = subtotal + cgst + sgst + igst;
  const roundedTotal = Math.round(rawTotal);
  const roundOff = Math.round((roundedTotal - rawTotal) * 100) / 100;
  return { subtotal, cgst, sgst, igst, roundOff, total: roundedTotal };
};

const calcTotals = (po) => {
  const items = po.items || [];
  const subtotal = items.reduce((s, r) => s + lineTotal(r), 0);
  const sub = Math.round(subtotal * 100) / 100;
  if (po.tax_mode === 'IGST') {
    const pct = parseFloat(po.igst_percent) || 0;
    const igst = Math.round(sub * pct) / 100;
    return applyRoundOff({ subtotal: sub, cgst: 0, sgst: 0, igst });
  }
  const cgstPct = parseFloat(po.cgst_percent) || 0;
  const sgstPct = parseFloat(po.sgst_percent) || 0;
  const cgst = Math.round(sub * cgstPct) / 100;
  const sgst = Math.round(sub * sgstPct) / 100;
  return applyRoundOff({ subtotal: sub, cgst, sgst, igst: 0 });
};

function PrintSection({ children, last = false, allowBreak = false }) {
  return (
    <div
      className={allowBreak ? undefined : 'po-print-no-break'}
      style={{ marginBottom: last ? 0 : SECTION_GAP }}
    >
      {children}
    </div>
  );
}

const thStyle = (align = 'left') => ({
  border: `1px solid ${BRAND.navyDark}`,
  padding: '6px 8px',
  fontWeight: 600,
  fontSize: '8pt',
  fontFamily: FONT.body,
  textAlign: align,
  letterSpacing: '0.06em',
  textTransform: 'uppercase',
  backgroundColor: BRAND.navy,
  color: BRAND.white,
});

const tdStyle = (align = 'left', alt = false) => ({
  border: `1px solid ${BRAND.border}`,
  padding: '6px 8px',
  fontSize: '8.5pt',
  fontFamily: FONT.body,
  textAlign: align,
  verticalAlign: 'top',
  color: BRAND.black,
  backgroundColor: alt ? BRAND.navyLight : BRAND.white,
  lineHeight: 1.35,
});

const SectionHead = ({ title }) => (
  <div style={{
    background: BRAND.navy,
    color: BRAND.white,
    padding: '4px 10px',
    fontSize: '7pt',
    fontWeight: 600,
    fontFamily: FONT.body,
    letterSpacing: '0.1em',
    textTransform: 'uppercase',
  }}
  >
    {title}
  </div>
);

const PartyCell = ({ title, children }) => (
  <div style={{ border: `1px solid ${BRAND.border}`, borderRadius: 6, overflow: 'hidden', height: '100%' }}>
    <SectionHead title={title} />
    <div style={{ padding: '7px 10px', background: BRAND.white, fontSize: '7.5pt', lineHeight: 1.35, fontFamily: FONT.body }}>
      {children}
    </div>
  </div>
);

const MetaChip = ({ label, value }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, padding: '2px 0' }}>
    <span style={{
      fontSize: '6.5pt',
      color: BRAND.navy,
      fontWeight: 600,
      fontFamily: FONT.body,
      textTransform: 'uppercase',
      letterSpacing: '0.05em',
    }}
    >
      {label}
    </span>
    <span style={{
      fontSize: '8pt',
      fontWeight: 500,
      color: BRAND.black,
      fontFamily: FONT.body,
      wordBreak: 'break-word',
      lineHeight: 1.35,
    }}
    >
      {value || '—'}
    </span>
  </div>
);

const getItemParts = (row, trimsMap) => {
  const trim = row.trim ? trimsMap[row.trim] : null;
  const parsed = parseParticulars(row.particulars);
  const name = parsed.name || trim?.name || row.particulars || '—';
  const propsFromParticulars = parsed.properties
    .filter((line) => !line.startsWith('_pi_fabric_key:'))
    .join(' · ');
  const props = (row.property_label || propsFromParticulars || '')
    .replace(/\n/g, ' · ')
    .replace(/_pi_fabric_key:[^·]+( · )?/g, '')
    .trim();
  return { name, props };
};

function PoHeader({ po, company, companyName, addrLine, contactLine }) {
  return (
    <>
    <div style={{
      display: 'grid',
      gridTemplateColumns: company?.logo_url ? '48px 1fr auto' : '1fr auto',
      gap: 10,
      alignItems: 'center',
      padding: '10px 12px',
      background: BRAND.navy,
      borderRadius: 6,
      borderBottom: `3px solid ${BRAND.gold}`,
      color: BRAND.white,
    }}
    >
      {company?.logo_url && (
        <img
          src={company.logo_url}
          alt=""
          style={{ width: 44, height: 44, objectFit: 'contain', background: '#fff', borderRadius: 4, padding: 2 }}
        />
      )}
      <div style={{ minWidth: 0 }}>
        <div style={{ fontFamily: FONT.display, fontWeight: 700, fontSize: '13pt', lineHeight: 1.2, color: BRAND.white }}>
          {companyName}
        </div>
        {company?.tagline && (
          <div style={{ fontSize: '7pt', color: 'rgba(255,255,255,0.88)', marginTop: 2, fontFamily: FONT.body }}>
            {company.tagline}
          </div>
        )}
        {addrLine && <div style={{ fontSize: '7pt', opacity: 0.88, marginTop: 3, fontFamily: FONT.body, lineHeight: 1.35 }}>{addrLine}</div>}
        <div style={{ fontSize: '7pt', opacity: 0.88, marginTop: 2, fontFamily: FONT.body }}>
          {[contactLine, company?.tax_registration && `GSTIN: ${company.tax_registration}`].filter(Boolean).join(' · ')}
        </div>
      </div>
      <div style={{ textAlign: 'right', flexShrink: 0, paddingLeft: 8 }}>
        <div style={{ fontSize: '7pt', fontWeight: 600, letterSpacing: '0.16em', color: BRAND.white, fontFamily: FONT.body, opacity: 0.92 }}>
          PURCHASE ORDER
        </div>
        <div style={{ fontFamily: FONT.body, fontWeight: 700, fontSize: '11pt', marginTop: 3, color: BRAND.white, ...tabular }}>
          {po.po_number}
        </div>
      </div>
    </div>
    <div style={{
      marginTop: 8,
      fontSize: '9pt',
      color: BRAND.navy,
      fontFamily: FONT.display,
      fontStyle: 'italic',
    }}
    >
      Please supply the goods described below and confirm acceptance of this order.
    </div>
    </>
  );
}

function PoMeta({ po, piLabel, buyerPoLabel }) {
  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: 'repeat(4, 1fr)',
      gap: '6px 12px',
      padding: '8px 12px',
      background: BRAND.navyLight,
      border: `1px solid ${BRAND.border}`,
      borderRadius: 6,
    }}
    >
      <MetaChip label="Order Date" value={formatDateDisplay(po.order_date)} />
      <MetaChip label="Delivery" value={formatDateDisplay(po.expected_delivery_date)} />
      <MetaChip label="PI Ref" value={piLabel || '—'} />
      <MetaChip label="Buyer PO" value={buyerPoLabel || '—'} />
      {po.payment_terms && <MetaChip label="Payment Terms" value={po.payment_terms} />}
      {po.delivery_terms && <MetaChip label="Delivery Terms" value={po.delivery_terms} />}
      {po.transport_paid_by && (
        <MetaChip
          label="Transport"
          value={po.transport_paid_by === 'SUPPLIER' ? 'Paid by Supplier' : 'Paid by Buyer'}
        />
      )}
      <MetaChip label="Supply Type" value={supplyTypeLabel(po.tax_mode)} />
    </div>
  );
}

function PoParties({ po }) {
  return (
    <div style={{
      display: 'grid',
      gridTemplateColumns: '1fr 1fr 1fr',
      gap: 8,
    }}
    >
      <PartyCell title="Supplier">
        <strong style={{ fontSize: '7.5pt', fontFamily: FONT.body, color: BRAND.black }}>{po.vendor_name || '—'}</strong>
        {po.vendor_address && <div style={{ whiteSpace: 'pre-line', marginTop: 3, color: BRAND.textMuted, fontSize: '7pt' }}>{po.vendor_address}</div>}
        {[
          po.attention && `Attn: ${po.attention}`,
          po.vendor_phone,
          ...(Array.isArray(po.supplier_emails) && po.supplier_emails.length ? po.supplier_emails : [po.vendor_email]),
        ].filter(Boolean).map((t) => (
          <div key={t} style={{ color: BRAND.textMuted, marginTop: 2, fontSize: '8pt' }}>{t}</div>
        ))}
        {po.supplier_gst ? (
          <div style={{ color: BRAND.textMuted, marginTop: 2, fontSize: '8pt' }}>
            {(po.supplier_tax_id_type || 'GSTIN')} {po.supplier_gst}
          </div>
        ) : null}
      </PartyCell>
      <PartyCell title="Bill To">
        <div style={{ whiteSpace: 'pre-line', color: BRAND.textMuted, fontSize: '7pt' }}>{po.bill_to || '—'}</div>
      </PartyCell>
      <PartyCell title="Ship To">
        <div style={{ whiteSpace: 'pre-line', color: BRAND.textMuted, fontSize: '7pt' }}>{po.ship_to || '—'}</div>
      </PartyCell>
    </div>
  );
}

function PoItemsTable({ items, trimsMap }) {
  return (
    <div>
      <table
        className="po-print-items-table"
        style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontFamily: FONT.body }}
      >
        <thead>
          <tr>
            <th style={{ ...thStyle('center'), width: '4%' }}>#</th>
            <th style={{ ...thStyle('left'), width: '36%' }}>Particulars</th>
            <th style={{ ...thStyle('center'), width: '9%' }}>HSN</th>
            <th style={{ ...thStyle('right'), width: '10%' }}>Qty</th>
            <th style={{ ...thStyle('center'), width: '7%' }}>Unit</th>
            <th style={{ ...thStyle('right'), width: '12%' }}>Rate ₹</th>
            <th style={{ ...thStyle('right'), width: '14%' }}>Amount ₹</th>
          </tr>
        </thead>
        <tbody>
          {items.length === 0 ? (
            <tr>
              <td colSpan={7} style={{ ...tdStyle('center'), color: '#94a3b8', padding: 14 }}>No line items</td>
            </tr>
          ) : (
            items.map((row, i) => {
              const { name, props } = getItemParts(row, trimsMap);
              return (
                <tr key={row.id ?? i}>
                  <td style={{ ...tdStyle('center', i % 2 === 1), fontWeight: 600 }}>{row.serial_no || i + 1}</td>
                  <td style={{ ...tdStyle('left', i % 2 === 1), wordBreak: 'break-word' }}>
                    <div style={{ fontWeight: 600 }}>{name}</div>
                    {props ? (
                      <div style={{ fontSize: '6.8pt', color: BRAND.textMuted, marginTop: 2, lineHeight: 1.3 }}>
                        {props}
                      </div>
                    ) : null}
                  </td>
                  <td style={{ ...tdStyle('center', i % 2 === 1), ...tabular }}>{row.hsn_code || '—'}</td>
                  <td style={{ ...tdStyle('right', i % 2 === 1), fontWeight: 600, ...tabular }}>{fmtMoney(row.quantity_ordered)}</td>
                  <td style={{ ...tdStyle('center', i % 2 === 1) }}>{row.unit || 'PCS'}</td>
                  <td style={{ ...tdStyle('right', i % 2 === 1), ...tabular }}>{fmtMoney(row.unit_price)}</td>
                  <td style={{ ...tdStyle('right', i % 2 === 1), fontWeight: 600, ...tabular }}>{fmtMoney(lineTotal(row))}</td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

function PoFooter({ po, totals, companyName, company }) {
  return (
    <>
      <PrintSection allowBreak>
        <div style={{
          display: 'grid',
          gridTemplateColumns: '1fr 210px',
          gap: 14,
          alignItems: 'start',
        }}
        >
          <div style={{
            padding: '12px 14px',
            border: `1px solid ${BRAND.border}`,
            borderLeft: `4px solid ${BRAND.navy}`,
            borderRadius: 6,
            background: BRAND.white,
            minHeight: 52,
          }}
          >
            <div
              className="doc-heading"
              style={{
                fontSize: '7.5pt',
                fontWeight: 600,
                color: BRAND.navy,
                fontFamily: FONT.body,
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                marginBottom: 6,
              }}
            >
              Terms & Comments
            </div>
            <div style={{ fontSize: '7.5pt', color: BRAND.textMuted, whiteSpace: 'pre-line', lineHeight: 1.5, fontFamily: FONT.body }}>
              {po.po_comments || '—'}
            </div>
            {String(po.notes || '').trim() && (
              <div style={{ marginTop: 10, paddingTop: 8, borderTop: `1px dashed ${BRAND.border}` }}>
                <div
                  className="doc-heading"
                  style={{
                    fontSize: '7.5pt',
                    fontWeight: 600,
                    color: BRAND.navy,
                    fontFamily: FONT.body,
                    textTransform: 'uppercase',
                    letterSpacing: '0.08em',
                    marginBottom: 4,
                  }}
                >
                  Notes
                </div>
                <div style={{ fontSize: '7.5pt', color: BRAND.black, whiteSpace: 'pre-line', lineHeight: 1.5, fontFamily: FONT.body }}>
                  {po.notes}
                </div>
              </div>
            )}
          </div>
          <div className="po-print-no-break" style={{ border: `1px solid ${BRAND.navy}`, borderRadius: 6, overflow: 'hidden' }}>
            {[
              ['Subtotal', totals.subtotal],
              ...(po.tax_mode === 'IGST'
                ? [[`IGST ${po.igst_percent || 0}%`, totals.igst]]
                : [[`CGST ${po.cgst_percent || 0}%`, totals.cgst], [`SGST ${po.sgst_percent || 0}%`, totals.sgst]]),
              ['Round Off', totals.roundOff],
            ].map(([label, amt]) => (
              <div key={label} style={{
                display: 'flex',
                justifyContent: 'space-between',
                padding: '6px 12px',
                fontSize: '8pt',
                fontFamily: FONT.body,
                borderBottom: `1px solid ${BRAND.border}`,
                background: BRAND.white,
                color: BRAND.black,
              }}
              >
                <span>{label}</span>
                <span style={{ fontWeight: 600, ...tabular }}>₹ {fmtMoney(amt)}</span>
              </div>
            ))}
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              padding: '8px 12px',
              background: BRAND.navy,
              color: BRAND.white,
              fontWeight: 700,
              fontSize: '9pt',
              fontFamily: FONT.body,
            }}
            >
              <span>Grand Total</span>
            <span style={{ ...tabular }}>₹ {fmtMoney(totals.total)}</span>
          </div>
        </div>
        </div>
        <div style={{
          marginTop: 8,
          fontSize: '8.5pt',
          fontFamily: FONT.display,
          fontStyle: 'italic',
          color: BRAND.navy,
        }}
        >
          {rupeesInWords(totals.total)}
        </div>
      </PrintSection>

      <PrintSection last>
        <div style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: 12,
          paddingTop: 28,
        }}
        >
          <div style={{
            padding: '12px 14px',
            border: `1px solid ${BRAND.border}`,
            borderTop: `3px solid ${BRAND.navy}`,
            borderRadius: 6,
            background: BRAND.white,
          }}
          >
            <div style={{ fontSize: '9pt', fontWeight: 700, color: BRAND.navy, fontFamily: FONT.display, marginBottom: 6 }}>
              For {companyName}
            </div>
            <div style={{ fontSize: '8pt', marginBottom: 10, fontFamily: FONT.body, color: BRAND.black }}>
              {po.order_placed_by || ''}
            </div>
            <div style={{ fontSize: '8pt', marginTop: 56, fontFamily: FONT.body, color: BRAND.black }}>
              Authorised signatory
            </div>
          </div>
          <div style={{
            padding: '12px 14px',
            border: `1px solid ${BRAND.border}`,
            borderTop: `3px solid ${BRAND.navy}`,
            borderRadius: 6,
            background: BRAND.white,
          }}
          >
            <div style={{ fontSize: '9pt', fontWeight: 700, color: BRAND.navy, fontFamily: FONT.display, marginBottom: 6 }}>
              Accepted for the supplier
            </div>
            <div style={{ fontSize: '8pt', color: BRAND.textMuted, marginBottom: 10, fontFamily: FONT.body }}>
              Confirm acceptance of this order
            </div>
            <div style={{ fontSize: '8pt', marginTop: 56, fontFamily: FONT.body, color: BRAND.black }}>
              Authorised signatory
              {po.supplier_ack_name ? ` · ${po.supplier_ack_name}` : ''}
              {formatDateDisplay(po.supplier_ack_date) !== '—' ? ` · ${formatDateDisplay(po.supplier_ack_date)}` : ''}
            </div>
          </div>
        </div>

        {company?.pdf_footer_note && (
          <div style={{
            marginTop: 12,
            paddingTop: 10,
            borderTop: `1px dashed ${BRAND.border}`,
            fontSize: '7pt',
            color: BRAND.textMuted,
            fontFamily: FONT.body,
            textAlign: 'center',
            whiteSpace: 'pre-line',
            lineHeight: 1.45,
          }}
          >
            {company.pdf_footer_note}
          </div>
        )}
      </PrintSection>
    </>
  );
}

function CompanyWatermark({ company, companyName }) {
  const text = (company?.watermark_text || companyName || '').trim();
  if (!text && !company?.logo_url) return null;

  const displayText = text.toUpperCase().slice(0, 48);

  return (
    <div className="po-print-watermark" aria-hidden style={{ position: 'absolute', inset: 0, pointerEvents: 'none', userSelect: 'none', zIndex: 0 }}>
      {company?.logo_url && (
        <img
          src={company.logo_url}
          alt=""
          style={{
            position: 'absolute',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            width: 180,
            height: 180,
            objectFit: 'contain',
            opacity: 0.05,
          }}
        />
      )}
      {displayText && (
        <div style={{
          position: 'absolute',
          top: '48%',
          left: '50%',
          transform: 'translate(-50%, -50%) rotate(-35deg)',
          fontSize: '22pt',
          fontWeight: 700,
          fontFamily: FONT.display,
          color: 'rgba(30, 58, 95, 0.045)',
          letterSpacing: '0.14em',
          whiteSpace: 'nowrap',
        }}
        >
          {displayText}
        </div>
      )}
    </div>
  );
}

function PrintPage({ company, companyName, children }) {
  return (
    <div className="po-print-page" style={pageStyle}>
      <CompanyWatermark company={company} companyName={companyName} />
      <div style={contentWrap}>
        {children}
      </div>
    </div>
  );
}

export default function SupplierPOPrintDocument({ po, company, trimsMap = {} }) {
  if (!po) return null;

  const totals = calcTotals(po);
  const companyName = company?.legal_name || 'J.B. International';
  const piLabel = po.pi_number || (typeof po.pi === 'object' && po.pi?.pi_number) || null;
  const buyerPoLabel = po.reference_number
    || po.buyer_po_number
    || (typeof po.buyer_po === 'object' && po.buyer_po?.po_number)
    || null;

  const addrLine = [
    company?.address_line1,
    company?.address_line2,
    [company?.city, company?.region_state, company?.postal_code].filter(Boolean).join(', '),
    company?.country,
  ].filter(Boolean).join(' · ');

  const contactLine = [
    company?.phone && `Tel: ${company.phone}`,
    company?.email,
  ].filter(Boolean).join(' · ');

  const allItems = po.items || [];
  const headerProps = { po, company, companyName, addrLine, contactLine };

  return (
    <PrintPage company={company} companyName={companyName} poNumber={po.po_number}>
      <PrintSection><PoHeader {...headerProps} /></PrintSection>
      <PrintSection><PoMeta po={po} piLabel={piLabel} buyerPoLabel={buyerPoLabel} /></PrintSection>
      <PrintSection><PoParties po={po} /></PrintSection>
      <PrintSection allowBreak>
        <PoItemsTable items={allItems} trimsMap={trimsMap} />
      </PrintSection>
      <PoFooter po={po} totals={totals} companyName={companyName} company={company} />
    </PrintPage>
  );
}
