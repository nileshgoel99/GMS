import React, { useEffect, useState } from 'react';
import {
  Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, TextField, Typography,
} from '@mui/material';
import { procurementAPI } from '../../services/api';

const PURCHASE_ORDER_COPIES = 'shivangi.jain@jbinternational.co.in and purchase@jbinternational.co.in';

export default function SendSupplierPoDialog({
  open,
  poId,
  poNumber,
  supplierName,
  initialEmail,
  onClose,
  onSent,
}) {
  const [email, setEmail] = useState(initialEmail || '');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const hasEmail = Boolean(String(initialEmail || '').trim());

  useEffect(() => {
    if (!open) return;
    setEmail(initialEmail || '');
    setError('');
    setSending(false);
  }, [open, initialEmail]);

  const send = async () => {
    const address = email.trim();
    if (!hasEmail && !address) {
      setError('Enter the supplier email address.');
      return;
    }
    setSending(true);
    setError('');
    try {
      const { data } = await procurementAPI.sendToSupplier(poId, hasEmail ? {} : { email: address });
      onSent(data);
    } catch (err) {
      const detail = err?.response?.data?.detail;
      setError(typeof detail === 'string' ? detail : 'The purchase order could not be sent.');
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onClose={sending ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ fontWeight: 700 }}>
        {hasEmail ? 'Send purchase order' : 'Add supplier email'}
      </DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2, lineHeight: 1.6 }}>
          {hasEmail
            ? `${poNumber} will be sent as a PDF to ${supplierName || 'the supplier'} at ${initialEmail}. A copy also goes to ${PURCHASE_ORDER_COPIES}.`
            : `${supplierName || 'This supplier'} has no email address. Add one to send ${poNumber}. It will be saved on the supplier for the next order. A copy also goes to ${PURCHASE_ORDER_COPIES}.`}
        </Typography>
        {!hasEmail && (
          <TextField
            autoFocus
            fullWidth
            size="small"
            type="email"
            label="Supplier email"
            placeholder="orders@supplier.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        )}
        {error ? <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert> : null}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={sending} sx={{ textTransform: 'none' }}>Not now</Button>
        <Button variant="contained" onClick={send} disabled={sending} sx={{ textTransform: 'none', fontWeight: 700 }}>
          {sending ? 'Sending…' : 'Send PDF'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
