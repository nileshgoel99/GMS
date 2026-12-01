import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Button, IconButton, TextField, Tooltip } from '@mui/material';
import { Add, Delete, RequestQuote } from '@mui/icons-material';
import { DataGrid } from '@mui/x-data-grid';
import PageHeader from '../components/PageHeader';
import DataGridShell from '../components/DataGridShell';
import { dataGridSx } from '../theme/appTheme';
import { ordersAPI } from '../services/api';

const asList = (data) => (Array.isArray(data) ? data : data?.results ?? []);

const money = (value) => Number(value || 0).toLocaleString(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const errText = (error) => {
  const data = error.response?.data;
  if (!data) return error.message || 'Request failed';
  if (typeof data === 'string') return data;
  if (data.detail) return String(data.detail);
  return 'Request failed';
};

export default function PricingStudioPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await ordersAPI.getPricingSheets({ search: search.trim(), page_size: 200 });
      setRows(asList(res.data));
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);

  const remove = async (id) => {
    if (!window.confirm('Delete this pricing sheet?')) return;
    try {
      await ordersAPI.deletePricingSheet(id);
      load();
    } catch (error) {
      alert(errText(error));
    }
  };

  const columns = [
    { field: 'company_name', headerName: 'Company', flex: 1, minWidth: 160 },
    {
      field: 'status',
      headerName: 'Status',
      width: 100,
      valueFormatter: (value) => (value === 'draft' ? 'Draft' : 'Saved'),
    },
    {
      field: 'priced_on',
      headerName: 'Date',
      width: 120,
      valueFormatter: (value) => (value ? new Date(`${value}T00:00:00`).toLocaleDateString() : ''),
    },
    {
      field: 'style_names',
      headerName: 'Styles',
      flex: 1.4,
      minWidth: 200,
      valueGetter: (value) => (Array.isArray(value) ? value.join(', ') : ''),
    },
    {
      field: 'total_cost',
      headerName: 'Total cost',
      width: 130,
      valueFormatter: (value) => money(value),
    },
    {
      field: 'updated_at',
      headerName: 'Updated',
      width: 120,
      valueFormatter: (value) => (value ? new Date(value).toLocaleDateString() : ''),
    },
    {
      field: 'actions',
      headerName: '',
      width: 64,
      sortable: false,
      renderCell: ({ row }) => (
        <Tooltip title="Delete">
          <IconButton
            size="small"
            onClick={(event) => {
              event.stopPropagation();
              remove(row.id);
            }}
          >
            <Delete fontSize="small" />
          </IconButton>
        </Tooltip>
      ),
    },
  ];

  return (
    <Box>
      <PageHeader
        kicker="Commercial"
        title="Pricing Studio"
        subtitle="Cost fabric and trims for each style. Style names stay available for the next sheet."
        actions={(
          <Button
            variant="contained"
            startIcon={<Add />}
            onClick={() => navigate('/pricing/new')}
          >
            New pricing
          </Button>
        )}
      />
      <Box sx={{ display: 'flex', gap: 1.5, mb: 2, alignItems: 'center' }}>
        <RequestQuote color="primary" />
        <TextField
          size="small"
          placeholder="Search company or style"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          sx={{ minWidth: 260 }}
        />
      </Box>
      <DataGridShell sx={{ height: 560 }}>
        <DataGrid
          rows={rows}
          columns={columns}
          loading={loading}
          disableRowSelectionOnClick
          onRowClick={({ row }) => navigate(`/pricing/${row.id}`)}
          sx={dataGridSx}
          pageSizeOptions={[25, 50, 100]}
          initialState={{ pagination: { paginationModel: { pageSize: 25 } } }}
        />
      </DataGridShell>
    </Box>
  );
}
