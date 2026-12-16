import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Box, Button, Chip, Link, Paper, Stack,
  Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { ArrowBack, OpenInNew } from '@mui/icons-material';
import PageHeader from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';
import { isAdminUser } from '../config/permissions';
import { suppliersAPI } from '../services/api';
import { slate } from '../theme/appTheme';
import { formatDateDisplay } from '../utils/formatDate';

const PENDING = new Set(['ORDERED', 'PARTIAL']);

const PO_STATUS = {
  DRAFT: 'Draft',
  ORDERED: 'Ordered',
  PARTIAL: 'Partly received',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
};

const BILL_STATUS = {
  DRAFT: 'Draft',
  DUE: 'Due',
  OPEN: 'Due',
  PARTIAL: 'Partly paid',
  PAID: 'Paid',
  CANCELLED: 'Cancelled',
};

const inr = (amount) => {
  const num = Number(amount);
  const safe = Number.isFinite(num) ? num : 0;
  return `₹ ${safe.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const qty = (amount) => {
  const num = Number(amount);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-IN', { maximumFractionDigits: 2 });
};

const deliveryPhrase = (po) => {
  if (!po.expected_delivery_date) return 'No delivery date';
  const days = po.days_until_delivery;
  if (days < 0) {
    const late = Math.abs(days);
    return `${late} day${late === 1 ? '' : 's'} overdue`;
  }
  if (days === 0) return 'Due today';
  return `Due in ${days} day${days === 1 ? '' : 's'}`;
};

const billDuePhrase = (bill, asOf) => {
  if (!bill.due_date) return 'No due date';
  const due = bill.due_date;
  if (due < asOf) return 'Overdue';
  if (due === asOf) return 'Due today';
  return 'Upcoming';
};

const SummaryCard = ({ label, value, detail, tone = 'primary' }) => (
  <Paper
    elevation={0}
    sx={{
      p: 2,
      borderRadius: '12px',
      border: '1px solid',
      borderColor: 'divider',
      borderLeft: '3px solid',
      borderLeftColor: tone === 'warning' ? 'warning.main' : tone === 'error' ? 'error.main' : 'primary.main',
    }}
  >
    <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 650, letterSpacing: '0.04em' }}>
      {label}
    </Typography>
    <Typography className="font-numeric" sx={{ fontWeight: 700, fontSize: '1.25rem', letterSpacing: '-0.03em', lineHeight: 1.2, mt: 0.5, whiteSpace: 'nowrap' }}>
      {value}
    </Typography>
    {detail ? (
      <Typography variant="caption" color="text.secondary">{detail}</Typography>
    ) : null}
  </Paper>
);

const PurchaseEntryLinks = ({ entries, onOpen }) => {
  if (!entries?.length) return null;
  return (
    <Stack spacing={0.15} sx={{ mt: 0.35, alignItems: 'flex-start' }}>
      {entries.map((entry) => (
        <Link
          key={entry.id}
          component="button"
          type="button"
          underline="hover"
          title={`${entry.internal_ref || entry.bill_number} · ${formatDateDisplay(entry.bill_date)}`}
          onClick={() => onOpen(entry.id)}
          sx={{
            fontSize: '0.72rem',
            fontWeight: 650,
            lineHeight: 1.35,
            textAlign: 'left',
            maxWidth: 280,
          }}
        >
          {entry.bill_number}
          {entry.quantity ? ` · ${qty(entry.quantity)} ${entry.unit || ''}`.trim() : ''}
        </Link>
      ))}
    </Stack>
  );
};

const LineTable = ({ lines, isAdmin, markingId, onMark, onOpenPurchase }) => (
  <Table size="small" sx={{ minWidth: 640, '& td, & th': { borderColor: slate[100], py: 0.85 }, '& td.font-numeric': { whiteSpace: 'nowrap' } }}>
    <TableHead>
      <TableRow>
        {['Item', 'Ordered', 'Received', 'Still open'].map((heading) => (
          <TableCell key={heading} sx={{ fontSize: '0.72rem', fontWeight: 700, color: 'text.secondary' }}>{heading}</TableCell>
        ))}
      </TableRow>
    </TableHead>
    <TableBody>
      {lines.map((line) => {
        const open = Number(line.quantity_pending) > 0;
        const closedOffStock = Number(line.quantity_closed_without_stock) > 0;
        return (
          <TableRow key={line.id}>
            <TableCell sx={{ fontSize: '0.84rem' }}>
              {line.particulars || 'Line'}
              {closedOffStock ? (
                <Typography variant="caption" display="block" color="text.secondary">
                  {qty(line.quantity_closed_without_stock)} {line.unit} marked received, not added to stock
                </Typography>
              ) : null}
              <PurchaseEntryLinks entries={line.purchase_entries} onOpen={onOpenPurchase} />
            </TableCell>
            <TableCell className="font-numeric" sx={{ fontSize: '0.84rem' }}>{qty(line.quantity_ordered)} {line.unit}</TableCell>
            <TableCell className="font-numeric" sx={{ fontSize: '0.84rem' }}>{qty(line.quantity_received)} {line.unit}</TableCell>
            <TableCell className="font-numeric" sx={{ fontSize: '0.84rem', fontWeight: 700, color: open ? 'warning.dark' : 'success.dark' }}>
              <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
                <span>{open ? `${qty(line.quantity_pending)} ${line.unit}` : 'Received'}</span>
                {isAdmin && open ? (
                  <Button
                    size="small"
                    disabled={markingId === line.id}
                    onClick={() => onMark(line)}
                    sx={{ textTransform: 'none', fontWeight: 700, whiteSpace: 'nowrap' }}
                  >
                    Mark received
                  </Button>
                ) : null}
              </Stack>
            </TableCell>
          </TableRow>
        );
      })}
    </TableBody>
  </Table>
);

const OrderCard = ({ po, onOpen, onOpenPurchase, isAdmin, markingId, onMark }) => (
  <Paper
    elevation={0}
    sx={{
      p: { xs: 1.5, sm: 2 },
      borderRadius: '12px',
      border: '1px solid',
      borderColor: po.overdue ? alpha('#d97706', 0.45) : 'divider',
      bgcolor: po.overdue ? alpha('#d97706', 0.04) : 'background.paper',
    }}
  >
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} justifyContent="space-between" alignItems={{ sm: 'flex-start' }}>
      <Box sx={{ minWidth: 0 }}>
        <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
          <Typography sx={{ fontWeight: 700 }}>{po.po_number}</Typography>
          <Chip size="small" label={PO_STATUS[po.status] || po.status} sx={{ height: 22, fontWeight: 700, fontSize: '0.68rem' }} />
          {po.overdue ? <Chip size="small" color="warning" label={deliveryPhrase(po)} sx={{ height: 22, fontWeight: 700, fontSize: '0.68rem' }} /> : null}
        </Stack>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          Ordered {formatDateDisplay(po.order_date)}
          {' · '}
          Delivery {formatDateDisplay(po.expected_delivery_date)}
          {po.overdue ? '' : ` · ${deliveryPhrase(po)}`}
          {' · '}
          {po.lines_received} of {po.line_count} {po.line_count === 1 ? 'line' : 'lines'} fully received
        </Typography>
      </Box>
      <Stack direction="row" spacing={1} alignItems="center" sx={{ flexShrink: 0 }}>
        <Typography className="font-numeric" sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{inr(po.total_amount)}</Typography>
        <Button size="small" endIcon={<OpenInNew sx={{ fontSize: 16 }} />} onClick={() => onOpen(po.id)} sx={{ textTransform: 'none', fontWeight: 700 }}>
          Open
        </Button>
      </Stack>
    </Stack>

    <Box sx={{ mt: 1.5, overflowX: 'auto' }}>
      {po.lines.length ? (
        <LineTable
          lines={po.lines}
          isAdmin={isAdmin && PENDING.has(po.status)}
          markingId={markingId}
          onMark={onMark}
          onOpenPurchase={onOpenPurchase}
        />
      ) : (
        <Typography variant="body2" color="text.secondary">No lines on this purchase order.</Typography>
      )}
    </Box>

    <Box sx={{ mt: 1.5 }}>
      <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, letterSpacing: '0.04em' }}>
        PAYMENT
      </Typography>
      <Typography variant="body2" sx={{ mt: 0.25 }}>
        {po.payment_terms || 'No payment terms on this purchase order'}
        {po.payment_due_date ? ` · Due ${formatDateDisplay(po.payment_due_date)}` : ''}
      </Typography>
      {po.bills.length ? (
        <Stack spacing={0.5} sx={{ mt: 1 }}>
          {po.bills.map((bill) => (
            <Typography key={bill.id} variant="body2" color="text.secondary">
              Bill {bill.bill_number} · {BILL_STATUS[bill.status] || bill.status} · due {formatDateDisplay(bill.due_date)} · balance {inr(bill.balance_due)}
            </Typography>
          ))}
        </Stack>
      ) : null}
    </Box>
  </Paper>
);

const matchesQuery = (supplier, query) => {
  if (!query) return { bills: supplier.payment_schedule, orders: supplier.purchase_orders };
  const hit = (value) => String(value || '').toLowerCase().includes(query);
  const bills = supplier.payment_schedule.filter((bill) => hit(bill.bill_number) || hit(bill.internal_ref));
  const orders = supplier.purchase_orders.filter((po) => (
    hit(po.po_number)
    || hit(po.payment_terms)
    || po.lines.some((line) => hit(line.particulars))
    || po.bills.some((bill) => hit(bill.bill_number))
  ));
  return { bills, orders };
};

export default function SupplierDashboardPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [markingId, setMarkingId] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setData(null);
    suppliersAPI.getDashboard(id)
      .then((res) => {
        if (active) setData(res.data);
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.response?.status === 404
          ? 'This supplier could not be found.'
          : 'This supplier dashboard could not be loaded.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [id]);

  const markReceived = async (line) => {
    const name = line.particulars || 'this item';
    const openQty = `${qty(line.quantity_pending)} ${line.unit || ''}`.trim();
    const confirmed = window.confirm(
      `Mark ${name} as already received?\n\n${openQty} will be closed for old purchase-order tracking. Nothing will be added to stock.`,
    );
    if (!confirmed) return;
    setMarkingId(line.id);
    try {
      const res = await suppliersAPI.markLineReceivedWithoutStock(id, line.id);
      setData(res.data);
    } catch (err) {
      const detail = err?.response?.data?.detail;
      alert(typeof detail === 'string' ? detail : 'This item could not be marked received. Try again.');
    } finally {
      setMarkingId(null);
    }
  };

  const supplier = data?.supplier;
  const summary = data?.summary || {};
  const asOf = data?.as_of || '';
  const filtered = useMemo(
    () => (supplier ? matchesQuery(supplier, search.trim().toLowerCase()) : { bills: [], orders: [] }),
    [supplier, search],
  );
  const pending = filtered.orders.filter((po) => PENDING.has(po.status));
  const drafts = filtered.orders.filter((po) => po.status === 'DRAFT');
  const place = supplier ? [supplier.city, supplier.country].filter(Boolean).join(', ') : '';
  const contactEmails = Array.isArray(supplier?.emails) && supplier.emails.length
    ? supplier.emails
    : (supplier?.email ? [supplier.email] : []);
  const contact = supplier ? [supplier.contact_person, supplier.phone, contactEmails.join(', ')].filter(Boolean).join(' · ') : '';

  return (
    <Box sx={{ p: { xs: 2, sm: 3 } }}>
      <PageHeader
        kicker="Suppliers"
        title={supplier?.name || 'Supplier dashboard'}
        subtitle="Pending purchase orders, quantities received, delivery dates, and the payment schedule."
        actions={(
          <Button startIcon={<ArrowBack />} onClick={() => navigate('/suppliers')} sx={{ textTransform: 'none', fontWeight: 700 }}>
            Supplier list
          </Button>
        )}
      />

      {error ? <Typography color="error">{error}</Typography> : null}
      {loading ? <Typography color="text.secondary">Loading supplier dashboard…</Typography> : null}

      {supplier ? (
        <Stack spacing={2.5}>
          <Typography variant="body2" color="text.secondary">
            {place || 'No address'}
            {contact ? ` · ${contact}` : ''}
            {supplier.payment_terms ? ` · Terms ${supplier.payment_terms}` : ''}
          </Typography>

          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' }, gap: 1.5 }}>
            <SummaryCard label="Pending orders" value={summary.pending_po_count || 0} detail="Ordered and partly received" />
            <SummaryCard label="Overdue deliveries" value={summary.overdue_po_count || 0} detail={`As of ${formatDateDisplay(asOf)}`} tone="warning" />
            <SummaryCard label="Lines still open" value={summary.lines_still_open || 0} detail="Not fully received" />
            <SummaryCard label="Still to pay" value={inr(summary.balance_due)} detail="Open purchase bills" tone="error" />
          </Box>

          <TextField
            size="small"
            placeholder="Search PO, item, or bill…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            sx={{ width: { xs: '100%', sm: 380 }, '& .MuiInputBase-root': { borderRadius: 2 } }}
          />

          <Box sx={{ overflowX: 'auto' }}>
            <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>Payment schedule</Typography>
            {filtered.bills.length ? (
              <Table size="small" sx={{ minWidth: 640, '& td, & th': { borderColor: slate[100], whiteSpace: 'nowrap' } }}>
                <TableHead>
                  <TableRow>
                    {['Bill', 'Due', 'Status', 'Total', 'Paid', 'Balance'].map((heading) => (
                      <TableCell key={heading} sx={{ fontSize: '0.72rem', fontWeight: 700, color: 'text.secondary' }}>{heading}</TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {filtered.bills.map((bill) => (
                    <TableRow key={bill.id}>
                      <TableCell sx={{ fontSize: '0.84rem' }}>{bill.bill_number}</TableCell>
                      <TableCell sx={{ fontSize: '0.84rem' }}>
                        {formatDateDisplay(bill.due_date)}
                        <Typography component="span" variant="caption" color={billDuePhrase(bill, asOf) === 'Overdue' ? 'warning.dark' : 'text.secondary'} sx={{ ml: 0.75 }}>
                          {billDuePhrase(bill, asOf)}
                        </Typography>
                      </TableCell>
                      <TableCell sx={{ fontSize: '0.84rem' }}>{BILL_STATUS[bill.status] || bill.status}</TableCell>
                      <TableCell className="font-numeric" sx={{ fontSize: '0.84rem' }}>{inr(bill.total_amount)}</TableCell>
                      <TableCell className="font-numeric" sx={{ fontSize: '0.84rem' }}>{inr(bill.amount_paid)}</TableCell>
                      <TableCell className="font-numeric" sx={{ fontSize: '0.84rem', fontWeight: 700 }}>{inr(bill.balance_due)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <Typography variant="body2" color="text.secondary">
                {search.trim() ? 'No bills match that search.' : 'No unpaid bills for this supplier.'}
              </Typography>
            )}
          </Box>

          <Box>
            <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>Pending purchase orders</Typography>
            {pending.length ? (
              <Stack spacing={1.5}>
                {pending.map((po) => (
                  <OrderCard
                    key={po.id}
                    po={po}
                    isAdmin={isAdmin}
                    markingId={markingId}
                    onMark={markReceived}
                    onOpen={(poId) => navigate(`/procurement/${poId}`)}
                    onOpenPurchase={(billId) => navigate(`/purchase-bills/${billId}`)}
                  />
                ))}
              </Stack>
            ) : (
              <Typography variant="body2" color="text.secondary">
                {search.trim() ? 'No purchase orders match that search.' : 'No ordered purchase orders are still open.'}
              </Typography>
            )}
          </Box>

          {drafts.length ? (
            <Box>
              <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 1 }}>Drafts</Typography>
              <Stack spacing={1.5}>
                {drafts.map((po) => (
                  <OrderCard
                    key={po.id}
                    po={po}
                    onOpen={(poId) => navigate(`/procurement/${poId}`)}
                    onOpenPurchase={(billId) => navigate(`/purchase-bills/${billId}`)}
                  />
                ))}
              </Stack>
            </Box>
          ) : null}
        </Stack>
      ) : null}
    </Box>
  );
}
