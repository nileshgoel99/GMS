import React, { useEffect, useState, useMemo } from 'react';
import {
  Dialog, DialogTitle, DialogContent, DialogActions, Paper,
  Box, Button, Typography, Chip, Divider, CircularProgress,
  Table, TableHead, TableBody, TableRow, TableCell, Grid, IconButton,
} from '@mui/material';
import { Close, Assignment } from '@mui/icons-material';
import { alpha } from '@mui/material/styles';
import { ordersAPI } from '../../services/api';
import { slate } from '../../theme/appTheme';
import { formatDateDisplay } from '../../utils/formatDate';
import { sizeBreakdownColumn, sortSizeBreakdownEntries } from '../../utils/normalizeGarmentSize';
import { formatTrimVariantDisplay, sortIndentTrimLines } from '../trims/trimConstants';
import TrimOrderHistoryModal from '../trims/TrimOrderHistoryModal';

const STATUS_COLOR = { DRAFT: 'default', CONFIRMED: 'success' };

const buildColorQty = (piLines) => {
  const map = {};
  (piLines || []).forEach((l) => {
    if (l.color) map[l.color] = (map[l.color] || 0) + (l.quantity_pcs || 0);
  });
  return map;
};

const val = (v) => (v != null && String(v).trim() !== '' ? v : '—');

const lineSizeText = (line) => sortSizeBreakdownEntries(line?.size_breakdown || [])
  .map((entry) => {
    const column = sizeBreakdownColumn(entry);
    const qty = parseInt(entry?.qty, 10) || 0;
    if (!column || qty <= 0) return '';
    return `${column.label}: ${qty.toLocaleString()}`;
  })
  .filter(Boolean)
  .join(' · ');

/** 2 decimals; hide .00 */
const formatBomQty = (value) => {
  if (value === '' || value == null) return '';
  const n = typeof value === 'number' ? value : parseFloat(value);
  if (!Number.isFinite(n)) return String(value ?? '');
  const fixed = n.toFixed(2);
  return fixed.endsWith('.00') ? fixed.slice(0, -3) : fixed;
};
const qtyVal = (v) => {
  const formatted = formatBomQty(v);
  return formatted !== '' ? formatted : '—';
};

const viewHeadSx = {
  fontWeight: 700,
  fontSize: '0.78rem',
  py: 1,
  px: 1.25,
  whiteSpace: 'nowrap',
  bgcolor: alpha(slate[900], 0.04),
  borderBottom: `1px solid ${slate[200]}`,
};

const viewCellSx = (align = 'left') => ({
  py: 1.25,
  px: 1.25,
  fontSize: '0.85rem',
  verticalAlign: 'middle !important',
  textAlign: align,
  borderBottom: `1px solid ${slate[100]}`,
  lineHeight: 1.5,
});

const viewTableSx = {
  minWidth: 900,
  tableLayout: 'fixed',
  '& .MuiTableCell-root': {
    verticalAlign: 'middle !important',
  },
  '& .MuiTableBody-root .MuiTableRow-root': {
    height: 48,
  },
};

const InfoItem = ({ label, value }) => (
  <Box>
    <Typography sx={{ fontSize: '0.68rem', fontWeight: 700, color: 'text.secondary', textTransform: 'uppercase', letterSpacing: '0.06em', mb: 0.25 }}>
      {label}
    </Typography>
    <Typography sx={{ fontSize: '0.875rem', fontWeight: 600 }}>{val(value)}</Typography>
  </Box>
);

