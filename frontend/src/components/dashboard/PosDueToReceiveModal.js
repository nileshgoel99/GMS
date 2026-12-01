import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Dialog, DialogContent, DialogActions,
  Box, Button, Typography, Chip, Divider, IconButton, Alert, CircularProgress,
} from '@mui/material';
import { Close, LocalShipping, NotificationsActive, ReceiptLong } from '@mui/icons-material';
import { alpha, useTheme } from '@mui/material/styles';
import { formatDateDisplay } from '../../utils/formatDate';
import { slate } from '../../theme/appTheme';
import { procurementAPI } from '../../services/api';

const dayOfMonth = (value) => {
  const iso = String(value || '').split('T')[0];
  const match = iso.match(/^\d{4}-\d{2}-(\d{2})$/);
  return match ? Number(match[1]) : null;
};

const weeksOfMonth = (items) => {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const lastDay = new Date(year, month + 1, 0).getDate();
  const monthName = now.toLocaleString('en', { month: 'short' });
  const weeks = [];
  for (let start = 1; start <= lastDay; start += 7) {
    const end = Math.min(start + 6, lastDay);
    weeks.push({
      key: start,
      title: `Week ${weeks.length + 1}`,
      range: `${start}–${end} ${monthName}`,
      items: items.filter((row) => {
        const day = dayOfMonth(row.expected_delivery_date);
        return day != null && day >= start && day <= end;
      }),
    });
  }
  return weeks;
};

const reminderLabel = (row) => {
  const count = Number(row.reminder_count) || 0;
  if (!count) return 'Not sent';
  const last = formatDateDisplay(row.last_reminder_at);
  return `Sent ${count} time${count === 1 ? '' : 's'} · last ${last}`;
};

