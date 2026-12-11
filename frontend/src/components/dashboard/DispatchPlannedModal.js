import React, { useEffect, useRef, useState } from 'react';
import {
  Dialog, DialogContent,
  Box, Button, Typography, Chip, IconButton, Alert, CircularProgress,
} from '@mui/material';
import { Close, ExpandMore, LocalShipping, UploadFile } from '@mui/icons-material';
import { alpha, useTheme } from '@mui/material/styles';
import { formatDateDMY } from '../../utils/formatDate';
import { slate } from '../../theme/appTheme';
import { ordersAPI } from '../../services/api';
import AppDateField from '../AppDateField';

const daysLabel = (days) => {
  const n = Number(days);
  if (Number.isNaN(n)) return '';
  if (n > 1) return `${n} days remaining`;
  if (n === 1) return '1 day remaining';
  if (n === 0) return 'Due today';
  const overdue = Math.abs(n);
  return overdue === 1 ? 'Overdue by 1 day' : `Overdue by ${overdue} days`;
};

const daysColor = (days) => {
  const n = Number(days);
  if (n < 0) return 'error';
  if (n <= 7) return 'warning';
  return 'success';
};

const draftKey = (piId, poId) => `${piId}:${poId}`;

export default function DispatchPlannedModal({
  open,
  onClose,
  items = [],
  onDispatched,
  onExFactoryChange,
  canEditExFactory = false,
}) {
  const theme = useTheme();
  const fileRef = useRef(null);
  const pendingRef = useRef(null);
  const draftsRef = useRef({});
  const accent = theme.palette.warning.dark;
  const [rows, setRows] = useState(items);
  const [drafts, setDrafts] = useState({});
  const [uploadingId, setUploadingId] = useState(null);
  const [savingKey, setSavingKey] = useState('');
  const [openId, setOpenId] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setRows(items);
  }, [open, items]);

  useEffect(() => {
    if (!open) return;
    setOpenId(null);
    setError('');
    draftsRef.current = {};
    setDrafts({});
  }, [open]);

  const handleClose = () => {
    setError('');
    onClose?.();
  };

  const setDraft = (key, value) => {
    draftsRef.current = { ...draftsRef.current, [key]: value };
    setDrafts(draftsRef.current);
  };

  const saveExFactory = async (row, po) => {
    const key = draftKey(row.id, po.id);
    const next = draftsRef.current[key] ?? po.ex_factory_date ?? '';
    if (!next) {
      setError('Enter an ex-factory date.');
      return;
    }
    if (next === (po.ex_factory_date || '')) return;
    setSavingKey(key);
    setError('');
    try {
      const { data } = await ordersAPI.updateDispatchExFactory(row.id, po.id, next);
      const remaining = { ...draftsRef.current };
      delete remaining[key];
      draftsRef.current = remaining;
      setDrafts(remaining);
      if (data?.still_planned && data.item) {
        setRows((prev) => prev.map((item) => (item.id === row.id ? data.item : item)));
        onExFactoryChange?.(row.id, data.item);
      } else {
        setRows((prev) => prev.filter((item) => item.id !== row.id));
        onExFactoryChange?.(row.id, null);
      }
    } catch (err) {
      const detail = err?.response?.data?.detail;
      setError(detail || 'Could not change the ex-factory date.');
    } finally {
      setSavingKey('');
    }
  };

  const chooseFile = (row, kind) => {
    pendingRef.current = { id: row.id, kind };
    fileRef.current?.click();
  };

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    const pending = pendingRef.current;
    pendingRef.current = null;
    if (!file || !pending) return;

    setUploadingId(pending.id);
    setError('');
    try {
      await ordersAPI.uploadDispatchProof(pending.id, file, pending.kind);
      setRows((prev) => prev.filter((row) => row.id !== pending.id));
      onDispatched?.(pending.id);
    } catch (err) {
      const detail = err?.response?.data?.detail;
      setError(detail || 'Could not upload the dispatch proof.');
    } finally {
      setUploadingId(null);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      maxWidth="md"
      fullWidth
      PaperProps={{ sx: { borderRadius: 2, maxHeight: '90vh', overflow: 'hidden' } }}
    >
      <input
        ref={fileRef}
        type="file"
        hidden
        accept=".pdf,.png,.jpg,.jpeg,.webp,.xls,.xlsx,.doc,.docx"
        onChange={handleFile}
      />
      <Box
        sx={{
          px: 2.5,
          py: 2,
          display: 'flex',
          alignItems: 'center',
          gap: 1.5,
          bgcolor: alpha(theme.palette.warning.main, 0.1),
          borderBottom: `1px solid ${alpha(theme.palette.warning.main, 0.24)}`,
        }}
      >
        <Box
          sx={{
            width: 44,
            height: 44,
            borderRadius: '12px',
            display: 'grid',
            placeItems: 'center',
            bgcolor: alpha(theme.palette.warning.main, 0.16),
            color: accent,
            border: `1px solid ${alpha(theme.palette.warning.main, 0.32)}`,
          }}
        >
          <LocalShipping sx={{ fontSize: 24 }} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 800, fontSize: '1.05rem', color: slate[900] }}>
            Dispatch planned in next 30 days
          </Typography>
          <Typography sx={{ fontSize: '0.8rem', color: 'text.secondary', mt: 0.25 }}>
            A PI stays here until a packing list or invoice is uploaded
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
            bgcolor: alpha(theme.palette.warning.main, 0.08),
            border: `1px solid ${alpha(theme.palette.warning.main, 0.2)}`,
          }}
        >
          <Typography
            variant="h3"
            className="font-numeric"
            sx={{ fontWeight: 700, color: accent, letterSpacing: '-0.03em' }}
          >
            {rows.length}
          </Typography>
          <Typography sx={{ fontWeight: 600, color: accent }}>
            PI(s) still to dispatch
          </Typography>
        </Box>

        {error ? <Alert severity="error" sx={{ mb: 1.5 }} onClose={() => setError('')}>{error}</Alert> : null}

        {rows.length === 0 ? (
          <Typography variant="body2" color="text.secondary" sx={{ py: 2, textAlign: 'center' }}>
            Nothing is waiting for dispatch in the next 30 days.
          </Typography>
        ) : (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            {rows.map((row) => {
              const tone = daysColor(row.days_remaining);
              const busy = uploadingId === row.id;
              const lines = Array.isArray(row.lines) ? row.lines : [];
              const expanded = openId === row.id;
              const itemCount = lines.length;
              return (
                <Box
                  key={row.id}
                  sx={{
                    borderRadius: '10px',
                    border: `1px solid ${expanded ? alpha(theme.palette.warning.main, 0.45) : slate[200]}`,
                    bgcolor: '#fff',
                    overflow: 'hidden',
                  }}
                >
                  <Box
                    sx={{
                      display: 'flex',
                      alignItems: { xs: 'stretch', sm: 'center' },
                      flexDirection: { xs: 'column', sm: 'row' },
                      gap: 1.5,
                      p: 1.5,
                    }}
                  >
                    <Box
                      component="button"
                      type="button"
                      onClick={() => setOpenId(expanded ? null : row.id)}
                      aria-expanded={expanded}
                      sx={{
                        flex: 1,
                        minWidth: 0,
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 1,
                        p: 0,
                        border: 0,
                        bgcolor: 'transparent',
                        textAlign: 'left',
                        cursor: 'pointer',
                        font: 'inherit',
                        fontFamily: 'inherit',
                      }}
                    >
                      <ExpandMore
                        sx={{
                          mt: 0.25,
                          color: accent,
                          transform: expanded ? 'rotate(180deg)' : 'none',
                          transition: 'transform 0.15s ease',
                        }}
                      />
                      <Box sx={{ minWidth: 0 }}>
                        <Typography sx={{ fontWeight: 700, color: slate[900] }}>
                          {row.pi_number}
                        </Typography>
                        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                          {[row.client_name, row.buyer_po_number].filter(Boolean).join(' · ')}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                          Ex-factory {formatDateDMY(row.ex_factory_date)}
                          {itemCount ? ` · ${itemCount} item${itemCount === 1 ? '' : 's'}` : ''}
                          {row.quantity ? ` · ${Number(row.quantity).toLocaleString()} pcs` : ''}
                        </Typography>
                      </Box>
                    </Box>
                    <Chip
                      label={daysLabel(row.days_remaining)}
                      color={tone}
                      size="small"
                      sx={{ fontWeight: 700, alignSelf: { xs: 'flex-start', sm: 'center' } }}
                    />
                    <Box sx={{ display: 'flex', gap: 1, flexShrink: 0 }}>
                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={busy ? <CircularProgress size={14} color="inherit" /> : <UploadFile />}
                        disabled={Boolean(uploadingId)}
                        onClick={() => chooseFile(row, 'PACKING_LIST')}
                        sx={{ textTransform: 'none', fontWeight: 700 }}
                      >
                        Packing list
                      </Button>
                      <Button
                        size="small"
                        variant="contained"
                        disableElevation
                        startIcon={busy ? <CircularProgress size={14} color="inherit" /> : <UploadFile />}
                        disabled={Boolean(uploadingId)}
                        onClick={() => chooseFile(row, 'INVOICE')}
                        sx={{ textTransform: 'none', fontWeight: 700 }}
                      >
                        Invoice
                      </Button>
                    </Box>
                  </Box>
                  {canEditExFactory ? (
                    <Box sx={{ px: 1.5, pb: 1.5, display: 'flex', flexDirection: 'column', gap: 1 }}>
                      {(Array.isArray(row.buyer_pos) ? row.buyer_pos : []).length === 0 ? (
                        <Typography variant="caption" color="text.secondary">
                          This PI has no linked buyer PO, so the ex-factory date cannot be changed here.
                        </Typography>
                      ) : (row.buyer_pos || []).map((po) => {
                        const key = draftKey(row.id, po.id);
                        const value = drafts[key] ?? po.ex_factory_date ?? '';
                        const dirty = value !== (po.ex_factory_date || '');
                        const saving = savingKey === key;
                        return (
                          <Box
                            key={po.id}
                            sx={{
                              display: 'flex',
                              alignItems: { xs: 'stretch', sm: 'center' },
                              flexDirection: { xs: 'column', sm: 'row' },
                              gap: 1,
                            }}
                          >
                            <Typography variant="caption" sx={{ fontWeight: 700, color: slate[700], minWidth: 0 }}>
                              Ex-factory · PO {po.po_number || po.id}
                            </Typography>
                            <AppDateField
                              size="small"
                              label="Ex-factory"
                              value={value}
                              disabled={Boolean(savingKey)}
                              onChange={(event) => setDraft(key, event.target.value || '')}
                              sx={{ width: { xs: '100%', sm: 168 } }}
                            />
                            <Button
                              size="small"
                              variant="contained"
                              disableElevation
                              disabled={!dirty || Boolean(savingKey)}
                              onClick={() => saveExFactory(row, po)}
                              sx={{ textTransform: 'none', fontWeight: 700, alignSelf: { xs: 'flex-start', sm: 'center' } }}
                            >
                              {saving ? 'Saving…' : 'Save date'}
                            </Button>
                          </Box>
                        );
                      })}
                    </Box>
                  ) : null}
                  {expanded ? (
                    <Box sx={{ px: 1.5, pb: 1.5 }}>
                      {lines.length === 0 ? (
                        <Typography variant="body2" color="text.secondary" sx={{ px: 1, py: 1 }}>
                          This PI has no item lines.
                        </Typography>
                      ) : (
                        <Box sx={{ overflowX: 'auto', border: `1px solid ${slate[200]}`, borderRadius: '8px' }}>
                          <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                            <Box component="thead">
                              <Box component="tr" sx={{ bgcolor: '#f4faf8' }}>
                                {['Item', 'Colour', 'Size breakdown', 'Qty'].map((heading) => (
                                  <Box
                                    component="th"
                                    key={heading}
                                    sx={{
                                      textAlign: heading === 'Qty' ? 'right' : 'left',
                                      fontWeight: 700,
                                      color: '#0f766e',
                                      px: 1.25,
                                      py: 0.85,
                                      borderBottom: `1px solid ${slate[200]}`,
                                      whiteSpace: 'nowrap',
                                    }}
                                  >
                                    {heading}
                                  </Box>
                                ))}
                              </Box>
                            </Box>
                            <Box component="tbody">
                              {lines.map((line, index) => (
                                <Box component="tr" key={`${line.item_code}-${index}`} sx={{ bgcolor: index % 2 ? '#f8fafc' : '#fff' }}>
                                  <Box component="td" sx={{ px: 1.25, py: 1, verticalAlign: 'top', borderBottom: `1px solid ${slate[100]}` }}>
                                    <Typography sx={{ fontWeight: 700, fontSize: '0.82rem', color: slate[900] }}>
                                      {line.item_name || 'Item'}
                                    </Typography>
                                    {line.item_code ? (
                                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                                        {line.item_code}
                                      </Typography>
                                    ) : null}
                                  </Box>
                                  <Box component="td" sx={{ px: 1.25, py: 1, verticalAlign: 'top', color: slate[700], borderBottom: `1px solid ${slate[100]}` }}>
                                    {line.color || '—'}
                                  </Box>
                                  <Box component="td" sx={{ px: 1.25, py: 1, verticalAlign: 'top', borderBottom: `1px solid ${slate[100]}` }}>
                                    {(line.sizes || []).length ? (
                                      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                                        {line.sizes.map((size, sizeIndex) => (
                                          <Chip
                                            key={`${size.size}-${sizeIndex}`}
                                            size="small"
                                            label={`${size.size || '—'} ${Number(size.qty || 0).toLocaleString()}`}
                                            sx={{ height: 22, fontWeight: 600, bgcolor: '#e7f6ef', color: '#0f766e' }}
                                          />
                                        ))}
                                      </Box>
                                    ) : (
                                      <Typography variant="caption" color="text.secondary">No size split</Typography>
                                    )}
                                  </Box>
                                  <Box
                                    component="td"
                                    className="font-numeric"
                                    sx={{ px: 1.25, py: 1, verticalAlign: 'top', textAlign: 'right', fontWeight: 700, borderBottom: `1px solid ${slate[100]}` }}
                                  >
                                    {Number(line.quantity || 0).toLocaleString()}
                                  </Box>
                                </Box>
                              ))}
                            </Box>
                          </Box>
                        </Box>
                      )}
                    </Box>
                  ) : null}
                </Box>
              );
            })}
          </Box>
        )}
      </DialogContent>
    </Dialog>
  );
}
