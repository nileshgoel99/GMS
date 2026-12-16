import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Box,
  Button,
  Typography,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Grid,
  IconButton,
  Chip,
  Tooltip,
  Paper,
  Table,
  TableHead,
  TableBody,
  TableRow,
  TableCell,
  Collapse,
} from '@mui/material';
import { DataGrid } from '@mui/x-data-grid';
import { Add, Edit, Delete, Visibility, ReceiptLong, Assignment, Autorenew, CheckCircleOutline } from '@mui/icons-material';
import { alpha, useTheme } from '@mui/material/styles';
import { useNavigate } from 'react-router-dom';
import PageHeader from '../components/PageHeader';
import DataGridShell from '../components/DataGridShell';
import { dataGridSx, slate, warm } from '../theme/appTheme';
import { formatDateDisplay } from '../utils/formatDate';
import { ordersAPI } from '../services/api';
import { sortSizeBreakdownEntries } from '../utils/normalizeGarmentSize';
import PoEditedPiNotice from '../components/PoEditedPiNotice';

// ── Status config ─────────────────────────────────────────────────────────────
const STATUS_OPTIONS = [
  { value: 'RECEIVED',      label: 'Received',      color: 'default'   },
  { value: 'ACKNOWLEDGED',  label: 'Acknowledged',   color: 'info'      },
  { value: 'IN_PRODUCTION', label: 'In Production',  color: 'warning'   },
  { value: 'SHIPPED',       label: 'Shipped',        color: 'secondary' },
  { value: 'COMPLETED',     label: 'Completed',      color: 'success'   },
  { value: 'CANCELLED',     label: 'Cancelled',      color: 'error'     },
];
const statusColor = (v) => STATUS_OPTIONS.find((s) => s.value === v)?.color ?? 'default';
const statusLabel = (v) => STATUS_OPTIONS.find((s) => s.value === v)?.label ?? v;

