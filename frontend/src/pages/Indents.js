import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Box, Button, Typography, IconButton, Chip, Tooltip, ToggleButton, ToggleButtonGroup } from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';
import { DataGrid } from '@mui/x-data-grid';
import { Add, Edit, Delete, Visibility, ViewList, AccountTree } from '@mui/icons-material';
import PageHeader from '../components/PageHeader';
import DataGridShell from '../components/DataGridShell';
import IndentViewModal from '../components/indents/IndentViewModal';
import { dataGridSx, slate } from '../theme/appTheme';
import { formatDateDisplay } from '../utils/formatDate';
import { ordersAPI } from '../services/api';

const STATUS_COLOR = { DRAFT: 'default', CONFIRMED: 'success' };

const asList = (d) => (Array.isArray(d) ? d : d?.results ?? []);

/** Full-value cell text — wraps instead of ellipsis. */
const cellTextSx = {
  fontSize: '0.82rem',
  lineHeight: 1.3,
  whiteSpace: 'normal',
  wordBreak: 'break-word',
  overflowWrap: 'anywhere',
  overflow: 'visible',
  textOverflow: 'clip',
};

const NO_PI_REF = 'No PI Ref';

export default function Indents() {
  const theme = useTheme();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [rows, setRows]     = useState([]);
  const [loading, setLoading] = useState(true);
  const [viewId, setViewId] = useState(null);
  const [groupByPi, setGroupByPi] = useState(false);

  const piFilter = searchParams.get('piId');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const params = piFilter ? { pi: piFilter } : {};
      const res = await ordersAPI.getIndents(params);
      setRows(asList(res.data));
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }, [piFilter]);

  useEffect(() => { load(); }, [load]);

  const groupedByPi = useMemo(() => {
    const map = new Map();
    rows.forEach((row) => {
      const key = String(row.pi_number || '').trim() || NO_PI_REF;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(row);
    });
    return [...map.entries()].sort(([a], [b]) => {
      if (a === NO_PI_REF) return 1;
      if (b === NO_PI_REF) return -1;
      return a.localeCompare(b, undefined, { numeric: true });
    });
  }, [rows]);

  const handleDelete = async (id) => {
    if (!window.confirm('Delete this indent?')) return;
    try {
      await ordersAPI.deleteIndent(id);
      load();
    } catch (e) {
      alert('Delete failed: ' + e.message);
    }
  };

  const cell = (align = 'left', children) => (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: align === 'right' ? 'flex-end' : align === 'center' ? 'center' : 'flex-start',
        width: '100%',
        height: '100%',
        minWidth: 0,
        px: 0.25,
        overflow: 'visible',
      }}
    >
      {children}
    </Box>
  );

  const indentsGridSx = {
    ...dataGridSx,
    width: '100%',
    maxWidth: '100%',
    bgcolor: '#fff',
    border: 'none',
    '& .MuiDataGrid-main': { overflow: 'hidden' },
    '& .MuiDataGrid-virtualScroller': {
      overflowX: 'hidden !important',
      overflowY: 'auto !important',
    },
    '& .MuiDataGrid-columnHeaders': {
      ...(dataGridSx['& .MuiDataGrid-columnHeaders'] || {}),
      bgcolor: slate[50],
      borderBottom: `2px solid ${slate[200]}`,
    },
    '& .MuiDataGrid-columnHeaderTitle': {
      whiteSpace: 'normal',
      lineHeight: 1.2,
      overflow: 'visible',
      textOverflow: 'clip',
    },
    '& .MuiDataGrid-cell': {
      ...(dataGridSx['& .MuiDataGrid-cell'] || {}),
      display: 'flex',
      alignItems: 'flex-start',
      borderBottom: `1px solid ${slate[100]}`,
      outline: 'none',
      py: '8px !important',
      px: '6px !important',
      whiteSpace: 'normal !important',
      overflow: 'visible !important',
      textOverflow: 'clip !important',
      lineHeight: 1.35,
    },
    '& .MuiDataGrid-cellContent': {
      whiteSpace: 'normal',
      overflow: 'visible',
      textOverflow: 'clip',
      lineHeight: 1.35,
      width: '100%',
    },
    '& .MuiDataGrid-columnHeader, & .MuiDataGrid-cell': {
      minWidth: '0 !important',
    },
  };

  const columns = [
    {
      field: 'indent_number',
      headerName: 'Indent No',
      width: 148,
      renderCell: (p) => cell('left',
        <Typography sx={{
          ...cellTextSx,
          fontWeight: 700,
          fontFamily: 'monospace',
          color: 'primary.main',
          whiteSpace: 'nowrap',
          wordBreak: 'normal',
          overflowWrap: 'normal',
        }}>
          {p.value}
        </Typography>
      ),
    },
    {
      field: 'pi_number',
      headerName: 'PI Ref',
      width: 140,
      renderCell: (p) => cell('left',
        <Typography sx={{
          ...cellTextSx,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          wordBreak: 'normal',
          overflowWrap: 'normal',
        }}>
          {p.value}
        </Typography>
      ),
    },
    {
      field: 'pi_ref',
      headerName: 'Buyer PO',
      width: 88,
      renderCell: (p) => cell('left',
        <Typography sx={{ ...cellTextSx, color: 'text.secondary' }}>{p.value || '—'}</Typography>
      ),
    },
    {
      field: 'item_name',
      headerName: 'Item',
      flex: 1,
      minWidth: 160,
      renderCell: (p) => {
        const names = Array.isArray(p.row.item_names) && p.row.item_names.length
          ? p.row.item_names
          : String(p.value || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
        return cell('left',
          <Box sx={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: 0.35,
            py: 0.25,
            width: '100%',
            minWidth: 0,
          }}>
            {names.length ? names.map((name, i) => (
              <Typography
                key={`${name}-${i}`}
                sx={{ ...cellTextSx, fontWeight: 600 }}
              >
                {name}
              </Typography>
            )) : (
              <Typography sx={{ ...cellTextSx, color: 'text.disabled' }}>—</Typography>
            )}
          </Box>
        );
      },
    },
    {
      field: 'total_qty',
      headerName: 'Qty',
      width: 64,
      type: 'number',
      align: 'left',
      headerAlign: 'left',
      renderCell: (p) => cell('left',
        <Typography sx={{ ...cellTextSx, fontWeight: 700 }}>{p.value?.toLocaleString()}</Typography>
      ),
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 92,
      align: 'left',
      headerAlign: 'left',
      renderCell: (p) => cell('left',
        <Chip
          label={p.value}
          size="small"
          color={STATUS_COLOR[p.value] || 'default'}
          sx={{
            fontWeight: 700,
            fontSize: '0.65rem',
            textTransform: 'uppercase',
            letterSpacing: '0.04em',
            height: 22,
            maxWidth: '100%',
            '& .MuiChip-label': {
              px: 0.75,
              whiteSpace: 'normal',
              overflow: 'visible',
              textOverflow: 'clip',
            },
          }}
        />
      ),
    },
    {
      field: 'indent_date',
      headerName: 'Date',
      width: 120,
      renderCell: (p) => cell('left',
        <Typography sx={{ ...cellTextSx, color: 'text.secondary' }}>{formatDateDisplay(p.value)}</Typography>
      ),
    },
    {
      field: 'actions',
      headerName: '',
      width: 100,
      sortable: false,
      align: 'center',
      headerAlign: 'center',
      renderCell: (p) => cell('center',
        <Box sx={{ display: 'flex', gap: 0.15 }}>
          <Tooltip title="View Indent">
            <IconButton size="small" onClick={() => setViewId(p.row.id)}>
              <Visibility fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title="Edit">
            <IconButton size="small" color="primary" onClick={() => navigate(`/indents/${p.row.id}`)}>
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

  const groupedColumns = columns.filter((column) => column.field !== 'pi_number');

  const renderGrid = (gridRows, gridColumns, { autoHeight = false, hideFooter = false } = {}) => (
    <DataGrid
      rows={gridRows}
      columns={gridColumns}
      loading={loading}
      getRowHeight={() => 'auto'}
      columnHeaderHeight={48}
      sx={indentsGridSx}
      disableRowSelectionOnClick
      disableColumnMenu
      autoHeight={autoHeight}
      hideFooter={hideFooter}
      pageSizeOptions={[25, 50]}
      initialState={{ pagination: { paginationModel: { pageSize: 25 } } }}
    />
  );

  return (
    <Box sx={{ width: '100%', maxWidth: '100%', minWidth: 0, overflowX: 'hidden' }}>
      <PageHeader
        title="Indents"
        subtitle="Material & trim indents raised against Proforma Invoices"
        actions={
          <Button startIcon={<Add />} variant="contained" onClick={() => navigate('/indents/new')}
            sx={{ fontWeight: 700, textTransform: 'none', borderRadius: 1.5, whiteSpace: 'nowrap' }}>
            Create Indent
          </Button>
        }
      />

      <DataGridShell sx={{ width: '100%', maxWidth: '100%', minWidth: 0, overflow: 'hidden' }}>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1.5,
            flexWrap: 'wrap',
            px: 2,
            py: 1.25,
            borderBottom: `1px solid ${slate[200]}`,
            bgcolor: slate[50],
          }}
        >
          <ToggleButtonGroup
            size="small"
            exclusive
            value={groupByPi ? 'pi' : 'list'}
            onChange={(_, value) => { if (value) setGroupByPi(value === 'pi'); }}
            aria-label="Indent table grouping"
          >
            <ToggleButton value="list" sx={{ textTransform: 'none', fontWeight: 700, px: 1.5 }}>
              <ViewList fontSize="small" sx={{ mr: 0.75 }} />
              List
            </ToggleButton>
            <ToggleButton value="pi" sx={{ textTransform: 'none', fontWeight: 700, px: 1.5 }}>
              <AccountTree fontSize="small" sx={{ mr: 0.75 }} />
              Group by PI Ref
            </ToggleButton>
          </ToggleButtonGroup>
          <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 600 }}>
            {rows.length} {rows.length === 1 ? 'indent' : 'indents'}
            {groupByPi ? ` · ${groupedByPi.length} ${groupedByPi.length === 1 ? 'PI ref' : 'PI refs'}` : ''}
          </Typography>
        </Box>

        {!groupByPi ? (
          <Box sx={{ height: { xs: 'calc(100vh - 280px)', md: 'calc(100vh - 260px)' }, minHeight: 420 }}>
            {renderGrid(rows, columns)}
          </Box>
        ) : (
          <Box sx={{ width: '100%', minWidth: 0, px: { xs: 1, sm: 1.5 }, py: 1.5, bgcolor: '#fff' }}>
            {loading && rows.length === 0 ? (
              renderGrid([], groupedColumns)
            ) : groupedByPi.length === 0 ? (
              <Typography color="text.secondary" textAlign="center" py={4}>
                No indents yet.
              </Typography>
            ) : (
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, width: '100%', minWidth: 0 }}>
                {groupedByPi.map(([piRef, items]) => {
                  const buyerPos = [...new Set(items.map((row) => row.pi_ref).filter(Boolean))];
                  const qty = items.reduce((sum, row) => sum + Number(row.total_qty || 0), 0);
                  return (
                    <Box
                      key={piRef}
                      sx={{
                        width: '100%',
                        minWidth: 0,
                        borderRadius: 2,
                        border: `1px solid ${alpha(slate[200], 0.95)}`,
                        overflow: 'hidden',
                        bgcolor: '#fff',
                        '& .MuiDataGrid-root': { width: '100%' },
                      }}
                    >
                      <Box
                        sx={{
                          px: 2,
                          py: 1,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 1.25,
                          flexWrap: 'wrap',
                          bgcolor: alpha(theme.palette.primary.main, 0.06),
                          borderBottom: `1px solid ${alpha(slate[200], 0.9)}`,
                        }}
                      >
                        <Typography
                          sx={{
                            fontFamily: 'monospace',
                            fontWeight: 700,
                            fontSize: '0.85rem',
                            color: theme.palette.primary.dark,
                          }}
                        >
                          {piRef}
                        </Typography>
                        <Chip
                          size="small"
                          label={`${items.length} ${items.length === 1 ? 'indent' : 'indents'}`}
                          sx={{ height: 22, fontWeight: 700, fontSize: '0.7rem' }}
                        />
                        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
                          {qty.toLocaleString()} pcs
                          {buyerPos.length === 1 ? ` · PO ${buyerPos[0]}` : ''}
                          {buyerPos.length > 1 ? ` · ${buyerPos.length} buyer POs` : ''}
                        </Typography>
                      </Box>
                      {renderGrid(items, groupedColumns, {
                        autoHeight: true,
                        hideFooter: items.length <= 25,
                      })}
                    </Box>
                  );
                })}
              </Box>
            )}
          </Box>
        )}
      </DataGridShell>

      <IndentViewModal
        open={Boolean(viewId)}
        indentId={viewId}
        onClose={() => setViewId(null)}
      />
    </Box>
  );
}
