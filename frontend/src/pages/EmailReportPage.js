import React, { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import {
  Alert, Box, Chip, Paper, Table, TableBody, TableCell, TableHead, TableRow, Typography,
} from '@mui/material';
import PageHeader from '../components/PageHeader';
import { useAuth } from '../context/AuthContext';
import { ordersAPI } from '../services/api';

function countLabel(count, word) {
  return `${count} ${word}`;
}

export default function EmailReportPage() {
  const { user } = useAuth();
  const [days, setDays] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if ((user?.username || '').toLowerCase() !== 'admin') return undefined;
    let active = true;
    ordersAPI.getDispatchEmailReport()
      .then(({ data }) => {
        if (active) setDays(data?.days || []);
      })
      .catch((err) => {
        if (active) setError(err?.response?.data?.detail || 'The email report could not be loaded.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.username]);

  if ((user?.username || '').toLowerCase() !== 'admin') {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <Box>
      <PageHeader
        kicker="Administrator"
        title="Email Report"
        subtitle="Each morning dispatch brief, with how many were sent, the addresses, and the error when a send failed."
      />
      {error ? <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert> : null}
      {loading ? (
        <Typography variant="body2" color="text.secondary">Loading the report…</Typography>
      ) : null}
      {!loading && !error && days.length === 0 ? (
        <Paper elevation={0} sx={{ p: { xs: 2, sm: 3 }, border: 1, borderColor: 'divider', borderRadius: 2 }}>
          <Typography variant="body2" color="text.secondary">
            No dispatch emails have been sent yet. The brief goes out every morning at 11:00 IST.
          </Typography>
        </Paper>
      ) : null}
      {days.map((day) => (
        <Paper
          key={day.date}
          elevation={0}
          sx={{ p: { xs: 2, sm: 3 }, mb: 2, border: 1, borderColor: 'divider', borderRadius: 2 }}
        >
          <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: 1.5, mb: 2 }}>
            <Typography variant="h6" sx={{ fontWeight: 700 }}>{day.label}</Typography>
            <Typography variant="body2" color="text.secondary">
              {countLabel(day.sent_count, 'sent')}
              {day.failed_count ? ` · ${countLabel(day.failed_count, 'failed')}` : ''}
            </Typography>
          </Box>
          <Box sx={{ overflowX: 'auto' }}>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Time</TableCell>
                  <TableCell>Sent</TableCell>
                  <TableCell>To</TableCell>
                  <TableCell>Error</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(day.sends || []).map((send) => (
                  <TableRow key={send.id} hover>
                    <TableCell sx={{ whiteSpace: 'nowrap', verticalAlign: 'top' }}>
                      <Typography variant="body2">{send.time} IST</Typography>
                      <Typography variant="caption" color="text.secondary">{send.kind_label}</Typography>
                    </TableCell>
                    <TableCell sx={{ verticalAlign: 'top' }}>
                      <Chip
                        size="small"
                        label={send.status === 'sent' ? String(send.sent_count) : 'Failed'}
                        color={send.status === 'sent' ? 'success' : 'error'}
                        variant="outlined"
                      />
                    </TableCell>
                    <TableCell sx={{ verticalAlign: 'top' }}>
                      {(send.recipients || []).length
                        ? send.recipients.join(', ')
                        : '—'}
                    </TableCell>
                    <TableCell sx={{ verticalAlign: 'top', color: send.error ? 'error.main' : 'text.secondary' }}>
                      {send.error || '—'}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Box>
        </Paper>
      ))}
    </Box>
  );
}
