import React, { useState } from 'react';
import {
  Dialog, DialogContent, DialogActions,
  Box, Button, Typography, Chip, Divider, IconButton,
  Table, TableHead, TableBody, TableRow, TableCell,
} from '@mui/material';
import { Close, Payments, Visibility } from '@mui/icons-material';
import { alpha, useTheme } from '@mui/material/styles';
import { formatDateDisplay } from '../../utils/formatDate';
import { slate } from '../../theme/appTheme';
import PurchaseBillViewModal from '../procurement/PurchaseBillViewModal';

const STATUS_COLOR = {
  DRAFT: 'default',
  DUE: 'warning',
  OPEN: 'warning',
  PARTIAL: 'info',
  PAID: 'success',
  CANCELLED: 'error',
};

const STATUS_LABEL = {
  DRAFT: 'Draft',
  DUE: 'Due',
  OPEN: 'Due',
  PARTIAL: 'Partial',
  PAID: 'Paid',
  CANCELLED: 'Cancelled',
};

const formatMoney = (amount, prefix = '₹') => {
  const num = Number(amount);
  if (Number.isNaN(num)) return '—';
  return `${prefix} ${num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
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

export default function PayablesDueModal({ open, onClose, monthLabel, summary, items = [] }) {
  const theme = useTheme();
  const accent = theme.palette.error.dark;
  const [detailId, setDetailId] = useState(null);
  const totalAmount = items.reduce((sum, row) => sum + (Number(row.balance_due ?? row.total_amount) || 0), 0);

  const handleClose = () => {
    setDetailId(null);
    onClose?.();
  };

  return (
    <>
      <Dialog
        open={open}
        onClose={handleClose}
        maxWidth="md"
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
            bgcolor: alpha(theme.palette.error.main, 0.08),
            borderBottom: `1px solid ${alpha(theme.palette.error.main, 0.2)}`,
          }}
        >
          <Box
            sx={{
              width: 44,
              height: 44,
              borderRadius: '12px',
              display: 'grid',
              placeItems: 'center',
              bgcolor: alpha(theme.palette.error.main, 0.15),
              color: accent,
              border: `1px solid ${alpha(theme.palette.error.main, 0.3)}`,
            }}
          >
            <Payments sx={{ fontSize: 24 }} />
          </Box>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontWeight: 800, fontSize: '1.05rem', color: slate[900] }}>
              Payables Due — {monthLabel || 'This Month'}
            </Typography>
            <Typography sx={{ fontSize: '0.8rem', color: 'text.secondary', mt: 0.25 }}>
              Purchase bills for material received — balance due this month
            </Typography>
          </Box>
          <IconButton size="small" onClick={handleClose}><Close /></IconButton>
        </Box>

        <DialogContent sx={{ px: 2.5, py: 2 }}>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 2,
              mb: 2,
              p: 1.75,
              borderRadius: 1.5,
              bgcolor: alpha(theme.palette.error.main, 0.06),
              border: `1px solid ${alpha(theme.palette.error.main, 0.18)}`,
            }}
          >
            <Box>
              <Typography sx={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: accent }}>
                Total Payable
              </Typography>
              <Typography
                className="font-numeric"
                sx={{ fontWeight: 800, fontSize: '1.35rem', color: accent, mt: 0.25, whiteSpace: 'nowrap' }}
              >
                {formatMoney(summary?.total_amount || totalAmount)}
              </Typography>
            </Box>
            <Chip
              label={`${summary?.count ?? items.length} bill(s)`}
              size="small"
              sx={{
                fontWeight: 700,
                bgcolor: alpha(theme.palette.error.main, 0.12),
                color: accent,
                border: `1px solid ${alpha(theme.palette.error.main, 0.25)}`,
              }}
            />
          </Box>

          {items.length === 0 ? (
            <Typography variant="body2" color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
              No payables due this month. Record a purchase bill entry when material is received.
            </Typography>
          ) : (
            <Box sx={{ overflowX: 'auto', border: `1px solid ${slate[200]}`, borderRadius: 1.5 }}>
              <Table size="small" sx={{ minWidth: 720 }}>
                <TableHead>
                  <TableRow>
                    {['Supplier Bill', 'Supplier', 'PO', 'Payment Due', 'Balance', 'Status', ''].map((h) => (
                      <TableCell key={h || 'actions'} sx={{ ...headSx, textAlign: h === 'Balance' ? 'right' : 'left' }}>
                        {h}
                      </TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {items.map((row) => (
                    <TableRow
                      key={row.id}
                      hover
                      sx={{ cursor: 'pointer', '&:hover': { bgcolor: alpha(theme.palette.error.main, 0.04) } }}
                      onClick={() => setDetailId(row.id)}
                    >
                      <TableCell sx={{ ...cellSx(), fontWeight: 700, color: 'primary.main' }}>
                        {row.bill_number}
                      </TableCell>
                      <TableCell sx={cellSx()}>{row.supplier_name || '—'}</TableCell>
                      <TableCell sx={cellSx()}>{row.po_number || '—'}</TableCell>
                      <TableCell sx={cellSx()}>{formatDateDisplay(row.payment_due_date || row.due_date)}</TableCell>
                      <TableCell sx={{ ...cellSx('right'), fontWeight: 700 }} className="font-numeric">
                        {formatMoney(row.balance_due ?? row.total_amount)}
                      </TableCell>
                      <TableCell sx={cellSx()}>
                        <Chip
                          label={STATUS_LABEL[row.status] || row.status || '—'}
                          size="small"
                          color={STATUS_COLOR[row.status] || 'default'}
                          sx={{ fontWeight: 700, fontSize: '0.65rem', textTransform: 'uppercase' }}
                        />
                      </TableCell>
                      <TableCell sx={cellSx()} align="center">
                        <IconButton size="small" color="primary" onClick={(e) => { e.stopPropagation(); setDetailId(row.id); }}>
                          <Visibility fontSize="small" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          )}
        </DialogContent>

        <Divider />
        <DialogActions sx={{ px: 2.5, py: 1.5 }}>
          <Button onClick={handleClose} sx={{ textTransform: 'none', fontWeight: 600 }}>Close</Button>
        </DialogActions>
      </Dialog>

      <PurchaseBillViewModal
        open={Boolean(detailId)}
        billId={detailId}
        onClose={() => setDetailId(null)}
      />
    </>
  );
}