export default function PosDueToReceiveModal({ open, onClose, monthLabel, summary, items = [], onReminderSent }) {
  const theme = useTheme();
  const navigate = useNavigate();
  const accent = theme.palette.info.dark;
  const [rows, setRows] = useState(items);
  const [sendingId, setSendingId] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setRows(items);
      setNotice('');
      setError('');
    }
  }, [open, items]);

  const weeks = useMemo(() => weeksOfMonth(rows), [rows]);

  const handleClose = () => {
    setNotice('');
    setError('');
    onClose?.();
  };

  const sendReminder = async (row) => {
    setSendingId(row.id);
    setError('');
    setNotice('');
    try {
      const res = await procurementAPI.sendDeliveryReminder(row.id);
      const data = res.data || {};
      const updated = {
        ...row,
        reminder_count: data.reminder_count,
        last_reminder_at: data.last_reminder_at,
        vendor_email: data.email || row.vendor_email,
      };
      setRows((prev) => prev.map((item) => (item.id === row.id ? updated : item)));
      onReminderSent?.(updated);
      const subject = encodeURIComponent(data.subject || '');
      const body = encodeURIComponent(data.body || '');
      window.location.href = `mailto:${data.email}?subject=${subject}&body=${body}`;
      setNotice(`Reminder recorded for ${row.po_number}. Your email draft is open.`);
    } catch (err) {
      const detail = err?.response?.data?.detail;
      setError(detail || 'Could not send the reminder.');
    } finally {
      setSendingId(null);
    }
  };

  const openPurchaseBill = (row) => {
    handleClose();
    navigate(`/purchase-bills/new?poId=${row.id}`);
  };

  return (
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
          bgcolor: alpha(theme.palette.info.main, 0.08),
          borderBottom: `1px solid ${alpha(theme.palette.info.main, 0.2)}`,
        }}
      >
        <Box
          sx={{
            width: 44,
            height: 44,
            borderRadius: '12px',
            display: 'grid',
            placeItems: 'center',
            bgcolor: alpha(theme.palette.info.main, 0.15),
            color: accent,
            border: `1px solid ${alpha(theme.palette.info.main, 0.3)}`,
          }}
        >
          <LocalShipping sx={{ fontSize: 24 }} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 800, fontSize: '1.05rem', color: slate[900] }}>
            POs incoming — {monthLabel || 'This month'}
          </Typography>
          <Typography sx={{ fontSize: '0.8rem', color: 'text.secondary', mt: 0.25 }}>
            Week-wise schedule from supplier PO delivery dates
          </Typography>
        </Box>
        <IconButton size="small" onClick={handleClose}><Close /></IconButton>
      </Box>

      <DialogContent sx={{ px: 2.5, py: 2 }}>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
            mb: 2,
            p: 2,
            borderRadius: 1.5,
            bgcolor: alpha(theme.palette.info.main, 0.06),
            border: `1px solid ${alpha(theme.palette.info.main, 0.18)}`,
          }}
        >
          <Typography
            variant="h3"
            className="font-numeric"
            sx={{ fontWeight: 700, color: accent, letterSpacing: '-0.03em' }}
          >
            {summary?.count ?? rows.length}
          </Typography>
          <Typography sx={{ fontWeight: 600, color: accent }}>
            PO(s) incoming this month
          </Typography>
        </Box>

        {error && <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => setError('')}>{error}</Alert>}
        {notice && <Alert severity="success" sx={{ mb: 1.5 }} onClose={() => setNotice('')}>{notice}</Alert>}

        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          {weeks.map((week) => (
            <Box
              key={week.key}
              sx={{
                border: `1px solid ${slate[200]}`,
                borderRadius: 1.5,
                overflow: 'hidden',
              }}
            >
              <Box
                sx={{
                  px: 1.5,
                  py: 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1,
                  bgcolor: alpha(slate[900], 0.03),
                  borderBottom: `1px solid ${slate[100]}`,
                }}
              >
                <Typography sx={{ fontWeight: 800, fontSize: '0.84rem', color: slate[800] }}>
                  {week.title}
                </Typography>
                <Typography sx={{ fontSize: '0.75rem', color: slate[500], fontWeight: 600 }}>
                  {week.range}
                </Typography>
                <Chip
                  size="small"
                  label={week.items.length}
                  sx={{ ml: 'auto', height: 20, fontWeight: 800, fontSize: '0.68rem' }}
                />
              </Box>
              {week.items.length === 0 ? (
                <Typography sx={{ px: 1.5, py: 1.25, fontSize: '0.8rem', color: slate[500] }}>
                  No deliveries scheduled
                </Typography>
              ) : week.items.map((row, index) => (
                <Box
                  key={row.id}
                  sx={{
                    px: 1.5,
                    py: 1.25,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1.5,
                    flexWrap: 'wrap',
                    borderTop: index ? `1px solid ${slate[100]}` : 'none',
                  }}
                >
                  <Box sx={{ flex: '1 1 220px', minWidth: 0 }}>
                    <Typography sx={{ fontFamily: 'monospace', fontWeight: 800, fontSize: '0.84rem', color: 'primary.main' }}>
                      {row.po_number}
                    </Typography>
                    <Typography sx={{ fontSize: '0.8rem', fontWeight: 600, color: slate[800] }}>
                      {row.vendor_name || row.supplier_name || '—'}
                    </Typography>
                    <Typography sx={{ fontSize: '0.72rem', color: slate[500] }}>
                      Delivery {formatDateDisplay(row.expected_delivery_date)}
                    </Typography>
                  </Box>
                  <Typography sx={{ flex: '1 1 180px', fontSize: '0.75rem', fontWeight: 700, color: Number(row.reminder_count) ? slate[700] : slate[400] }}>
                    {reminderLabel(row)}
                  </Typography>
                  <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={sendingId === row.id ? <CircularProgress size={14} color="inherit" /> : <NotificationsActive />}
                      disabled={sendingId === row.id}
                      onClick={() => sendReminder(row)}
                      sx={{ textTransform: 'none', fontWeight: 700 }}
                    >
                      Send reminder
                    </Button>
                    <Button
                      size="small"
                      variant="contained"
                      startIcon={<ReceiptLong />}
                      onClick={() => openPurchaseBill(row)}
                      sx={{ textTransform: 'none', fontWeight: 700 }}
                    >
                      Material arrived
                    </Button>
                  </Box>
                </Box>
              ))}
            </Box>
          ))}
        </Box>
      </DialogContent>

      <Divider />
      <DialogActions sx={{ px: 2.5, py: 1.5 }}>
        <Button onClick={handleClose} sx={{ textTransform: 'none', fontWeight: 600 }}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
