import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box, Button, Typography, IconButton, Chip, Tooltip,
  Dialog, DialogTitle, DialogContent, DialogActions,
  Table, TableHead, TableBody, TableRow, TableCell,
} from '@mui/material';
import { Add, Edit, Delete, ReceiptLong, Visibility, EventAvailable } from '@mui/icons-material';
import { alpha } from '@mui/material/styles';
import { DataGrid } from '@mui/x-data-grid';
import PageHeader from '../components/PageHeader';
import DataGridShell from '../components/DataGridShell';
import StatCard from '../components/StatCard';
import PurchaseBillViewModal from '../components/procurement/PurchaseBillViewModal';
import { dataGridSx, slate } from '../theme/appTheme';
import { formatDateDisplay } from '../utils/formatDate';
import { purchaseBillAPI } from '../services/api';

const STATUS_COLORS = {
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

const asList = (d) => (Array.isArray(d) ? d : d?.results ?? []);

const money = (n) => Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2 });

function dueDay(row) {
  const iso = String(row.payment_due_date || row.due_date || '').slice(0, 10);
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

function isOpenBill(row) {
  if (row.status === 'PAID' || row.status === 'CANCELLED' || row.status === 'DRAFT') return false;
  return Number(row.balance_due ?? row.total_amount ?? 0) > 0;
}

export default function PurchaseBills() {
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [viewId, setViewId] = useState(null);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [payingId, setPayingId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await purchaseBillAPI.getAll();
      setRows(asList(res.data));
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this purchase bill entry?')) return;
    try {
      await purchaseBillAPI.delete(id);
      load();
    } catch (e) {
      alert('Delete failed: ' + e.message);
    }
  };

  const markPaid = async (row) => {
    if (!window.confirm(`Mark supplier bill ${row.bill_number || ''} as paid?`)) return;
    setPayingId(row.id);
    try {
      await purchaseBillAPI.markPaid(row.id);
      await load();
    } catch (e) {
      alert(e.response?.data?.detail || e.message || 'Could not mark this bill as paid.');
    } finally {
      setPayingId(null);
    }
  };

  const schedule = useMemo(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth() + 1;
    const last = new Date(year, month, 0).getDate();
    const weeks = [];
    for (let start = 1; start <= last; start += 7) {
      weeks.push({ start, end: Math.min(start + 6, last), bills: [] });
    }
    const due = rows.filter((row) => {
      if (!isOpenBill(row)) return false;
      const day = dueDay(row);
      return day && day.year === year && day.month === month;
    });
    due.forEach((row) => {
      const day = dueDay(row).day;
      const week = weeks.find((item) => day >= item.start && day <= item.end);
      if (week) week.bills.push(row);
    });
    weeks.forEach((week) => week.bills.sort((a, b) => dueDay(a).day - dueDay(b).day));
    const total = due.reduce((sum, row) => sum + Number(row.balance_due ?? row.total_amount ?? 0), 0);
    return {
      label: now.toLocaleString('en-IN', { month: 'long', year: 'numeric' }),
      count: due.length,
      total,
      weeks,
    };
  }, [rows]);

  const cell = (align = 'left', children) => (
    <Box sx={{
      display: 'flex', alignItems: 'center', width: '100%', height: '100%', px: 0.5,
      justifyContent: align === 'right' ? 'flex-end' : align === 'center' ? 'center' : 'flex-start',
    }}>
      {children}
    </Box>
  );

  const columns = [
    {
      field: 'bill_number', headerName: 'Supplier Bill No.', flex: 1, minWidth: 140,
      renderCell: (p) => cell('left', <Typography sx={{ fontSize: '0.82rem', fontWeight: 700 }}>{p.value}</Typography>),
    },
    {
      field: 'supplier_name', headerName: 'Supplier', flex: 1.2, minWidth: 150,
      renderCell: (p) => cell('left',
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <ReceiptLong sx={{ fontSize: 16, color: 'primary.main', opacity: 0.7 }} />
          <Typography sx={{ fontSize: '0.82rem', fontWeight: 600 }}>{p.value}</Typography>
        </Box>
      ),
    },
    {
      field: 'po_number', headerName: 'Supplier PO', flex: 1, minWidth: 120,
      renderCell: (p) => cell('left', <Typography sx={{ fontSize: '0.82rem', color: 'text.secondary' }}>{p.value || '—'}</Typography>),
    },
    {
      field: 'payment_due_date', headerName: 'Payment Due', width: 120,
      renderCell: (p) => cell('left',
        <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: p.value ? 'warning.dark' : 'text.disabled' }}>
          {formatDateDisplay(p.value || p.row.due_date)}
        </Typography>
      ),
    },
    {
      field: 'total_amount', headerName: 'Bill (₹)', flex: 0.8, minWidth: 120, align: 'right', headerAlign: 'right',
      renderCell: (p) => cell('right',
        <Typography className="font-numeric" sx={{ fontWeight: 700, fontSize: '0.85rem' }}>
          {p.value != null ? Number(p.value).toLocaleString(undefined, { minimumFractionDigits: 2 }) : '—'}
        </Typography>
      ),
    },
    {
      field: 'balance_due', headerName: 'Balance (₹)', flex: 0.8, minWidth: 120, align: 'right', headerAlign: 'right',
      renderCell: (p) => cell('right',
        <Typography className="font-numeric" sx={{ fontWeight: 700, fontSize: '0.85rem', color: Number(p.value) > 0 ? 'error.dark' : 'success.dark' }}>
          {p.value != null ? Number(p.value).toLocaleString(undefined, { minimumFractionDigits: 2 }) : '—'}
        </Typography>
      ),
    },
    {
      field: 'status', headerName: 'Status', width: 110, align: 'center', headerAlign: 'center',
      renderCell: (p) => cell('center',
        <Chip label={STATUS_LABEL[p.value] || p.value} size="small" color={STATUS_COLORS[p.value] || 'default'}
          sx={{ fontWeight: 700, fontSize: '0.68rem', textTransform: 'uppercase' }} />
      ),
    },
    {
      field: 'actions', headerName: '', width: 280, sortable: false, align: 'center', headerAlign: 'center',
      renderCell: (p) => cell('center',
        <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center' }}>
          {isOpenBill(p.row) && (
            <Button
              size="small"
              variant="contained"
              color="success"
              disabled={payingId === p.row.id}
              onClick={() => markPaid(p.row)}
              sx={{ textTransform: 'none', fontWeight: 700, whiteSpace: 'nowrap', px: 1.25, py: 0.4, boxShadow: 'none' }}
            >
              Mark as paid
            </Button>
          )}
          <Tooltip title="View">
            <IconButton size="small" onClick={() => setViewId(p.row.id)}>
              <Visibility fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="Edit">
            <IconButton size="small" color="primary" onClick={() => navigate(`/purchase-bills/${p.row.id}`)}>
              <Edit fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="Delete">
            <IconButton size="small" color="error" onClick={() => handleDelete(p.row.id)}>
              <Delete fontSize="small" />
            </IconButton>
          </Tooltip>
        </Box>
      ),
    },
  ];

  return (
    <Box sx={{ p: { xs: 2, sm: 3 } }}>
      <PageHeader
        title="Purchase Bill Entry"
        subtitle="Record supplier bills for material received — drives payables on the dashboard"
        actions={
          <Button startIcon={<Add />} variant="contained" onClick={() => navigate('/purchase-bills/new')}
            sx={{ height: 36, fontWeight: 600, textTransform: 'none', borderRadius: '6px', boxShadow: 'none' }}>
            Purchase Bill
          </Button>
        }
      />

      <Box sx={{ maxWidth: 360, mb: 2 }}>
        <StatCard
          title="Due this Month"
          value={schedule.count}
          subtitle={`₹ ${money(schedule.total)} · ${schedule.label}`}
          icon={<EventAvailable />}
          accent="warning"
          onClick={() => setScheduleOpen(true)}
        />
      </Box>

      <DataGridShell sx={{ borderRadius: '6px', boxShadow: 'none', border: `1px solid ${slate[200]}`, '&:hover': { boxShadow: 'none' } }}>
        <DataGrid
          rows={rows}
          columns={columns}
          loading={loading}
          rowHeight={52}
          columnHeaderHeight={40}
          sx={dataGridSx}
          disableRowSelectionOnClick
          pageSizeOptions={[25, 50]}
          initialState={{ pagination: { paginationModel: { pageSize: 25 } } }}
        />
      </DataGridShell>

      <Dialog open={scheduleOpen} onClose={() => setScheduleOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ fontWeight: 800 }}>
          Due this month
          <Typography sx={{ fontSize: '0.82rem', color: 'text.secondary', fontWeight: 500 }}>
            {schedule.label} · {schedule.count} bill{schedule.count === 1 ? '' : 's'} · ₹ {money(schedule.total)}
          </Typography>
        </DialogTitle>
        <DialogContent dividers>
          {schedule.weeks.map((week) => (
            <Box key={`${week.start}-${week.end}`} sx={{ mb: 2.5 }}>
              <Typography sx={{ fontWeight: 800, fontSize: '0.82rem', mb: 0.75, color: slate[700] }}>
                Week {week.start}–{week.end}
              </Typography>
              {week.bills.length === 0 ? (
                <Typography sx={{ fontSize: '0.8rem', color: 'text.secondary', py: 0.5 }}>
                  Nothing due this week.
                </Typography>
              ) : (
                <Table size="small" sx={{ border: `1px solid ${slate[200]}`, borderRadius: 1 }}>
                  <TableHead>
                    <TableRow>
                      {['Due', 'Supplier Bill', 'Supplier', 'Balance', ''].map((heading) => (
                        <TableCell key={heading || 'pay'} sx={{ fontWeight: 700, fontSize: '0.72rem' }}>{heading}</TableCell>
                      ))}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {week.bills.map((row) => (
                      <TableRow key={row.id} hover sx={{ bgcolor: alpha('#b45309', 0.04) }}>
                        <TableCell sx={{ fontSize: '0.8rem', fontWeight: 700 }}>
                          {formatDateDisplay(row.payment_due_date || row.due_date)}
                        </TableCell>
                        <TableCell sx={{ fontSize: '0.8rem', fontWeight: 700 }}>{row.bill_number}</TableCell>
                        <TableCell sx={{ fontSize: '0.8rem' }}>{row.supplier_name || '—'}</TableCell>
                        <TableCell sx={{ fontSize: '0.8rem', fontWeight: 700 }}>₹ {money(row.balance_due ?? row.total_amount)}</TableCell>
                        <TableCell align="right">
                          <Button
                            size="small"
                            variant="contained"
                            color="success"
                            disabled={payingId === row.id}
                            onClick={() => markPaid(row)}
                            sx={{ textTransform: 'none', fontWeight: 700, whiteSpace: 'nowrap', boxShadow: 'none' }}
                          >
                            Mark as paid
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Box>
          ))}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setScheduleOpen(false)} sx={{ textTransform: 'none', fontWeight: 700 }}>Close</Button>
        </DialogActions>
      </Dialog>

      <PurchaseBillViewModal
        open={Boolean(viewId)}
        billId={viewId}
        onClose={() => setViewId(null)}
        onEdit={(id) => { setViewId(null); navigate(`/purchase-bills/${id}`); }}
      />
    </Box>
  );
}
