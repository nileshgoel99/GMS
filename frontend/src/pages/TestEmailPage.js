import React, { useState } from 'react';
import { Navigate } from 'react-router-dom';
import {
  Alert, Box, Button, Paper, TextField, Typography,
} from '@mui/material';
import { Send } from '@mui/icons-material';
import PageHeader from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';
import { ordersAPI } from '../services/api';

export default function TestEmailPage() {
  const { user } = useAuth();
  const [email, setEmail] = useState(user?.email || '');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  if ((user?.username || '').toLowerCase() !== 'admin') {
    return <Navigate to="/dashboard" replace />;
  }

  const send = async () => {
    const address = email.trim();
    if (!address) {
      setError('Enter the email address that should receive the brief.');
      setResult(null);
      return;
    }
    setSending(true);
    setError('');
    setResult(null);
    try {
      const { data } = await ordersAPI.sendDispatchDigestTest(address);
      setResult(data);
    } catch (err) {
      const detail = err?.response?.data?.detail;
      setError(detail || 'The test email could not be sent.');
    } finally {
      setSending(false);
    }
  };

  return (
    <Box>
      <PageHeader
        kicker="Administrator"
        title="Test email"
        subtitle="Send the morning dispatch brief now, to an address you choose, and confirm Amazon SES is delivering it."
      />
      <Paper elevation={0} sx={{ p: { xs: 2, sm: 3 }, border: 1, borderColor: 'divider', borderRadius: 2, maxWidth: 560 }}>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2, lineHeight: 1.6 }}>
          This is the same message the administrators receive at 11:00 IST: buyer orders due for dispatch in the next 30 days, including any still open past the ex-factory date.
        </Typography>
        <TextField
          fullWidth
          size="small"
          type="email"
          label="Send to"
          placeholder="name@company.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          sx={{ mb: 2 }}
        />
        <Button
          variant="contained"
          startIcon={<Send />}
          onClick={send}
          disabled={sending}
          sx={{ textTransform: 'none', fontWeight: 700 }}
        >
          {sending ? 'Sending…' : 'Send test email'}
        </Button>
        {error ? <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert> : null}
        {result ? (
          <Alert severity="success" sx={{ mt: 2 }}>
            Sent “{result.subject}” to {result.recipients?.join(', ')}.
            {' '}{result.order_count} buyer order{result.order_count === 1 ? '' : 's'} included.
            {result.from_email ? ` From ${result.from_email}.` : ''}
          </Alert>
        ) : null}
      </Paper>
    </Box>
  );
}