const fmtNum   = (n) => (n == null ? '—' : Number(n).toLocaleString());
const fmtMoney = (n, ccy = 'USD') =>
  n == null
    ? '—'
    : `${String(ccy || 'USD').trim().toUpperCase()} ${Number(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ── Detail dialog (read-only) ─────────────────────────────────────────────────
export function BuyerPoDetailDialog({ poId, onClose, onEdit, onGeneratePI, onCreateIndent }) {
  const theme = useTheme();
  const navigate = useNavigate();
  const [po, setPo] = useState(null);
  const [showBuyer, setShowBuyer] = useState(false);
  const [showTerms, setShowTerms] = useState(false);

  const goToGeneratePi = () => {
    onClose();
    if (onGeneratePI) onGeneratePI();
    else navigate(`/buyer-pos/${poId}/generate-pi`);
  };

  const goToViewPi = () => {
    onClose();
    navigate(`/orders/pi/${po.pi}/view`);
  };

  useEffect(() => {
    ordersAPI.getBuyerPO(poId).then((r) => setPo(r.data)).catch(console.error);
  }, [poId]);

  // Compact label+value block
  const F = ({ label, value, mono = false }) =>
    value ? (
      <Box>
        <Typography sx={{ fontSize: '0.62rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', color: slate[400], mb: 0.3 }}>
          {label}
        </Typography>
        <Typography sx={{ fontSize: '0.875rem', fontWeight: 700, color: slate[800], whiteSpace: 'pre-line', fontFamily: mono ? '"IBM Plex Mono", monospace' : 'inherit' }}>
          {value}
        </Typography>
      </Box>
    ) : null;

  // Section heading strip
  const SectionHead = ({ label, accent = slate[400] }) => (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2, mt: 0.5 }}>
      <Box sx={{ width: 3, height: 16, bgcolor: accent, borderRadius: 1, flexShrink: 0 }} />
      <Typography sx={{ fontSize: '0.65rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.12em', color: slate[500] }}>
        {label}
      </Typography>
      <Box sx={{ flex: 1, height: '1px', bgcolor: slate[100] }} />
    </Box>
  );

  return (
    <Dialog open onClose={onClose} maxWidth="md" fullWidth PaperProps={{ sx: { borderRadius: 3, overflow: 'hidden' } }}>
      {/* ── Header banner ── */}
      <Box sx={{ bgcolor: slate[900], px: 3, py: 2.5, display: 'flex', alignItems: 'center', gap: 2 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontSize: '0.65rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.1em', color: alpha('#fff', 0.45), mb: 0.25 }}>
            {po?.pi_ref ? `PI ${po.pi_ref}` : 'Proforma invoice'}
          </Typography>
          <Typography sx={{ fontWeight: 800, fontSize: '1.05rem', color: '#fff', letterSpacing: '-0.01em' }}>
            PI Details
          </Typography>
        </Box>
        {po && (
          <Chip
            label={statusLabel(po.status)}
            color={statusColor(po.status) === 'default' ? undefined : statusColor(po.status)}
            size="small"
            sx={{
              fontWeight: 800,
              fontSize: '0.7rem',
              letterSpacing: '0.04em',
              flexShrink: 0,
              ...(statusColor(po.status) === 'default' && {
                bgcolor: alpha('#fff', 0.15),
                color: '#fff',
                border: `1px solid ${alpha('#fff', 0.35)}`,
              }),
            }}
          />
        )}
        <IconButton size="small" onClick={onClose} sx={{ color: alpha('#fff', 0.5), flexShrink: 0, '&:hover': { color: '#fff' } }}>
          ✕
        </IconButton>
      </Box>

      <DialogContent sx={{ p: 0, bgcolor: '#f8fafc' }}>
        {!po ? (
          <Box sx={{ p: 4, textAlign: 'center' }}>
            <Typography sx={{ color: slate[400] }}>Loading…</Typography>
          </Box>
        ) : (
          <Box>
            {/* ── PO Identity row ── */}
            <Box sx={{ bgcolor: '#fff', px: 3, py: 2.5, borderBottom: `1px solid ${slate[100]}` }}>
              <Grid container spacing={3}>
                <Grid item xs={12} sm={6} md={3}><F label="PO Number"       value={po.po_number} mono /></Grid>
                <Grid item xs={6} sm={3}><F label="PO Date"         value={formatDateDisplay(po.po_date)} /></Grid>
                <Grid item xs={6} sm={3}><F label="Ex-Factory Date" value={formatDateDisplay(po.ex_factory_date)} /></Grid>
                <Grid item xs={6} sm={3}><F label="Currency"        value={po.currency} /></Grid>
              </Grid>
            </Box>

            {/* ── Buyer + Terms (collapsible row) ── */}
            <Box sx={{ borderBottom: `1px solid ${slate[100]}`, bgcolor: '#fff' }}>
              <Grid container>
                {/* Buyer block */}
                <Grid item xs={12} sm={6} sx={{ borderRight: { sm: `1px solid ${slate[100]}` } }}>
                  <Box
                    onClick={() => setShowBuyer(v => !v)}
                    sx={{ px: 3, py: 1.5, display: 'flex', alignItems: 'center', gap: 1.5, cursor: 'pointer', userSelect: 'none',
                      '&:hover': { bgcolor: alpha('#0369a1', 0.03) } }}
                  >
                    <Box sx={{ width: 3, height: 14, bgcolor: '#0369a1', borderRadius: 1, flexShrink: 0 }} />
                    <Typography sx={{ fontSize: '0.65rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.12em', color: slate[500], flex: 1 }}>
                      Buyer Details
                    </Typography>
                    {po.buyer_name && (
                      <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: slate[600], mr: 1 }} noWrap>
                        {po.buyer_name}
                      </Typography>
                    )}
                    <Typography sx={{ fontSize: '0.75rem', color: slate[400] }}>{showBuyer ? '▲' : '▼'}</Typography>
                  </Box>
                  <Collapse in={showBuyer}>
                    <Box sx={{ px: 3, pb: 2.5, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                      <F label="Bill To"  value={po.buyer_name} />
                      <F label="Contact"  value={po.buyer_contact} />
                      {po.buyer_address && <F label="Bill To Address" value={po.buyer_address} />}
                      {(po.ship_to_name || po.ship_to_customer_name) && (
                        <F label="Ship To" value={po.ship_to_name || po.ship_to_customer_name} />
                      )}
                      {po.ship_to_address && <F label="Ship To Address" value={po.ship_to_address} />}
                    </Box>
                  </Collapse>
                </Grid>

                {/* Commercial Terms block */}
                <Grid item xs={12} sm={6}>
                  <Box
                    onClick={() => setShowTerms(v => !v)}
                    sx={{ px: 3, py: 1.5, display: 'flex', alignItems: 'center', gap: 1.5, cursor: 'pointer', userSelect: 'none',
                      '&:hover': { bgcolor: alpha('#0f766e', 0.03) } }}
                  >
                    <Box sx={{ width: 3, height: 14, bgcolor: '#0f766e', borderRadius: 1, flexShrink: 0 }} />
                    <Typography sx={{ fontSize: '0.65rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.12em', color: slate[500], flex: 1 }}>
                      Commercial Terms
                    </Typography>
                    {po.delivery_terms && (
                      <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: slate[600], mr: 1 }} noWrap>
                        {po.delivery_terms}
                      </Typography>
                    )}
                    <Typography sx={{ fontSize: '0.75rem', color: slate[400] }}>{showTerms ? '▲' : '▼'}</Typography>
                  </Box>
                  <Collapse in={showTerms}>
                    <Box sx={{ px: 3, pb: 2.5, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                      {po.delivery_terms  && <F label="Terms of Delivery" value={po.delivery_terms} />}
                      {po.payment_terms   && <F label="Terms of Payment"  value={po.payment_terms} />}
                      <Grid container spacing={2}>
                        {po.delivery_method && <Grid item xs={12} sm={4}><F label="Delivery Method"  value={po.delivery_method} /></Grid>}
                        {po.packaging_terms && <Grid item xs={12} sm={4}><F label="Packaging Terms"  value={po.packaging_terms} /></Grid>}
                      </Grid>
                    </Box>
                  </Collapse>
                </Grid>
              </Grid>
            </Box>

            {/* ── Line Items ── */}
            <Box sx={{ px: 3, py: 2.5 }}>
              <SectionHead label={`Line Items · ${(po.lines || []).length} Styles`} accent="#0f766e" />

              {(po.lines || []).map((line, i) => (
                <Paper
                  key={line.id}
                  elevation={0}
                  sx={{
                    mb: 1.5,
                    borderRadius: 2,
                    overflow: 'hidden',
                    border: `1px solid ${i % 2 === 0 ? slate[200] : alpha('#0f766e', 0.18)}`,
                    bgcolor: i % 2 === 0 ? '#fff' : alpha('#0f766e', 0.03),
                  }}
                >
                  {/* Line header */}
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.25, bgcolor: i % 2 === 0 ? slate[50] : alpha('#0f766e', 0.06), borderBottom: `1px solid ${i % 2 === 0 ? slate[100] : alpha('#0f766e', 0.12)}`, flexWrap: 'wrap' }}>
                    <Box sx={{ fontFamily: '"IBM Plex Mono", monospace', fontSize: '0.65rem', fontWeight: 800, color: '#fff', bgcolor: slate[700], px: 1, py: 0.3, borderRadius: 0.75 }}>
                      L{i + 1}
                    </Box>
                    {line.item_code && (
                      <Typography sx={{ fontFamily: '"IBM Plex Mono", monospace', fontSize: '0.8rem', fontWeight: 700, color: '#0f766e', bgcolor: alpha('#0f766e', 0.08), px: 0.75, borderRadius: 0.75 }}>
                        {line.item_code}
                      </Typography>
                    )}
                    <Typography sx={{ fontWeight: 700, fontSize: '0.92rem', color: slate[800] }}>{line.item_name}</Typography>
                    {(line.indents || []).map((indent) => (
                      <Typography
                        key={indent.id}
                        component="a"
                        href={`/indents/${indent.id}/view`}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        sx={{
                          fontSize: '0.75rem',
                          fontWeight: 800,
                          color: '#7c3aed',
                          textDecoration: 'none',
                          fontFamily: '"IBM Plex Mono", monospace',
                          '&:hover': { textDecoration: 'underline' },
                        }}
                      >
                        {indent.indent_number}
                      </Typography>
                    ))}
                    {line.is_fabric && (
                      <Chip label="Fabric order" size="small" sx={{ height: 22, fontSize: '0.68rem', fontWeight: 800, bgcolor: alpha('#0f766e', 0.1), color: '#0f766e' }} />
                    )}
                    {line.color && <Chip label={line.color} size="small" variant="outlined" sx={{ height: 22, fontSize: '0.72rem', fontWeight: 700 }} />}
                    <Box sx={{ flex: 1 }} />
                    {line.unit_price && (
                      <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: slate[500] }}>
                        {fmtMoney(line.unit_price, po.currency)}{line.uom ? `/${line.uom}` : '/pc'}
                        {line.discount ? ` · ${line.discount}% off` : ''}
                      </Typography>
                    )}
                    {line.line_amount && (
                      <Typography sx={{ fontWeight: 800, fontSize: '0.95rem', color: '#0f766e' }}>
                        {fmtMoney(line.line_amount, po.currency)}
                      </Typography>
                    )}
                  </Box>

                  {/* Line body */}
                  <Box sx={{ px: 2, py: 1.5 }}>
                    {line.fabric && (
                      <Grid container spacing={2} sx={{ mb: (line.size_breakdown?.length || line.is_fabric) ? 1.5 : 0 }}>
                        <Grid item xs={12} sm={6}><F label="Fabric" value={line.fabric} /></Grid>
                      </Grid>
                    )}
                    {(line.size_breakdown || []).length > 0 ? (() => {
                      const sizes = sortSizeBreakdownEntries(line.size_breakdown);
                      const hasCodes = sizes.some((r) => r.product_code);
                      return (
                      <Box sx={{ overflowX: 'auto' }}>
                        <Table size="small" sx={{ '& td, & th': { px: 1.5, py: 0.75, borderColor: slate[100], textAlign: 'center' } }}>
                          <TableHead>
                            <TableRow sx={{ bgcolor: slate[50] }}>
                              {sizes.map((r, si) => (
                                <TableCell key={si} sx={{ fontWeight: 800, fontSize: '0.75rem', color: slate[600] }}>{r.size}</TableCell>
                              ))}
                              <TableCell sx={{ fontWeight: 800, fontSize: '0.75rem', color: slate[700], bgcolor: slate[100] }}>Total</TableCell>
                            </TableRow>
                          </TableHead>
                          <TableBody>
                            {hasCodes && (
                              <TableRow>
                                {sizes.map((r, si) => (
                                  <TableCell key={si} sx={{ fontWeight: 500, fontSize: '0.7rem', color: slate[500] }}>
                                    {r.product_code || '—'}
                                  </TableCell>
                                ))}
                                <TableCell sx={{ fontSize: '0.7rem', color: slate[400], bgcolor: alpha(slate[100], 0.5) }}>Code</TableCell>
                              </TableRow>
                            )}
                            <TableRow>
                              {sizes.map((r, si) => (
                                <TableCell key={si} sx={{ fontWeight: 600, fontSize: '0.875rem' }}>{fmtNum(r.qty)}</TableCell>
                              ))}
                              <TableCell sx={{ fontWeight: 900, fontSize: '0.95rem', color: slate[800], bgcolor: alpha(slate[100], 0.5) }}>
                                {fmtNum(line.quantity)}
                              </TableCell>
                            </TableRow>
                          </TableBody>
                        </Table>
                      </Box>
                      );
                    })() : (Number(line.quantity) > 0 || line.is_fabric) ? (
                      <Typography sx={{ fontSize: '0.85rem', fontWeight: 700, color: slate[700] }}>
                        {fmtNum(line.quantity)} {line.uom || (line.is_fabric ? 'MTRS' : 'PCS')}
                      </Typography>
                    ) : null}
                  </Box>
                </Paper>
              ))}

              {/* ── Order totals ── */}
              <Box sx={{ mt: 2, bgcolor: slate[900], borderRadius: 2, px: 3, py: 2, display: 'flex', gap: 4, justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap' }}>
                <Box sx={{ textAlign: 'right' }}>
                  <Typography sx={{ fontSize: '0.62rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', color: alpha('#fff', 0.4), mb: 0.3 }}>Styles</Typography>
                  <Typography sx={{ fontWeight: 900, fontSize: '1.25rem', color: '#f1f5f9' }}>{(po.lines || []).length}</Typography>
                </Box>
                <Box sx={{ textAlign: 'right' }}>
                  <Typography sx={{ fontSize: '0.62rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', color: alpha('#fff', 0.4), mb: 0.3 }}>Total Qty</Typography>
                  <Typography sx={{ fontWeight: 900, fontSize: '1.25rem', color: '#f1f5f9', fontVariantNumeric: 'tabular-nums' }}>{fmtNum(po.total_qty)}</Typography>
                </Box>
                {(Number(po.overall_discount) > 0 || Number(po.overall_discount_amount) > 0) && (
                  <Box sx={{ textAlign: 'right' }}>
                    <Typography sx={{ fontSize: '0.62rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', color: alpha('#fff', 0.4), mb: 0.3 }}>Overall Discount</Typography>
                    <Typography sx={{ fontWeight: 800, fontSize: '1.15rem', color: '#fbbf24', fontVariantNumeric: 'tabular-nums' }}>
                      {[
                        Number(po.overall_discount) > 0 ? `${Number(po.overall_discount)}%` : null,
                        Number(po.overall_discount_amount) > 0 ? fmtMoney(po.overall_discount_amount, po.currency) : null,
                      ].filter(Boolean).join(' + ')}
                    </Typography>
                  </Box>
                )}
                <Box sx={{ textAlign: 'right' }}>
                  <Typography sx={{ fontSize: '0.62rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', color: alpha('#fff', 0.4), mb: 0.3 }}>Advance Received</Typography>
                  <Typography sx={{ fontWeight: 800, fontSize: '1.15rem', color: '#f8fafc', fontVariantNumeric: 'tabular-nums' }}>
                    {fmtMoney(po.advance_received || 0, po.currency)}
                  </Typography>
                </Box>
                {po.include_tax && Number(po.tax_percent) > 0 && (
                  <Box sx={{ textAlign: 'right' }}>
                    <Typography sx={{ fontSize: '0.62rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', color: alpha('#fff', 0.4), mb: 0.3 }}>{po.tax_kind || 'Tax'}</Typography>
                    <Typography sx={{ fontWeight: 800, fontSize: '1.15rem', color: '#f8fafc', fontVariantNumeric: 'tabular-nums' }}>
                      {`${Number(po.tax_percent)}%`}
                    </Typography>
                  </Box>
                )}
                <Box sx={{ textAlign: 'right' }}>
                  <Typography sx={{ fontSize: '0.62rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', color: alpha('#fff', 0.4), mb: 0.3 }}>Order Value</Typography>
                  <Typography sx={{ fontWeight: 900, fontSize: '1.5rem', color: theme.palette.primary.light, fontVariantNumeric: 'tabular-nums' }}>
                    {fmtMoney(po.total_value, po.currency)}
                  </Typography>
                  {po.include_tax && Number(po.tax_percent) > 0 && (
                    <Typography sx={{ fontSize: '0.68rem', color: alpha('#fff', 0.55), mt: 0.3 }}>
                      {`Includes ${po.tax_kind || 'tax'} ${Number(po.tax_percent)}%`}
                    </Typography>
                  )}
                </Box>
              </Box>

              {po.notes && (
                <Box sx={{ mt: 2, p: 2, bgcolor: '#fffbf0', border: `1px solid ${alpha('#b45309', 0.2)}`, borderRadius: 2 }}>
                  <Typography sx={{ fontSize: '0.62rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', color: '#b45309', mb: 0.5 }}>Notes</Typography>
                  <Typography sx={{ fontSize: '0.85rem', color: slate[700], whiteSpace: 'pre-line' }}>{po.notes}</Typography>
                </Box>
              )}

              {/* PO Document */}
              {po.po_document && (
                <Box sx={{ mt: 2, p: 2, bgcolor: alpha('#0f766e', 0.04), border: `1px solid ${alpha('#0f766e', 0.2)}`, borderRadius: 2, display: 'flex', alignItems: 'center', gap: 2 }}>
                  <Typography sx={{ fontSize: '0.62rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.1em', color: '#0f766e', flex: 1 }}>
                    📎 Original PO Document
                  </Typography>
                  <Button
                    size="small"
                    variant="outlined"
                    component="a"
                    href={po.po_document}
                    target="_blank"
                    rel="noopener noreferrer"
                    sx={{ fontWeight: 700, textTransform: 'none', borderColor: '#0f766e', color: '#0f766e', borderRadius: 1.5, fontSize: '0.78rem' }}
                  >
                    Open / Download
                  </Button>
                </Box>
              )}
            </Box>
          </Box>
        )}
      </DialogContent>

      {po?.pi && po?.pi_stale && (
        <Box sx={{ px: 3, pt: 1.5, pb: 0, bgcolor: '#fff', borderTop: `1px solid ${slate[100]}` }}>
          <PoEditedPiNotice show />
        </Box>
      )}

      <DialogActions sx={{ px: 3, py: 2, bgcolor: '#fff', borderTop: po?.pi && po?.pi_stale ? 'none' : `1px solid ${slate[100]}`, gap: 1 }}>
        <Button onClick={onClose} sx={{ color: slate[500], fontWeight: 700 }}>Close</Button>
        <Box sx={{ flex: 1 }} />
        <Button variant="outlined" onClick={onEdit} sx={{ fontWeight: 700, borderRadius: 1.5 }}>
          Edit PO
        </Button>
        {po?.pi && (
          <Button
            variant="outlined"
            startIcon={<Assignment />}
            onClick={() => {
              if (onCreateIndent) onCreateIndent(po.pi);
              else { onClose(); navigate(`/indents/new?piId=${po.pi}`); }
            }}
            sx={{ fontWeight: 700, borderRadius: 1.5, borderColor: '#7c3aed', color: '#7c3aed' }}
          >
            Create Indent
          </Button>
        )}
        {po?.pi ? (
          <>
            <Button
              variant="outlined"
              startIcon={<ReceiptLong />}
              onClick={goToViewPi}
              sx={{ fontWeight: 700, borderRadius: 1.5, borderColor: '#0f766e', color: '#0f766e' }}
            >
              View PI
            </Button>
            <Button
              variant="contained"
              startIcon={<Autorenew />}
              onClick={goToGeneratePi}
              sx={{ fontWeight: 700, borderRadius: 1.5, bgcolor: '#b45309', '&:hover': { bgcolor: '#92400e' } }}
            >
              Regenerate PI
            </Button>
          </>
        ) : (
          <Button
            variant="contained"
            startIcon={<ReceiptLong />}
            onClick={goToGeneratePi}
            sx={{ fontWeight: 700, borderRadius: 1.5, bgcolor: '#0f766e', '&:hover': { bgcolor: '#0d6560' } }}
          >
            Generate PI
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

// ── List page ─────────────────────────────────────────────────────────────────
export default function BuyerPOs() {
  const theme    = useTheme();
  const navigate = useNavigate();

  const [rows,      setRows]      = useState([]);
  const [loading,   setLoading]   = useState(true);
  const [search,    setSearch]    = useState('');
  const [detailId,  setDetailId]  = useState(null);
  const [detailRow, setDetailRow] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await ordersAPI.getBuyerPOs();
      setRows(res.data.results ?? res.data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this PO?')) return;
    await ordersAPI.deleteBuyerPO(id);
    loadData();
  };

  // Filtered rows
  const filteredRows = useMemo(() => {
    if (!search.trim()) return rows;
    const q = search.toLowerCase();
    return rows.filter(
      (r) =>
        r.po_number?.toLowerCase().includes(q) ||
        r.buyer_name?.toLowerCase().includes(q) ||
        r.customer_name?.toLowerCase().includes(q) ||
        r.buyer_contact?.toLowerCase().includes(q),
    );
  }, [rows, search]);

  const totalPcs = useMemo(() => filteredRows.reduce((s, r) => s + (r.total_qty || 0), 0), [filteredRows]);
  const totalVal = useMemo(() => filteredRows.reduce((s, r) => s + (parseFloat(r.total_value) || 0), 0), [filteredRows]);
  const totalCurrency = useMemo(() => {
    const codes = [...new Set(filteredRows.map((r) => (r.currency || 'USD').toUpperCase()))];
    return codes.length === 1 ? codes[0] : '';
  }, [filteredRows]);

  // Shared cell wrapper — vertically centres content and respects column alignment
  const cell = (align = 'left', children) => (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: align === 'right' ? 'flex-end' : align === 'center' ? 'center' : 'flex-start',
        width: '100%',
        height: '100%',
        px: 0.5,
      }}
    >
      {children}
    </Box>
  );

  // Grid styles
  const gridSx = {
    ...dataGridSx,
    width: '100%',
    bgcolor: '#fff',
    borderRadius: 2,
    border: `1px solid ${slate[200]}`,
    '& .MuiDataGrid-columnHeaders': {
      ...(dataGridSx['& .MuiDataGrid-columnHeaders'] || {}),
      bgcolor: slate[50],
      borderBottom: `2px solid ${slate[200]}`,
    },
    '& .MuiDataGrid-columnHeaderTitle': {
      fontWeight: 800,
      fontSize: '0.72rem',
      textTransform: 'uppercase',
      letterSpacing: '0.07em',
      color: slate[500],
    },
    '& .MuiDataGrid-cell': {
      borderBottom: `1px solid ${slate[100]}`,
      display: 'flex',
      alignItems: 'center',
    },
    '& .MuiDataGrid-row:hover': {
      bgcolor: `${alpha(theme.palette.primary.main, 0.04)} !important`,
    },
    '& .po-row--alt': {
      bgcolor: `${alpha(slate[100], 0.6)} !important`,
    },
    '& .po-row--alt:hover': {
      bgcolor: `${alpha(theme.palette.primary.main, 0.06)} !important`,
    },
  };

  const columns = [
    {
      field: 'po_number',
      headerName: 'PO Number',
      minWidth: 140,
      flex: 0.9,
      headerAlign: 'left',
      renderCell: (p) => cell('left',
        <Typography
          sx={{
            fontFamily: '"IBM Plex Mono", monospace',
            fontSize: '0.82rem',
            fontWeight: 800,
            color: theme.palette.primary.dark,
            bgcolor: alpha(theme.palette.primary.main, 0.08),
            px: 1.25,
            py: 0.4,
            borderRadius: 1,
            border: `1px solid ${alpha(theme.palette.primary.main, 0.2)}`,
            letterSpacing: '0.02em',
          }}
        >
          {p.value}
        </Typography>
      ),
    },
    {
      field: 'po_date',
      headerName: 'PO Date',
      minWidth: 105,
      flex: 0.6,
      align: 'center',
      headerAlign: 'center',
      renderCell: (p) => cell('center',
        <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: slate[700] }}>
          {formatDateDisplay(p.value)}
        </Typography>
      ),
    },
    {
      field: 'buyer_name',
      headerName: 'Buyer',
      minWidth: 180,
      flex: 1.4,
      headerAlign: 'left',
      renderCell: (p) => cell('left',
        <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 0.2 }}>
          <Typography sx={{ fontSize: '0.875rem', fontWeight: 700, lineHeight: 1.3, color: slate[900] }}>
            {p.value || p.row.customer_name || '—'}
          </Typography>
          {p.row.buyer_contact && (
            <Typography sx={{ fontSize: '0.72rem', color: slate[500], fontWeight: 500 }}>
              {p.row.buyer_contact}
            </Typography>
          )}
        </Box>
      ),
    },
    {
      field: 'lines_count',
      headerName: 'Lines',
      minWidth: 72,
      flex: 0.4,
      align: 'center',
      headerAlign: 'center',
      renderCell: (p) => cell('center',
        <Box
          sx={{
            minWidth: 28,
            height: 28,
            borderRadius: '50%',
            bgcolor: slate[100],
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Typography sx={{ fontWeight: 800, fontSize: '0.82rem', color: slate[700] }}>
            {p.value ?? '—'}
          </Typography>
        </Box>
      ),
    },
    {
      field: 'total_qty',
      headerName: 'Total Pcs',
      minWidth: 100,
      flex: 0.6,
      align: 'right',
      headerAlign: 'right',
      renderCell: (p) => cell('right',
        <Typography sx={{ fontWeight: 700, fontSize: '0.875rem', fontVariantNumeric: 'tabular-nums', color: slate[800] }}>
          {fmtNum(p.value)}
        </Typography>
      ),
    },
    {
      field: 'total_value',
      headerName: 'Order Value',
      minWidth: 145,
      flex: 0.85,
      align: 'right',
      headerAlign: 'right',
      renderCell: (p) => cell('right',
        <Box sx={{ textAlign: 'right' }}>
          <Typography sx={{ fontWeight: 700, fontSize: '0.875rem', fontVariantNumeric: 'tabular-nums', color: theme.palette.primary.dark }}>
            {fmtMoney(p.value, p.row.currency || 'USD')}
          </Typography>
          {p.row.include_tax && Number(p.row.tax_percent) > 0 && (
            <Typography sx={{ fontSize: '0.68rem', color: slate[500], lineHeight: 1.2 }}>
              {`${p.row.tax_kind || 'Tax'} ${Number(p.row.tax_percent)}%`}
            </Typography>
          )}
        </Box>
      ),
    },
    {
      field: 'ex_factory_date',
      headerName: 'Ex-Factory',
      minWidth: 110,
      flex: 0.65,
      align: 'center',
      headerAlign: 'center',
      renderCell: (p) => cell('center',
        <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: p.value ? slate[700] : slate[300] }}>
          {formatDateDisplay(p.value)}
        </Typography>
      ),
    },
    {
      field: 'status',
      headerName: 'Status',
      minWidth: 130,
      flex: 0.7,
      align: 'center',
      headerAlign: 'center',
      renderCell: (p) => cell('center',
        <Chip
          label={statusLabel(p.value)}
          color={statusColor(p.value)}
          size="small"
          sx={{ fontWeight: 700, fontSize: '0.72rem', letterSpacing: '0.03em' }}
        />
      ),
    },
    {
      field: 'pi_id',
      headerName: 'Proforma Invoice',
      minWidth: 168,
      flex: 0.95,
      align: 'center',
      headerAlign: 'center',
      sortable: false,
      renderCell: (p) => {
        if (p.row.pi_id) {
          return cell('center',
            <Tooltip title={p.row.pi_stale ? 'PO was edited. Regenerate the PI to apply the changes.' : 'View proforma invoice'}>
              <Box
                sx={{
                  display: 'inline-flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 0.35,
                  px: 1.25,
                  py: 0.65,
                  borderRadius: 1.5,
                  bgcolor: p.row.pi_stale ? alpha('#b45309', 0.08) : alpha('#0f766e', 0.07),
                  border: `1px solid ${p.row.pi_stale ? alpha('#b45309', 0.28) : alpha('#0f766e', 0.22)}`,
                  cursor: 'pointer',
                  transition: 'background-color 0.15s ease, border-color 0.15s ease',
                  '&:hover': {
                    bgcolor: p.row.pi_stale ? alpha('#b45309', 0.14) : alpha('#0f766e', 0.11),
                    borderColor: p.row.pi_stale ? alpha('#b45309', 0.45) : alpha('#0f766e', 0.38),
                  },
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  navigate(`/orders/pi/${p.row.pi_id}/view`);
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                  <CheckCircleOutline sx={{ fontSize: 15, color: p.row.pi_stale ? '#b45309' : '#0f766e' }} />
                  <Typography
                    sx={{
                      fontSize: '0.62rem',
                      fontWeight: 800,
                      letterSpacing: '0.1em',
                      textTransform: 'uppercase',
                      color: p.row.pi_stale ? '#b45309' : '#0f766e',
                      lineHeight: 1,
                    }}
                  >
                    {p.row.pi_stale ? 'PO edited' : 'PI raised'}
                  </Typography>
                </Box>
                <Typography
                  sx={{
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    color: slate[800],
                    fontFamily: '"IBM Plex Mono", monospace',
                    letterSpacing: '0.02em',
                    lineHeight: 1.2,
                  }}
                >
                  {p.row.pi_ref || 'View invoice'}
                </Typography>
              </Box>
            </Tooltip>
          );
        }

        return cell('center',
          <Tooltip title="Create proforma invoice from this PO">
            <Button
              size="small"
              variant="outlined"
              startIcon={<ReceiptLong sx={{ fontSize: 16 }} />}
              onClick={(e) => {
                e.stopPropagation();
                navigate(`/buyer-pos/${p.row.id}/generate-pi`);
              }}
              sx={{
                fontWeight: 700,
                fontSize: '0.72rem',
                textTransform: 'none',
                borderRadius: 1.5,
                py: 0.45,
                px: 1.35,
                borderColor: slate[300],
                color: slate[700],
                bgcolor: '#fff',
                whiteSpace: 'nowrap',
                '&:hover': {
                  borderColor: '#0f766e',
                  color: '#0f766e',
                  bgcolor: alpha('#0f766e', 0.04),
                },
              }}
            >
              Raise PI
            </Button>
          </Tooltip>
        );
      },
    },
    {
      field: 'actions',
      headerName: '',
      minWidth: 116,
      flex: 0.4,
      sortable: false,
      align: 'right',
      headerAlign: 'right',
      renderCell: (p) => cell('right',
        <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
          <Tooltip title="View details">
            <IconButton size="small" onClick={() => { setDetailId(p.row.id); setDetailRow(p.row); }}
              sx={{ color: slate[400], '&:hover': { color: theme.palette.primary.main, bgcolor: alpha(theme.palette.primary.main, 0.08) } }}>
              <Visibility sx={{ fontSize: 18 }} />
            </IconButton>
          </Tooltip>
          <Tooltip title="Edit">
            <IconButton size="small" onClick={() => navigate(`/buyer-pos/${p.row.id}`)}
              sx={{ color: slate[400], '&:hover': { color: theme.palette.info.main, bgcolor: alpha(theme.palette.info.main, 0.08) } }}>
              <Edit sx={{ fontSize: 18 }} />
            </IconButton>
          </Tooltip>
          <Tooltip title="Delete">
            <IconButton size="small" onClick={() => handleDelete(p.row.id)}
              sx={{ color: slate[400], '&:hover': { color: theme.palette.error.main, bgcolor: alpha(theme.palette.error.main, 0.08) } }}>
              <Delete sx={{ fontSize: 18 }} />
            </IconButton>
          </Tooltip>
        </Box>
      ),
    },
  ];

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 2 }}>
      <PageHeader title="Buyer POs" subtitle="Purchase orders received from buyers" />

      {/* Toolbar */}
      <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
        <TextField
          size="small"
          placeholder="Search PO number, buyer, contact…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          sx={{
            width: 280,
            '& .MuiOutlinedInput-root': { borderRadius: 1.5 },
            '& .MuiInputBase-input': { fontSize: '0.875rem' },
          }}
        />
        <Box sx={{ flex: 1 }} />
        {filteredRows.length > 0 && (
          <Typography sx={{ fontSize: '0.8rem', color: slate[500], fontVariantNumeric: 'tabular-nums' }}>
            {filteredRows.length} POs · {fmtNum(totalPcs)} pcs · {totalCurrency ? fmtMoney(totalVal, totalCurrency) : Number(totalVal).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </Typography>
        )}
        <Button variant="contained" startIcon={<Add />} onClick={() => navigate('/buyer-pos/new')} size="small">
          New Buyer PO
        </Button>
      </Box>

      {/* Grid */}
      <DataGridShell>
        <DataGrid
          rows={filteredRows}
          columns={columns}
          getRowId={(r) => r.id}
          getRowClassName={(p) =>
            filteredRows.findIndex((r) => r.id === p.id) % 2 === 1 ? 'po-row--alt' : ''
          }
          loading={loading}
          pageSizeOptions={[10, 25, 50]}
          initialState={{ pagination: { paginationModel: { pageSize: 25 } } }}
          disableRowSelectionOnClick
          rowHeight={64}
          columnHeaderHeight={48}
          onRowDoubleClick={(p) => { setDetailId(p.row.id); setDetailRow(p.row); }}
          sx={{ ...gridSx, height: '100%', border: 'none' }}
        />
      </DataGridShell>

      {/* Detail modal */}
      {detailId != null && (
        <BuyerPoDetailDialog
          poId={detailId}
          onClose={() => setDetailId(null)}
          onEdit={() => { setDetailId(null); navigate(`/buyer-pos/${detailId}`); }}
          onGeneratePI={() => {
            setDetailId(null);
            navigate(`/buyer-pos/${detailId}/generate-pi`);
          }}
        />
      )}
    </Box>
  );
}
