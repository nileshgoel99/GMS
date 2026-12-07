import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Dialog, DialogContent, DialogActions,
  Box, Button, Typography, Chip, Divider, IconButton, CircularProgress,
  Table, TableHead, TableBody, TableRow, TableCell,
} from '@mui/material';
import { Close, Assignment, Visibility } from '@mui/icons-material';
import { alpha } from '@mui/material/styles';
import { formatDateDisplay } from '../../utils/formatDate';
import { slate } from '../../theme/appTheme';
import { ordersAPI } from '../../services/api';

const STATUS_COLOR = {
  DRAFT: 'default',
  CONFIRMED: 'info',
  IN_PRODUCTION: 'warning',
  COMPLETED: 'success',
  CANCELLED: 'error',
};

const asList = (d) => (Array.isArray(d) ? d : d?.results ?? []);

const formatMoney = (amount, currency = 'USD') => {
  const num = Number(amount);
  if (Number.isNaN(num)) return '—';
  return `${currency} ${num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const headSx = {
  fontWeight: 700,
  fontSize: '0.75rem',
  py: 1,
  px: 1.5,
  whiteSpace: 'nowrap',
  bgcolor: alpha(slate[900], 0.04),
  borderBottom: `1px solid ${slate[200]}`,
  color: slate[600],
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
};

const cellSx = (align = 'left') => ({
  py: 1.25,
  px: 1.5,
  fontSize: '0.85rem',
  verticalAlign: 'middle',
  textAlign: align,
  borderBottom: `1px solid ${slate[100]}`,
});

export default function ActiveOrdersModal({ open, onClose, totalCount = 0 }) {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [fetched, setFetched] = useState(false);
  const [items, setItems] = useState([]);

  useEffect(() => {
    if (!open) {
      setItems([]);
      setFetched(false);
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        const rows = [];
        let page = 1;
        let more = true;
        while (more && page <= 40) {
          const res = await ordersAPI.getAll({ page });
          const data = res.data;
          rows.push(...asList(data));
          more = Boolean(data?.next);
          page += 1;
        }
        if (!cancelled) setItems(rows);
      } catch (e) {
        console.error(e);
        if (!cancelled) {
          alert('Failed to load orders.');
          onClose?.();
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          setFetched(true);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [open, onClose]);

  const handleView = (id) => {
    onClose?.();
    navigate(`/orders/pi/${id}/view`);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="lg"
      fullWidth
      PaperProps={{ sx: { borderRadius: 2, maxHeight: '90vh', overflow: 'hidden' } }}
    >
      <Box
        sx={{
          px: 2.5,
          py: 2,
          display: 'flex',
          alignItems: 'center',
          gap: 1.5,
          bgcolor: alpha('#0284c7', 0.08),
          borderBottom: `1px solid ${alpha('#0284c7', 0.2)}`,
        }}
      >
        <Box
          sx={{
            width: 44,
            height: 44,
            borderRadius: '12px',
            display: 'grid',
            placeItems: 'center',
            bgcolor: alpha('#0284c7', 0.15),
            color: '#0369a1',
            border: `1px solid ${alpha('#0284c7', 0.3)}`,
          }}
        >
          <Assignment sx={{ fontSize: 24 }} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 800, fontSize: '1.05rem', color: slate[900] }}>
            Active Orders
          </Typography>
          <Typography sx={{ fontSize: '0.8rem', color: 'text.secondary', mt: 0.25 }}>
            Highlighted rows are due for dispatch in the next 30 days
          </Typography>
        </Box>
        <Chip
          label={`${totalCount || items.length} PI(s)`}
          size="small"
          sx={{
            fontWeight: 700,
            bgcolor: alpha('#0284c7', 0.12),
            color: '#0369a1',
            border: `1px solid ${alpha('#0284c7', 0.25)}`,
            mr: 1,
          }}
        />
        <IconButton size="small" onClick={onClose}><Close /></IconButton>
      </Box>

      <DialogContent sx={{ px: 2.5, py: 2 }}>
        {(!fetched || loading) && (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
            <CircularProgress />
          </Box>
        )}

        {fetched && !loading && items.length === 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
            No proforma invoices yet.
          </Typography>
        )}

        {fetched && !loading && items.length > 0 && (
          <Box sx={{ overflowX: 'auto', border: `1px solid ${slate[200]}`, borderRadius: 1.5 }}>
            <Table size="small" sx={{ minWidth: 820 }}>
              <TableHead>
                <TableRow>
                  {['PI Number', 'Client', 'PI Date', 'Ex-factory', 'Qty', 'Amount', 'Status', ''].map((h) => (
                    <TableCell key={h || 'actions'} sx={{ ...headSx, textAlign: h === 'Qty' || h === 'Amount' ? 'right' : 'left' }}>
                      {h}
                    </TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {items.map((row) => {
                  const dueSoon = Boolean(row.dispatch_planned);
                  return (
                  <TableRow
                    key={row.id}
                    hover
                    sx={{
                      cursor: 'pointer',
                      bgcolor: dueSoon ? alpha('#d97706', 0.14) : 'transparent',
                      '&:hover': { bgcolor: dueSoon ? alpha('#d97706', 0.22) : alpha('#0284c7', 0.04) },
                    }}
                    onClick={() => handleView(row.id)}
                  >
                    <TableCell sx={{ ...cellSx(), fontFamily: 'monospace', fontWeight: 700, color: dueSoon ? '#b45309' : 'primary.main' }}>
                      {row.pi_number}
                    </TableCell>
                    <TableCell sx={cellSx()}>{row.client_name || '—'}</TableCell>
                    <TableCell sx={cellSx()}>{formatDateDisplay(row.order_date)}</TableCell>
                    <TableCell sx={{ ...cellSx(), fontWeight: dueSoon ? 800 : 500, color: dueSoon ? '#b45309' : slate[800] }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                        {formatDateDisplay(row.ex_factory_date)}
                        {dueSoon ? (
                          <Chip
                            label="Due"
                            size="small"
                            sx={{
                              height: 20,
                              fontWeight: 800,
                              fontSize: '0.65rem',
                              bgcolor: '#d97706',
                              color: '#fff',
                            }}
                          />
                        ) : null}
                      </Box>
                    </TableCell>
                    <TableCell sx={cellSx('right')} className="font-numeric">
                      {row.quantity != null ? Number(row.quantity).toLocaleString() : '—'}
                    </TableCell>
                    <TableCell sx={{ ...cellSx('right'), fontWeight: 700 }} className="font-numeric">
                      {formatMoney(row.total_amount, row.currency || 'USD')}
                    </TableCell>
                    <TableCell sx={cellSx()}>
                      <Chip
                        label={row.status?.replaceAll('_', ' ') || '—'}
                        size="small"
                        color={STATUS_COLOR[row.status] || 'default'}
                        sx={{ fontWeight: 700, fontSize: '0.65rem', textTransform: 'uppercase' }}
                      />
                    </TableCell>
                    <TableCell sx={cellSx()} align="center">
                      <IconButton size="small" color="primary" onClick={(e) => { e.stopPropagation(); handleView(row.id); }}>
                        <Visibility fontSize="small" />
                      </IconButton>
                    </TableCell>
                  </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Box>
        )}
      </DialogContent>

      <Divider />
      <DialogActions sx={{ px: 2.5, py: 1.5 }}>
        <Button onClick={onClose} sx={{ textTransform: 'none', fontWeight: 600 }}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
