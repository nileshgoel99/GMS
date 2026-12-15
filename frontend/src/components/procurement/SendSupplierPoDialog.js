import React, { useEffect, useState } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography,
} from '@mui/material';
import { procurementAPI } from '../../services/api';

const INTERNAL_COPIES = [
  'shivangi.jain@jbinternational.co.in',
  'purchase@jbinternational.co.in',
];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function uniqueAddresses(values) {
  const seen = new Set();
  const list = [];
  (values || []).forEach((item) => {
    const address = String(item || '').trim();
    const key = address.toLowerCase();
    if (!address || seen.has(key)) return;
    seen.add(key);
    list.push(address);
  });
  return list;
}

export default function SendSupplierPoDialog({
  open,
  poId,
  poNumber,
  supplierName,
  initialEmails,
  onClose,
  onSent,
}) {
  const [recipients, setRecipients] = useState([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setRecipients(uniqueAddresses(initialEmails));
    setDraft('');
    setError('');
    setSending(false);
  }, [open, initialEmails]);

  const addDraft = (current = recipients) => {
    const address = draft.trim();
    if (!address) return current;
    if (!EMAIL_RE.test(address)) {
      setError('Enter a valid email address.');
      return null;
    }
    setError('');
    return uniqueAddresses([...current, address]);
  };

  const send = async () => {
    const next = addDraft();
    if (!next) return;
    if (!next.length) {
      setError('Add at least one supplier email address.');
      return;
    }
    setRecipients(next);
    setDraft('');
    setSending(true);
    setError('');
    try {
      const { data } = await procurementAPI.sendToSupplier(poId, { emails: next });
      onSent(data);
    } catch (err) {
      const detail = err?.response?.data?.detail;
      setError(typeof detail === 'string' ? detail : 'The purchase order could not be sent.');
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onClose={sending ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle sx={{ fontWeight: 700 }}>Confirm recipients</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2, lineHeight: 1.6 }}>
          {`${poNumber || 'This purchase order'} will be sent as a PDF to ${supplierName || 'the supplier'} at every address below. Nothing is sent until you confirm.`}
        </Typography>
        <Typography variant="caption" sx={{ fontWeight: 700, letterSpacing: 0.4, color: 'text.secondary' }}>
          SUPPLIER
        </Typography>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mt: 1, mb: 1.5 }}>
          {recipients.length ? recipients.map((address) => (
            <Chip
              key={address}
              label={address}
              onDelete={sending ? undefined : () => setRecipients((current) => current.filter((item) => item !== address))}
            />
          )) : (
            <Typography variant="body2" color="text.secondary">No supplier address yet.</Typography>
          )}
        </Box>
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
          <TextField
            autoFocus
            fullWidth
            size="small"
            type="email"
            label="Add another email"
            placeholder="orders@supplier.com"
            value={draft}
            onChange={(event) => { setDraft(event.target.value); setError(''); }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              event.preventDefault();
              const next = addDraft();
              if (!next) return;
              setRecipients(next);
              setDraft('');
            }}
          />
          <Button
            variant="outlined"
            disabled={sending}
            onClick={() => {
              const next = addDraft();
              if (!next) return;
              setRecipients(next);
              setDraft('');
            }}
            sx={{ textTransform: 'none', mt: 0.25, flexShrink: 0 }}
          >
            Add
          </Button>
        </Box>
        <Typography variant="caption" sx={{ display: 'block', fontWeight: 700, letterSpacing: 0.4, color: 'text.secondary', mt: 2 }}>
          COPY
        </Typography>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, mt: 1 }}>
          {INTERNAL_COPIES.map((address) => (
            <Typography key={address} variant="body2">{address}</Typography>
          ))}
        </Box>
        {error ? <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert> : null}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={sending} sx={{ textTransform: 'none' }}>Not now</Button>
        <Button variant="contained" onClick={send} disabled={sending} sx={{ textTransform: 'none', fontWeight: 700 }}>
          {sending ? 'Sending…' : 'Confirm and send'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