export default function IndentViewModal({ open, indentId, onClose, page = false }) {
  const [loading, setLoading] = useState(false);
  const [indent, setIndent] = useState(null);
  const [trimsMap, setTrimsMap] = useState({});
  const [trimOrders, setTrimOrders] = useState({});
  const [history, setHistory] = useState(null);

  useEffect(() => {
    if (!open || !indentId) {
      setIndent(null);
      return;
    }
    (async () => {
      setLoading(true);
      try {
        const indentRes = await ordersAPI.getIndent(indentId);
        const data = indentRes.data;
        setIndent(data);
        try {
          const ordersRes = await ordersAPI.getIndentTrimOrders(indentId);
          setTrimOrders(ordersRes.data?.lines || {});
        } catch {
          setTrimOrders({});
        }
        const trims = [...(data.linked_trims || [])];
        try {
          const trimsRes = await ordersAPI.getIndentTrimsLibrary();
          const library = Array.isArray(trimsRes.data) ? trimsRes.data : trimsRes.data?.results || [];
          library.forEach((t) => {
            if (!trims.some((m) => m.id === t.id)) trims.push(t);
          });
        } catch {
          try {
            const trimsRes = await ordersAPI.getTrimsMaster();
            const library = Array.isArray(trimsRes.data) ? trimsRes.data : trimsRes.data?.results || [];
            library.forEach((t) => {
              if (!trims.some((m) => m.id === t.id)) trims.push(t);
            });
          } catch {
            /* linked_trims only */
          }
        }
        setTrimsMap(Object.fromEntries(trims.map((t) => [t.id, t])));
      } catch (e) {
        console.error(e);
        alert('Failed to load indent.');
        onClose?.();
      } finally {
        setLoading(false);
      }
    })();
  }, [open, indentId, onClose]);

  const activeLines = useMemo(() => {
    if (!indent?.pi_lines) return [];
    const ids = indent.selected_pi_line_ids || [];
    if (!ids.length) return indent.pi_lines;
    return indent.pi_lines.filter((l) => ids.includes(l.id));
  }, [indent]);

  const colorQty = useMemo(() => buildColorQty(activeLines), [activeLines]);
  const totalQty = useMemo(() => Object.values(colorQty).reduce((s, v) => s + v, 0), [colorQty]);

  const supplierForTrim = (row) => {
    if (row?.supplier_name) {
      return row.supplier_country
        ? `${row.supplier_name} · ${row.supplier_country}`
        : row.supplier_name;
    }
    const master = row.trim ? trimsMap[row.trim] : null;
    if (!master?.supplier_name) return '—';
    return master.supplier_country
      ? `${master.supplier_name} · ${master.supplier_country}`
      : master.supplier_name;
  };

  const Frame = page ? Paper : Dialog;
  const TitleBar = page ? Box : DialogTitle;
  const Body = page ? Box : DialogContent;
  const Footer = page ? Box : DialogActions;
  const frameProps = page
    ? { elevation: 0, sx: { borderRadius: 2, border: `1px solid ${slate[200]}`, bgcolor: '#fff', overflow: 'hidden' } }
    : { open, onClose, maxWidth: 'lg', fullWidth: true, PaperProps: { sx: { borderRadius: 2, maxHeight: '92vh' } } };

  return (
    <Frame {...frameProps}>
      <TitleBar sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 2, px: 2.5 }}>
        <Assignment sx={{ color: 'primary.main' }} />
        <Box sx={{ flex: 1 }}>
          <Typography sx={{ fontWeight: 800, fontSize: '1.05rem' }}>
            {indent ? `Indent ${indent.indent_number}` : 'Indent Details'}
          </Typography>
          {indent && (
            <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>
              PI {indent.pi_number} · {formatDateDisplay(indent.indent_date)}
            </Typography>
          )}
        </Box>
        {indent && (
          <Chip label={indent.status} size="small" color={STATUS_COLOR[indent.status] || 'default'}
            sx={{ fontWeight: 700, fontSize: '0.68rem', mr: 1 }} />
        )}
        <IconButton size="small" onClick={onClose}><Close /></IconButton>
      </TitleBar>
      <Divider />

      <Body sx={{ px: 2.5, py: 2 }}>
        {loading && (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
            <CircularProgress />
          </Box>
        )}

        {!loading && indent && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
            {/* Summary */}
            <Grid container spacing={2}>
              <Grid item xs={6} sm={3}><InfoItem label="Indent No" value={indent.indent_number} /></Grid>
              <Grid item xs={6} sm={3}><InfoItem label="Date" value={formatDateDisplay(indent.indent_date)} /></Grid>
              <Grid item xs={6} sm={3}><InfoItem label="PI Reference" value={indent.pi_number} /></Grid>
              <Grid item xs={6} sm={3}><InfoItem label="Created By" value={indent.created_by_name} /></Grid>
            </Grid>

            {/* PI lines */}
            {activeLines.length > 0 && (
              <Box>
                <Typography sx={{ fontWeight: 700, fontSize: '0.8rem', mb: 1, color: 'text.secondary' }}>
                  PI Line Items ({activeLines.length})
                </Typography>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                  {activeLines.map((line) => {
                    const code = String(line.item_code || '').trim();
                    const sizes = lineSizeText(line);
                    return (
                      <Box
                        key={line.id}
                        sx={{
                          px: 1.25,
                          py: 0.85,
                          borderRadius: 1.5,
                          border: `1px solid ${slate[200]}`,
                          bgcolor: alpha(slate[50] || '#f8fafc', 0.8),
                        }}
                      >
                        <Typography sx={{ fontWeight: 700, fontSize: '0.82rem', lineHeight: 1.35 }}>
                          {line.item_name}
                        </Typography>
                        <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary', mt: 0.25 }}>
                          {[
                            code ? `Code ${code}` : '',
                            line.color,
                            `${(line.quantity_pcs || 0).toLocaleString()} pcs`,
                          ].filter(Boolean).join(' · ')}
                        </Typography>
                        {sizes ? (
                          <Typography sx={{ fontSize: '0.72rem', fontWeight: 650, mt: 0.4, lineHeight: 1.4 }}>
                            {sizes}
                          </Typography>
                        ) : null}
                      </Box>
                    );
                  })}
                </Box>
                <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, mt: 1 }}>
                  Total quantity: {totalQty.toLocaleString()} pcs
                </Typography>
              </Box>
            )}

            {/* Sign-off */}
            <Grid container spacing={2}>
              <Grid item xs={12} sm={4}><InfoItem label="Prepared By" value={indent.prepared_by} /></Grid>
              <Grid item xs={6} sm={4}><InfoItem label="Received By" value={indent.received_by} /></Grid>
              <Grid item xs={6} sm={4}><InfoItem label="Approved By" value={indent.approved_by} /></Grid>
            </Grid>

            {/* Fabric */}
            <Box>
              <Typography sx={{ fontWeight: 800, fontSize: '0.9rem', mb: 1 }}>Fabric</Typography>
              <Box sx={{ overflowX: 'auto', border: `1px solid ${slate[200]}`, borderRadius: 1.5 }}>
                <Table size="small" sx={viewTableSx}>
                  <TableHead>
                    <TableRow>
                      {[
                        { h: 'Material', a: 'left', w: '26%' },
                        { h: 'Color', a: 'left', w: '12%' },
                        { h: 'GSM', a: 'left', w: '10%' },
                        { h: 'Roll W (CMS)', a: 'left', w: '12%' },
                        { h: 'Cons./pc', a: 'left', w: '12%' },
                        { h: 'Unit', a: 'left', w: '10%' },
                        { h: 'Total', a: 'left', w: '18%' },
                      ].map((col) => (
                        <TableCell key={col.h} sx={{ ...viewHeadSx, textAlign: col.a, width: col.w }}>{col.h}</TableCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {(indent.fabric_lines || []).filter((r) => r.material?.trim()).length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={7} sx={{ ...viewCellSx('left'), color: 'text.disabled' }}>No fabric rows</TableCell>
                      </TableRow>
                    ) : (
                      (indent.fabric_lines || []).filter((r) => r.material?.trim()).map((row, i) => (
                        <TableRow key={i} hover>
                          <TableCell sx={viewCellSx('left')}>{row.material}</TableCell>
                          <TableCell sx={viewCellSx('left')}>{val(row.color)}</TableCell>
                          <TableCell sx={viewCellSx('left')}>{row.gsm ? `${row.gsm} GSM` : '—'}</TableCell>
                          <TableCell sx={viewCellSx('left')}>{row.roll_width ? `${row.roll_width} CMS` : '—'}</TableCell>
                          <TableCell sx={viewCellSx('left')}>{qtyVal(row.consumption_per_pc)}</TableCell>
                          <TableCell sx={{ ...viewCellSx('left'), fontWeight: 600 }}>{val(row.unit)}</TableCell>
                          <TableCell sx={{ ...viewCellSx('left'), fontWeight: 700 }}>{val(row.total_consumption)}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </Box>
            </Box>

            {/* Trims */}
            <Box>
              <Typography sx={{ fontWeight: 800, fontSize: '0.9rem', mb: 1 }}>Trims & Accessories</Typography>
              <Box sx={{ overflowX: 'auto', border: `1px solid ${slate[200]}`, borderRadius: 1.5 }}>
                <Table size="small" sx={{ ...viewTableSx, minWidth: 1000 }}>
                  <TableHead>
                    <TableRow>
                      {[
                        { h: 'Trim Name', a: 'left', w: '22%' },
                        { h: 'Properties', a: 'left', w: '22%' },
                        { h: 'Supplier', a: 'left', w: '16%' },
                        { h: 'Cons./pc', a: 'left', w: '10%' },
                        { h: 'Unit', a: 'left', w: '8%' },
                        { h: 'Total', a: 'left', w: '12%' },
                        { h: 'Tot. Unit', a: 'left', w: '8%' },
                        { h: 'Order status', a: 'left', w: '12%' },
                      ].map((col) => (
                        <TableCell key={col.h} sx={{ ...viewHeadSx, textAlign: col.a, width: col.w }}>{col.h}</TableCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {(() => {
                      const trimRows = sortIndentTrimLines(
                        (indent.trim_lines || []).filter((r) => r.trim_name?.trim()),
                      );
                      if (!trimRows.length) {
                        return (
                          <TableRow>
                            <TableCell colSpan={8} sx={{ ...viewCellSx('left'), color: 'text.disabled' }}>No trim rows</TableCell>
                          </TableRow>
                        );
                      }
                      return trimRows.map((row, i) => (
                        <TableRow key={i} hover>
                          <TableCell sx={viewCellSx('left')}>
                            <Typography sx={{ fontWeight: 600, fontSize: '0.85rem', textTransform: 'uppercase' }}>{row.trim_name}</Typography>
                            {row.category && (
                              <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{row.category}</Typography>
                            )}
                          </TableCell>
                          <TableCell sx={viewCellSx('left')}>
                            {formatTrimVariantDisplay(
                              row,
                              (row.trim && trimsMap[row.trim])
                                || Object.values(trimsMap).find(
                                  (t) => String(t.name || '').toLowerCase() === String(row.trim_name || '').toLowerCase(),
                                ),
                            ) || '—'}
                          </TableCell>
                          <TableCell sx={viewCellSx('left')}>{supplierForTrim(row)}</TableCell>
                          {row.parts?.length ? (
                            <>
                              <TableCell sx={{ ...viewCellSx('left'), whiteSpace: 'pre-line' }}>
                                {row.parts.map((p) => `${(p.label || 'Part').toUpperCase()}: ${qtyVal(p.consumption_per_pc)}`).join('\n')}
                              </TableCell>
                              <TableCell sx={{ ...viewCellSx('left'), fontWeight: 600, whiteSpace: 'pre-line' }}>
                                {row.parts.map((p) => val(p.unit)).join('\n')}
                              </TableCell>
                              <TableCell sx={{ ...viewCellSx('left'), fontWeight: 700, whiteSpace: 'pre-line' }}>
                                {row.parts.map((p) => `${(p.label || 'Part').toUpperCase()}: ${qtyVal(p.total_consumption)}`).join('\n')}
                              </TableCell>
                              <TableCell sx={{ ...viewCellSx('left'), fontWeight: 600, whiteSpace: 'pre-line' }}>
                                {row.parts.map((p) => val(p.total_unit || p.unit)).join('\n')}
                              </TableCell>
                            </>
                          ) : (
                            <>
                              <TableCell sx={viewCellSx('left')}>{qtyVal(row.consumption_per_pc)}</TableCell>
                              <TableCell sx={{ ...viewCellSx('left'), fontWeight: 600 }}>{val(row.unit)}</TableCell>
                              <TableCell sx={{ ...viewCellSx('left'), fontWeight: 700 }}>{qtyVal(row.total_consumption)}</TableCell>
                              <TableCell sx={{ ...viewCellSx('left'), fontWeight: 600 }}>{val(row.total_unit || row.unit)}</TableCell>
                            </>
                          )}
                          <TableCell sx={viewCellSx('left')}>
                            <OrderStatusCell
                              info={trimOrders[String(row.id)]}
                              onOpen={() => setHistory({
                                name: row.trim_name,
                                orders: trimOrders[String(row.id)]?.orders || [],
                              })}
                            />
                          </TableCell>
                        </TableRow>
                      ));
                    })()}
                  </TableBody>
                </Table>
              </Box>
            </Box>

            {indent.notes && (
              <Box>
                <Typography sx={{ fontWeight: 700, fontSize: '0.8rem', mb: 0.5, color: 'text.secondary' }}>Notes</Typography>
                <Typography sx={{ fontSize: '0.875rem', whiteSpace: 'pre-wrap' }}>{indent.notes}</Typography>
              </Box>
            )}
          </Box>
        )}
      </Body>

      <Footer sx={{ px: 2.5, py: 2, display: 'flex', justifyContent: 'flex-end' }}>
        <Button onClick={onClose} sx={{ fontWeight: 700, textTransform: 'none' }}>{page ? 'Back to indents' : 'Close'}</Button>
      </Footer>
      <TrimOrderHistoryModal
        open={Boolean(history)}
        trim={history ? { name: history.name } : null}
        orders={history?.orders || []}
        onClose={() => setHistory(null)}
      />
    </Frame>
  );
}

const ORDER_STATUS = {
  NOT_ORDERED: { label: 'Not ordered', color: 'default' },
  ORDERED: { label: 'Ordered', color: 'info' },
  PARTIAL: { label: 'Part arrived', color: 'warning' },
  RECEIVED: { label: 'Received', color: 'success' },
};

function OrderStatusCell({ info, onOpen }) {
  const status = info?.status || 'NOT_ORDERED';
  const meta = ORDER_STATUS[status] || ORDER_STATUS.NOT_ORDERED;
  if (status === 'NOT_ORDERED') {
    return <Chip size="small" label={meta.label} sx={{ height: 22, fontWeight: 700 }} />;
  }
  return (
    <Chip
      size="small"
      label={meta.label}
      color={meta.color}
      onClick={onOpen}
      sx={{ height: 22, fontWeight: 700, cursor: 'pointer' }}
    />
  );
}
