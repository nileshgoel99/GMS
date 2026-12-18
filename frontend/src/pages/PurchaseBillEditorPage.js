import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Box, Button, Typography, TextField, Grid, MenuItem,
  IconButton, Autocomplete, CircularProgress, Table, TableHead,
  TableBody, TableRow, TableCell, FormControlLabel, Radio, RadioGroup,
  Alert, Tooltip, Chip, InputAdornment,
} from '@mui/material';
import {
  ArrowBack, Save, Add, Delete, Search, Storefront, ReceiptLong, Inventory2, Percent, Upload,
} from '@mui/icons-material';
import { procurementAPI, purchaseBillAPI, suppliersAPI } from '../services/api';
import { slate } from '../theme/appTheme';
import {
  ErpField, ErpSection, erpCalculatedInputSx, erpCalculatedNumericSx,
  erpComboSx, erpGhostSx, erpInputSx, erpItemInputSx, erpNumericInputSx,
  erpPageSx, erpSaveSx, erpSheetSx, erpCalcValueSx,
} from '../theme/erpForm';
import BillLineParticulars from '../components/procurement/BillLineParticulars';
import PurchaseBillDocuments from '../components/procurement/PurchaseBillDocuments';
import { parseParticulars } from '../utils/parseParticulars';
import { computeBillPaymentDueDate, parsePaymentDays } from '../utils/paymentTerms';
import { formatDateDMY } from '../utils/formatDate';
import AppDateField from '../components/AppDateField';
import { useUnsavedDraft, useMarkSavedWhenReady } from '../hooks/useUnsavedChanges';
import { TRIM_UNIT_OPTIONS } from '../components/trims/trimConstants';

const unitChoices = (current) => {
  const value = String(current || '').trim();
  if (!value) return TRIM_UNIT_OPTIONS;
  const known = TRIM_UNIT_OPTIONS.some((unit) => unit.toLowerCase() === value.toLowerCase());
  return known ? TRIM_UNIT_OPTIONS : [value, ...TRIM_UNIT_OPTIONS];
};

const unitChoiceValue = (current) => {
  const value = String(current || '').trim();
  return TRIM_UNIT_OPTIONS.find((unit) => unit.toLowerCase() === value.toLowerCase()) || value;
};

const asList = (d) => (Array.isArray(d) ? d : d?.results ?? []);

const fetchAllPages = async (request) => {
  const rows = [];
  let page = 1;
  let more = true;
  while (more && page < 40) {
    const res = await request(page);
    const data = res.data;
    rows.push(...asList(data));
    more = Boolean(data && typeof data === 'object' && data.next);
    page += 1;
  }
  return rows;
};
const todayIso = () => new Date().toISOString().slice(0, 10);

const emptyLine = (serial = 1) => ({
  serial_no: serial,
  po_item: null,
  trim: null,
  trim_name: '',
  particulars: '',
  hsn_code: '',
  quantity_ordered: '',
  quantity_received_previous: '',
  quantity_billed: '',
  unit: 'PCS',
  unit_price: '',
  amount_direct: '',
});

const fmtQty = (v) => {
  const n = parseFloat(v);
  if (Number.isNaN(n)) return '—';
  return Number.isInteger(n) ? String(n) : n.toLocaleString(undefined, { maximumFractionDigits: 4 });
};

const catalogSearchText = (row) => {
  const parsed = parseParticulars(row.particulars);
  return [
    row.po_number,
    row.trim_name,
    parsed.name,
    row.particulars,
    row.hsn_code,
    ...(parsed.properties || []),
  ].filter(Boolean).join(' ').toLowerCase();
};

const catalogOptionLabel = (row) => {
  const parsed = parseParticulars(row.particulars);
  const name = (row.trim_name || parsed.name || row.particulars || 'Item').trim();
  const props = (parsed.properties || []).filter((p) => !p.startsWith('_pi_fabric_key:')).join(' · ');
  const pending = Math.max(
    0,
    (parseFloat(row.quantity_ordered) || 0) - (parseFloat(row.quantity_received_previous) || 0),
  );
  const pendingLabel = pending > 0 ? ` · pending ${fmtQty(pending)}` : '';
  const poBit = row.po_number ? `${row.po_number} · ` : '';
  return props ? `${poBit}${name} — ${props}${pendingLabel}` : `${poBit}${name}${pendingLabel}`;
};

const mapLineFromApi = (row, i) => {
  const mapped = {
    ...emptyLine(row.serial_no || i + 1),
    ...row,
    quantity_billed: String(row.quantity_billed ?? ''),
    quantity_ordered: row.quantity_ordered != null ? String(row.quantity_ordered) : '',
    quantity_received_previous: row.quantity_received_previous != null ? String(row.quantity_received_previous) : '',
    unit_price: String(row.unit_price ?? ''),
    amount_direct: '',
  };
  const computed = Math.round(((parseFloat(mapped.quantity_billed) || 0) * (parseFloat(mapped.unit_price) || 0)) * 100) / 100;
  const stored = mapped.total_price != null && mapped.total_price !== '' ? Number(mapped.total_price) : null;
  if (!mapped.po_item && stored != null && !Number.isNaN(stored) && Math.abs(stored - computed) >= 0.01) {
    mapped.amount_direct = String(mapped.total_price);
  }
  return mapped;
};

const lineAmount = (row) => {
  if (!row.po_item && String(row.amount_direct ?? '').trim() !== '') {
    const entered = parseFloat(row.amount_direct);
    return Number.isNaN(entered) ? 0 : entered;
  }
  return (parseFloat(row.quantity_billed) || 0) * (parseFloat(row.unit_price) || 0);
};

const applyRoundOff = ({ subtotal, cgst, sgst, igst }) => {
  const rawTotal = subtotal + cgst + sgst + igst;
  const roundedTotal = Math.round(rawTotal);
  const roundOff = Math.round((roundedTotal - rawTotal) * 100) / 100;
  return { subtotal, cgst, sgst, igst, roundOff, total: roundedTotal };
};

const initForm = () => ({
  internal_ref: '',
  bill_number: '',
  supplier: null,
  supplier_name: '',
  purchase_order: null,
  purchase_orders: [],
  po_number: '',
  bill_date: todayIso(),
  received_date: todayIso(),
  payment_terms: '',
  transport: '',
  lr_number: '',
  vehicle_number: '',
  due_date: todayIso(),
  tax_mode: 'CGST_SGST',
  cgst_percent: '9',
  sgst_percent: '9',
  igst_percent: '18',
  status: 'DUE',
  notes: '',
  items: [emptyLine(1)],
});

const syncDueDate = (prev, overrides = {}) => {
  const next = { ...prev, ...overrides };
  if (!Object.prototype.hasOwnProperty.call(overrides, 'due_date')) {
    next.due_date = computeBillPaymentDueDate({
      paymentTerms: next.payment_terms,
      billDate: next.bill_date,
      receivedDate: next.received_date || next.bill_date,
    });
  }
  return next;
};

const FIELD_LABELS = {
  unit_price: 'rate',
  quantity_billed: 'quantity',
  total_price: 'amount',
  hsn_code: 'HSN',
  bill_number: 'bill number',
  supplier_name: 'supplier name',
};

const fieldLabel = (key) => {
  if (key === 'non_field_errors') return '';
  return FIELD_LABELS[key] || String(key).replace(/_/g, ' ');
};

const flattenError = (value) => {
  if (value == null || value === '') return '';
  if (typeof value !== 'object') return String(value);
  if (Array.isArray(value)) {
    const lineErrors = value.some((item) => item && typeof item === 'object');
    if (!lineErrors) {
      return value.map((item) => (item == null ? '' : String(item))).filter(Boolean).join(' ');
    }
    return value.map((item, index) => {
      const text = flattenError(item);
      return text ? `Line ${index + 1}: ${text}` : '';
    }).filter(Boolean).join(' · ');
  }
  return Object.entries(value).map(([key, inner]) => {
    const text = flattenError(inner);
    if (!text) return '';
    const label = fieldLabel(key);
    return label ? `${label}: ${text}` : text;
  }).filter(Boolean).join('; ');
};

const formatApiError = (err, fallback = 'Something went wrong.') => {
  const data = err?.response?.data;
  if (!data) return err?.message || fallback;
  if (typeof data === 'string') return data;
  if (data.detail) return String(data.detail);
  if (Array.isArray(data)) return flattenError(data) || fallback;
  return Object.entries(data).map(([key, value]) => {
    const text = flattenError(value);
    if (!text) return '';
    if (key === 'non_field_errors' || key === 'items') return text;
    const label = fieldLabel(key);
    return label ? `${label}: ${text}` : text;
  }).filter(Boolean).join(' · ') || fallback;
};

const roundPlaces = (value, places) => {
  const n = parseFloat(value);
  if (!Number.isFinite(n)) return '';
  const factor = 10 ** places;
  return (Math.round(n * factor) / factor).toFixed(places);
};

const roundMoney = (value) => roundPlaces(value, 2);
const roundRate = (value) => roundPlaces(value, 3);

export default function PurchaseBillEditorPage() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const isNew = id === 'new';
  const poIdFromQuery = searchParams.get('poId');

  const [form, setForm] = useState(initForm);
  const [documents, setDocuments] = useState([]);
  const [poCatalog, setPoCatalog] = useState([]);
  const [itemSearch, setItemSearch] = useState('');
  const [pos, setPos] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [catalogLoading, setCatalogLoading] = useState(false);

  const { markSaved } = useUnsavedDraft(form);
  useMarkSavedWhenReady(markSaved, { ready: !loading, loadKey: id });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const [poRes, supplierRows] = await Promise.all([
          procurementAPI.getPending(),
          fetchAllPages((page) => suppliersAPI.getAll({ is_active: true, page })),
        ]);
        if (cancelled) return;
        setPos(asList(poRes.data));
        setSuppliers(supplierRows);
        if (!isNew) {
          const billRes = await purchaseBillAPI.getById(id);
          if (cancelled) return;
          const b = billRes.data;
          const linked = b.linked_pos || [];
          const poIds = (b.purchase_orders && b.purchase_orders.length)
            ? b.purchase_orders
            : (b.purchase_order ? [b.purchase_order] : []);
          setForm(syncDueDate({
            ...b,
            purchase_order: poIds[0] || null,
            purchase_orders: poIds,
            po_number: b.po_number || '',
            payment_terms: b.payment_terms || '',
            transport: b.transport || '',
            lr_number: b.lr_number || '',
            vehicle_number: b.vehicle_number || '',
            due_date: b.due_date || b.payment_due_date || '',
            bill_date: b.bill_date || todayIso(),
            received_date: b.received_date || b.bill_date || todayIso(),
            cgst_percent: String(b.cgst_percent ?? 0),
            sgst_percent: String(b.sgst_percent ?? 0),
            igst_percent: String(b.igst_percent ?? 0),
            items: (b.items || []).map(mapLineFromApi),
          }));
          if (linked.length) {
            setPos((prev) => {
              const known = new Set(prev.map((p) => p.id));
              return [...prev, ...linked.filter((p) => !known.has(p.id))];
            });
          }
          setDocuments(b.documents || []);
          if (poIds.length) {
            try {
              const pref = await purchaseBillAPI.prefillFromPo(poIds);
              if (!cancelled) {
                setPoCatalog((pref.data.items || []).map(mapLineFromApi));
                const savedTerms = String(pref.data.payment_terms || '').trim();
                if (savedTerms && !String(b.payment_terms || '').trim()) {
                  setForm((f) => syncDueDate(f, { payment_terms: savedTerms }));
                }
              }
            } catch (e) {
              console.error(e);
            }
          }
        }
      } catch (e) {
        console.error(e);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id, isNew]);

  const applyPoPrefill = useCallback(async (poIds, { replaceItems = false } = {}) => {
    const ids = (Array.isArray(poIds) ? poIds : [poIds]).filter(Boolean);
    if (!ids.length) return;
    setCatalogLoading(true);
    setFormError('');
    try {
      const res = await purchaseBillAPI.prefillFromPo(ids);
      const d = res.data;
      const paymentTerms = String(d.payment_terms || '').trim();
      const catalog = (d.items || []).map(mapLineFromApi);
      const selectedIds = d.purchase_orders || ids;
      setPoCatalog(catalog);
      setItemSearch('');
      setForm((f) => {
        const keep = new Set(catalog.map((row) => row.po_item));
        const items = replaceItems
          ? []
          : f.items.filter((row) => {
            if (row.po_item) return keep.has(row.po_item);
            return Boolean(String(row.particulars || '').trim());
          });
        return syncDueDate(f, {
          purchase_orders: selectedIds,
          purchase_order: selectedIds[0] || null,
          po_number: d.po_number || '',
          supplier: d.supplier,
          supplier_name: d.supplier_name || '',
          payment_terms: paymentTerms || f.payment_terms,
          tax_mode: d.tax_mode || f.tax_mode,
          cgst_percent: String(d.cgst_percent ?? f.cgst_percent),
          sgst_percent: String(d.sgst_percent ?? f.sgst_percent),
          igst_percent: String(d.igst_percent ?? f.igst_percent),
          received_date: d.received_date || f.received_date,
          items,
        });
      });
      const linked = d.linked_pos || [];
      if (linked.length) {
        setPos((prev) => {
          const known = new Map(prev.map((p) => [p.id, p]));
          linked.forEach((p) => known.set(p.id, { ...known.get(p.id), ...p }));
          return Array.from(known.values());
        });
      }
    } catch (e) {
      console.error(e);
      setFormError(formatApiError(e, 'Could not load Supplier PO details.'));
    } finally {
      setCatalogLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!loading && isNew && poIdFromQuery) {
      applyPoPrefill(poIdFromQuery, { replaceItems: true });
    }
    // pos is read once when loading completes — do not re-run when pos updates after prefill
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, isNew, poIdFromQuery, applyPoPrefill]);

  const selectedPos = useMemo(() => (
    (form.purchase_orders || []).map((id) => (
      pos.find((p) => p.id === id) || { id, po_number: `PO ${id}`, vendor_name: form.supplier_name || '' }
    ))
  ), [pos, form.purchase_orders, form.supplier_name]);

  const selectedSupplier = useMemo(() => {
    if (form.supplier) return suppliers.find((s) => s.id === form.supplier) || null;
    const name = (form.supplier_name || '').trim().toLowerCase();
    if (!name) return null;
    return suppliers.find((s) => (s.name || '').trim().toLowerCase() === name) || null;
  }, [suppliers, form.supplier, form.supplier_name]);

  const poOptions = useMemo(() => {
    const supplierId = form.supplier || selectedSupplier?.id || selectedPos.find((p) => p.supplier)?.supplier;
    const name = (form.supplier_name || selectedPos[0]?.vendor_name || '').trim().toLowerCase();
    if (!supplierId && !name) return pos;
    return pos.filter((p) => {
      if (selectedPos.some((selected) => selected.id === p.id)) return true;
      if (supplierId && p.supplier) return p.supplier === supplierId;
      if (name) return (p.vendor_name || '').trim().toLowerCase() === name;
      return !supplierId;
    });
  }, [pos, selectedPos, form.supplier, form.supplier_name, selectedSupplier]);

  const hasLinkedPos = selectedPos.length > 0;

  const availableCatalog = useMemo(() => {
    const used = new Set(form.items.map((r) => r.po_item).filter(Boolean));
    return poCatalog.filter((r) => r.po_item && !used.has(r.po_item));
  }, [poCatalog, form.items]);

  const filterCatalogOptions = useCallback((options, { inputValue }) => {
    const q = (inputValue || '').trim().toLowerCase();
    if (!q) return options;
    const tokens = q.split(/\s+/).filter(Boolean);
    return options.filter((row) => {
      const hay = catalogSearchText(row);
      return tokens.every((t) => hay.includes(t));
    });
  }, []);

  const totals = useMemo(() => {
    const subtotal = form.items.reduce((s, row) => s + lineAmount(row), 0);
    const sub = Math.round(subtotal * 100) / 100;
    if (form.tax_mode === 'IGST') {
      const pct = parseFloat(form.igst_percent) || 0;
      const igst = Math.round(sub * pct) / 100;
      return applyRoundOff({ subtotal: sub, cgst: 0, sgst: 0, igst });
    }
    const cgstPct = parseFloat(form.cgst_percent) || 0;
    const sgstPct = parseFloat(form.sgst_percent) || 0;
    const cgst = Math.round(sub * cgstPct) / 100;
    const sgst = Math.round(sub * sgstPct) / 100;
    return applyRoundOff({ subtotal: sub, cgst, sgst, igst: 0 });
  }, [form.items, form.tax_mode, form.cgst_percent, form.sgst_percent, form.igst_percent]);

  const itemInputRefs = useRef([]);
  const [focusLine, setFocusLine] = useState(null);

  useEffect(() => {
    if (focusLine == null) return;
    itemInputRefs.current[focusLine]?.focus();
    setFocusLine(null);
  }, [focusLine, form.items.length]);

  const updateLine = (idx, field, value) => {
    setForm((f) => {
      const items = [...f.items];
      const next = { ...items[idx], [field]: value };
      if (field === 'quantity_billed' || field === 'unit_price') next.amount_direct = '';
      items[idx] = next;
      return { ...f, items };
    });
  };

  const addLine = () => setForm((f) => ({ ...f, items: [...f.items, emptyLine(f.items.length + 1)] }));
  const addLineAndFocus = () => {
    const next = form.items.length;
    addLine();
    setFocusLine(next);
  };
  const removeLine = (idx) => setForm((f) => {
    const items = f.items.filter((_, i) => i !== idx).map((row, i) => ({ ...row, serial_no: i + 1 }));
    const linked = (f.purchase_orders || []).length > 0;
    if (!linked && items.length === 0) return { ...f, items: [emptyLine(1)] };
    return { ...f, items };
  });
  const onManualEnter = (idx, field) => (e) => {
    if (e.key !== 'Enter' || e.shiftKey) return;
    e.preventDefault();
    const order = ['particulars', 'hsn_code', 'quantity_billed', 'unit', 'unit_price', 'amount_direct'];
    const step = order.indexOf(field);
    if (step >= 0 && step < order.length - 1) {
      const input = e.target;
      const rowEl = input.closest?.('tr');
      const inputs = rowEl ? Array.from(rowEl.querySelectorAll('textarea, input')) : [];
      const current = inputs.indexOf(input);
      if (current >= 0 && inputs[current + 1]) {
        inputs[current + 1].focus();
        inputs[current + 1].select?.();
      }
      return;
    }
    if (idx < form.items.length - 1) {
      itemInputRefs.current[idx + 1]?.focus();
      return;
    }
    const row = form.items[idx];
    if (!String(row.particulars || '').trim() && !String(row.quantity_billed || '').trim() && !String(row.amount_direct || '').trim()) return;
    addLineAndFocus();
  };

  const addCatalogLine = (row) => {
    if (!row?.po_item) return;
    setForm((f) => {
      if (f.items.some((r) => r.po_item === row.po_item)) return f;
      const mapped = mapLineFromApi(row, f.items.length);
      return { ...f, items: [...f.items, { ...mapped, serial_no: f.items.length + 1 }] };
    });
    setItemSearch('');
  };

  const loadAllRemaining = () => {
    if (!availableCatalog.length) return;
    setForm((f) => {
      const used = new Set(f.items.map((r) => r.po_item).filter(Boolean));
      const toAdd = poCatalog
        .filter((r) => r.po_item && !used.has(r.po_item))
        .map((row, i) => ({ ...mapLineFromApi(row, f.items.length + i), serial_no: f.items.length + i + 1 }));
      return { ...f, items: [...f.items, ...toAdd] };
    });
    setItemSearch('');
  };

  const handlePoSelect = async (_, nextPos) => {
    const list = nextPos || [];
    if (!list.length) {
      setPoCatalog([]);
      setItemSearch('');
      setForm((f) => ({
        ...f,
        purchase_order: null,
        purchase_orders: [],
        po_number: '',
        items: (() => {
          const manual = f.items.filter((row) => !row.po_item);
          return manual.length ? manual : [emptyLine(1)];
        })(),
      }));
      return;
    }
    const supplierId = list.find((p) => p.supplier)?.supplier;
    const name = (list.find((p) => p.vendor_name)?.vendor_name || '').trim().toLowerCase();
    const mixed = list.some((p) => {
      if (supplierId && p.supplier) return p.supplier !== supplierId;
      if (!supplierId && name) return (p.vendor_name || '').trim().toLowerCase() !== name;
      return false;
    });
    if (mixed) {
      setFormError('Select supplier POs for the same supplier.');
      return;
    }
    await applyPoPrefill(list.map((p) => p.id));
  };

  const handleSave = async () => {
    setFormError('');
    if (!form.bill_number.trim()) {
      setFormError('Supplier bill / invoice number is required.');
      return;
    }
    if (!form.supplier_name.trim()) {
      setFormError('Supplier name is required.');
      return;
    }
    const items = form.items.filter((r) => r.particulars?.trim() || r.trim);
    if (!items.length) {
      setFormError('Add at least one line item.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...(!isNew && form.internal_ref ? { internal_ref: form.internal_ref } : {}),
        bill_number: form.bill_number.trim(),
        supplier: form.supplier,
        supplier_name: form.supplier_name,
        purchase_order: (form.purchase_orders || [])[0] || null,
        purchase_orders: form.purchase_orders || [],
        bill_date: form.bill_date,
        received_date: form.bill_date || null,
        payment_terms: form.payment_terms,
        transport: (form.transport || '').trim(),
        lr_number: (form.lr_number || '').trim(),
        vehicle_number: (form.vehicle_number || '').trim(),
        due_date: computeBillPaymentDueDate({
          paymentTerms: form.payment_terms,
          billDate: form.bill_date,
          receivedDate: form.bill_date,
        }) || null,
        tax_mode: form.tax_mode,
        cgst_percent: parseFloat(form.cgst_percent) || 0,
        sgst_percent: parseFloat(form.sgst_percent) || 0,
        igst_percent: parseFloat(form.igst_percent) || 0,
        status: form.status === 'PAID' ? 'PAID' : 'DUE',
        notes: form.notes,
        items: items.map((row, i) => {
          const direct = !row.po_item && String(row.amount_direct ?? '').trim() !== '';
          return {
            serial_no: row.serial_no || i + 1,
            po_item: row.po_item,
            trim: row.trim,
            particulars: row.particulars,
            hsn_code: row.hsn_code,
            quantity_billed: roundMoney(row.quantity_billed) || '0.00',
            unit: row.unit || 'PCS',
            unit_price: roundRate(row.unit_price) || '0.000',
            ...(direct ? { total_price: roundMoney(row.amount_direct) || '0.00' } : {}),
          };
        }),
      };
      if (isNew) {
        await purchaseBillAPI.create(payload);
      } else {
        await purchaseBillAPI.update(id, payload);
      }
      markSaved(form);
      navigate('/purchase-bills');
    } catch (e) {
      setFormError(formatApiError(e, 'Save failed.'));
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const onKey = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault();
        handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (loading) {
    return (
      <Box sx={{ py: 6, display: 'flex', justifyContent: 'center' }}>
        <CircularProgress size={28} />
      </Box>
    );
  }

  const amountLocked = (row) => !row.po_item && String(row.amount_direct ?? '').trim() !== '';

  return (
    <Box sx={{ ...erpPageSx, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      {formError && (
        <Alert severity="error" sx={{ borderRadius: '6px' }} onClose={() => setFormError('')}>
          {formError}
        </Alert>
      )}

      <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap' }}>
        <Box sx={{ display: 'flex', gap: 0.5, minWidth: 0 }}>
          <IconButton onClick={() => navigate('/purchase-bills')} size="small" aria-label="Back to purchase bills" sx={{ mt: 0.25, color: '#3f4a44' }}>
            <ArrowBack fontSize="small" />
          </IconButton>
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: '12px', color: '#8b938e', mb: 0.35 }}>
              Purchase Bills
              <Box component="span" sx={{ mx: 0.6 }}>›</Box>
              {isNew ? 'New' : 'Edit'}
            </Typography>
            <Typography sx={{ fontSize: { xs: '1.25rem', sm: '1.45rem' }, fontWeight: 700, letterSpacing: '-0.025em', lineHeight: 1.15, color: '#0f766e' }}>
              {isNew ? 'Create Purchase Bill' : 'Edit Purchase Bill'}
            </Typography>
            <Typography sx={{ fontSize: '13px', color: '#7b857f', mt: 0.35 }}>
              Record a supplier invoice and update your inventory.
            </Typography>
          </Box>
        </Box>
        <Box sx={{ display: 'flex', gap: 1, ml: 'auto' }}>
          <Button variant="outlined" onClick={() => navigate('/purchase-bills')} sx={erpGhostSx}>Cancel</Button>
          <Tooltip title="Ctrl+Enter">
            <span>
              <Button
                variant="contained"
                startIcon={saving ? <CircularProgress size={14} color="inherit" /> : <Save />}
                disabled={saving}
                onClick={handleSave}
                sx={erpSaveSx}
              >
                {saving ? 'Saving…' : 'Save Bill'}
              </Button>
            </span>
          </Tooltip>
        </Box>
      </Box>

      <ErpSection icon={<Storefront />} title="Supplier & Purchase Order">
        <Grid container spacing={2} sx={{ flexWrap: { md: 'nowrap' } }}>
          <Grid item xs={12} md={6} sx={{ minWidth: 0 }}>
            <ErpField label="Supplier" required>
              <Autocomplete
                freeSolo
                fullWidth
                size="small"
                options={suppliers}
                value={selectedSupplier || form.supplier_name || null}
                getOptionLabel={(option) => (typeof option === 'string' ? option : option?.name || '')}
                isOptionEqualToValue={(option, value) => {
                  if (!option || !value) return false;
                  if (typeof option === 'string' || typeof value === 'string') return option === value;
                  return option.id === value.id;
                }}
                onChange={(_, option) => {
                  if (!option) {
                    setForm((f) => ({ ...f, supplier: null, supplier_name: '' }));
                    return;
                  }
                  if (typeof option === 'string') {
                    setForm((f) => ({ ...f, supplier: null, supplier_name: option }));
                    return;
                  }
                  setForm((f) => syncDueDate(f, {
                    supplier: option.id,
                    supplier_name: option.name || '',
                    ...(option.payment_terms ? { payment_terms: option.payment_terms } : {}),
                  }));
                }}
                onInputChange={(_, value, reason) => {
                  if (reason !== 'input') return;
                  const match = suppliers.find((s) => (s.name || '').trim().toLowerCase() === value.trim().toLowerCase());
                  setForm((f) => ({
                    ...f,
                    supplier_name: value,
                    supplier: match ? match.id : (f.supplier && selectedSupplier && value === selectedSupplier.name ? f.supplier : null),
                  }));
                }}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    placeholder="Select supplier"
                    inputProps={{ ...params.inputProps, 'aria-label': 'Supplier' }}
                    sx={erpComboSx}
                  />
                )}
              />
            </ErpField>
          </Grid>
          <Grid item xs={12} md={6} sx={{ minWidth: 0 }}>
            <ErpField label="Supplier POs (Optional)">
              <Autocomplete
                multiple
                disableCloseOnSelect
                size="small"
                options={poOptions}
                value={selectedPos}
                onChange={handlePoSelect}
                isOptionEqualToValue={(option, value) => option.id === value.id}
                getOptionLabel={(o) => `${o.po_number} — ${o.vendor_name || ''}`}
                renderTags={(value, getTagProps) => value.map((option, index) => (
                  <Chip
                    {...getTagProps({ index })}
                    key={option.id}
                    size="small"
                    label={option.po_number}
                    sx={{ fontWeight: 600, height: 22, borderRadius: '4px' }}
                  />
                ))}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    placeholder={selectedPos.length ? '' : 'Select purchase orders'}
                    sx={erpComboSx}
                  />
                )}
              />
            </ErpField>
          </Grid>
        </Grid>
      </ErpSection>

      <ErpSection textured icon={<ReceiptLong />} title="Invoice Details">
        <Grid container spacing={1.25}>
          <Grid item xs={12} sm={6} md={3}>
            <ErpField label="Supplier Bill No." required>
              <TextField
                fullWidth
                size="small"
                required
                placeholder="Enter invoice number"
                value={form.bill_number}
                onChange={(e) => setForm((f) => ({ ...f, bill_number: e.target.value }))}
                inputProps={{ 'aria-label': 'Supplier bill number' }}
                sx={erpInputSx}
              />
            </ErpField>
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <ErpField label="Bill Date" required>
              <AppDateField
                fullWidth
                size="small"
                value={form.bill_date}
                onChange={(e) => setForm((f) => syncDueDate(f, {
                  bill_date: e.target.value,
                  received_date: e.target.value,
                }))}
                inputProps={{ 'aria-label': 'Bill date' }}
                sx={erpInputSx}
              />
            </ErpField>
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <ErpField label="Payment Terms">
              <TextField
                fullWidth
                size="small"
                value={form.payment_terms}
                onChange={(e) => setForm((f) => syncDueDate(f, { payment_terms: e.target.value }))}
                placeholder="30 or Net 30 days"
                inputProps={{ 'aria-label': 'Payment terms' }}
                InputProps={{
                  endAdornment: parsePaymentDays(form.payment_terms) != null ? (
                    <InputAdornment position="end">
                      <Typography sx={{ fontSize: '12px', fontWeight: 600, color: slate[500], whiteSpace: 'nowrap' }}>
                        {parsePaymentDays(form.payment_terms)} days
                      </Typography>
                    </InputAdornment>
                  ) : null,
                }}
                sx={erpInputSx}
              />
            </ErpField>
          </Grid>
          <Grid item xs={12} sm={6} md={3}>
            <ErpField label="Payment Due">
              <TextField
                fullWidth
                size="small"
                value={formatDateDMY(form.due_date)}
                InputProps={{ readOnly: true }}
                inputProps={{ 'aria-label': 'Payment due', tabIndex: -1 }}
                sx={erpCalculatedInputSx}
              />
            </ErpField>
          </Grid>
          <Grid item xs={12} sm={6} md={4}>
            <ErpField label="Transport">
              <TextField
                fullWidth
                size="small"
                placeholder="Transporter name"
                value={form.transport}
                onChange={(e) => setForm((f) => ({ ...f, transport: e.target.value }))}
                inputProps={{ 'aria-label': 'Transport', maxLength: 120 }}
                sx={erpInputSx}
              />
            </ErpField>
          </Grid>
          <Grid item xs={12} sm={6} md={4}>
            <ErpField label="LR No.">
              <TextField
                fullWidth
                size="small"
                placeholder="Lorry receipt number"
                value={form.lr_number}
                onChange={(e) => setForm((f) => ({ ...f, lr_number: e.target.value }))}
                inputProps={{ 'aria-label': 'LR number', maxLength: 40 }}
                sx={erpInputSx}
              />
            </ErpField>
          </Grid>
          <Grid item xs={12} sm={6} md={4}>
            <ErpField label="Vehicle No.">
              <TextField
                fullWidth
                size="small"
                placeholder="MH12AB1234"
                value={form.vehicle_number}
                onChange={(e) => setForm((f) => ({ ...f, vehicle_number: e.target.value }))}
                inputProps={{ 'aria-label': 'Vehicle number', maxLength: 30 }}
                sx={erpInputSx}
              />
            </ErpField>
          </Grid>
        </Grid>
      </ErpSection>

      <ErpSection
        icon={<Inventory2 />}
        title="Line Items"
        hint="Add items from the supplier invoice."
        action={(
          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Button size="small" startIcon={<Add />} onClick={addLineAndFocus} sx={{ ...erpGhostSx, color: '#178a49', borderColor: 'transparent', bgcolor: 'transparent', px: 1 }}>
              Add Line
            </Button>
            <Button
              size="small"
              startIcon={<Upload />}
              disabled={!hasLinkedPos || availableCatalog.length === 0}
              onClick={loadAllRemaining}
              sx={{ ...erpGhostSx, color: '#178a49', borderColor: 'transparent', bgcolor: 'transparent', px: 1 }}
            >
              Import from PO
            </Button>
          </Box>
        )}
      >
        {hasLinkedPos && (
          <Box sx={{ mb: 1.25 }}>
            <Autocomplete
              size="small"
              options={availableCatalog}
              filterOptions={filterCatalogOptions}
              value={null}
              inputValue={itemSearch}
              onInputChange={(_, v) => setItemSearch(v)}
              onChange={(_, row) => { if (row) addCatalogLine(row); }}
              getOptionLabel={catalogOptionLabel}
              isOptionEqualToValue={(a, b) => a?.po_item === b?.po_item}
              loading={catalogLoading}
              noOptionsText={
                catalogLoading
                  ? 'Loading PO items…'
                  : availableCatalog.length === 0
                    ? 'All PO lines are already on this bill'
                    : 'No matching trim or properties'
              }
              renderOption={(props, option) => {
                const parsed = parseParticulars(option.particulars);
                const name = (option.trim_name || parsed.name || 'Item').trim();
                const propsLines = (parsed.properties || []).filter((p) => !p.startsWith('_pi_fabric_key:'));
                const pending = Math.max(
                  0,
                  (parseFloat(option.quantity_ordered) || 0) - (parseFloat(option.quantity_received_previous) || 0),
                );
                return (
                  <Box component="li" {...props} key={option.po_item} sx={{ alignItems: 'flex-start !important', py: 0.75 }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                        <Typography sx={{ fontWeight: 600, fontSize: '13px', lineHeight: 1.3 }}>{name}</Typography>
                        {option.po_number && (
                          <Chip label={option.po_number} size="small" sx={{ height: 18, fontSize: '11px', fontWeight: 600, borderRadius: '4px' }} />
                        )}
                      </Box>
                      {propsLines.length > 0 && (
                        <Typography sx={{ fontSize: '12px', color: slate[500], mt: 0.25, lineHeight: 1.35 }}>
                          {propsLines.join(' · ')}
                        </Typography>
                      )}
                      <Typography sx={{ fontSize: '12px', color: slate[600], mt: 0.25 }}>
                        {[
                          option.hsn_code ? `HSN ${option.hsn_code}` : '',
                          `Rate ₹${fmtQty(option.unit_price)}`,
                          `Pending ${fmtQty(pending)} ${option.unit || ''}`.trim(),
                        ].filter(Boolean).join(' · ')}
                      </Typography>
                    </Box>
                  </Box>
                );
              }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  placeholder="Search trim or properties to add"
                  InputProps={{
                    ...params.InputProps,
                    startAdornment: (
                      <>
                        <Search sx={{ color: slate[400], ml: 0.5, mr: 0.5, fontSize: 18 }} />
                        {params.InputProps.startAdornment}
                      </>
                    ),
                  }}
                  sx={erpComboSx}
                />
              )}
            />
          </Box>
        )}

        <Box sx={{ overflowX: 'auto', bgcolor: '#fff', border: `1px solid ${slate[300]}`, borderRadius: '8px' }}>
          <Table size="small" sx={erpSheetSx}>
            <colgroup>
              <col style={{ width: '4%' }} />
              <col style={{ width: '32%' }} />
              <col style={{ width: '11%' }} />
              <col style={{ width: '12%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '12%' }} />
              <col style={{ width: '16%' }} />
              <col style={{ width: '4%' }} />
            </colgroup>
            <TableHead>
              <TableRow>
                <TableCell>#</TableCell>
                <TableCell>Item</TableCell>
                <TableCell>HSN</TableCell>
                <TableCell align="right">Qty</TableCell>
                <TableCell>Unit</TableCell>
                <TableCell align="right">Rate (₹)</TableCell>
                <TableCell align="right">Amount (₹)</TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {form.items.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} sx={{ py: 2.5, textAlign: 'center' }}>
                    <Typography sx={{ fontSize: '13px', color: slate[500] }}>
                      {hasLinkedPos
                        ? 'No lines yet. Search above and pick the items you received.'
                        : 'No supplier PO is required. Add a line and type the item.'}
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
              {form.items.map((row, idx) => {
                const amt = lineAmount(row);
                const calculated = (parseFloat(row.quantity_billed) || 0) * (parseFloat(row.unit_price) || 0);
                const amountValue = amountLocked(row)
                  ? row.amount_direct
                  : (calculated ? calculated.toFixed(2) : '');
                const ordered = parseFloat(row.quantity_ordered);
                const prev = parseFloat(row.quantity_received_previous) || 0;
                const billed = parseFloat(row.quantity_billed) || 0;
                const pending = row.po_item
                  ? (Number.isNaN(ordered) ? 0 : ordered) - prev - billed
                  : null;
                const fromPo = Boolean(row.po_item);

                return (
                  <TableRow key={row.po_item || idx} hover>
                    <TableCell sx={{ color: slate[400], fontWeight: 600, fontSize: '12px', fontVariantNumeric: 'tabular-nums' }}>
                      {row.serial_no || idx + 1}
                    </TableCell>
                    <TableCell>
                      {row.po_number && (
                        <Typography sx={{ fontSize: '11px', fontWeight: 600, color: slate[400], letterSpacing: '0.02em', mb: 0.25 }}>
                          {row.po_number}
                        </Typography>
                      )}
                      {fromPo ? (
                        <BillLineParticulars row={row} dense />
                      ) : (
                        <TextField
                          size="small"
                          fullWidth
                          multiline
                          rows={2}
                          minRows={2}
                          maxRows={2}
                          placeholder="Item"
                          value={row.particulars}
                          inputRef={(el) => { itemInputRefs.current[idx] = el; }}
                          onChange={(e) => updateLine(idx, 'particulars', e.target.value)}
                          onKeyDown={onManualEnter(idx, 'particulars')}
                          inputProps={{ 'aria-label': 'Item' }}
                          sx={erpItemInputSx}
                        />
                      )}
                    </TableCell>
                    <TableCell sx={{ fontSize: '13px', fontWeight: 600, color: slate[700], fontVariantNumeric: 'tabular-nums' }}>
                      {fromPo ? (row.hsn_code || '—') : (
                        <TextField
                          size="small"
                          fullWidth
                          placeholder="HSN"
                          value={row.hsn_code}
                          inputProps={{ maxLength: 8, inputMode: 'numeric', 'aria-label': 'HSN' }}
                          onChange={(e) => updateLine(idx, 'hsn_code', e.target.value)}
                          onKeyDown={onManualEnter(idx, 'hsn_code')}
                          sx={erpInputSx}
                        />
                      )}
                    </TableCell>
                    <TableCell align="right">
                      {fromPo && !Number.isNaN(ordered) && (
                        <Typography sx={{ fontSize: '11px', color: slate[500], mb: 0.25, textAlign: 'right' }}>
                          Ordered {fmtQty(ordered)}
                        </Typography>
                      )}
                      <TextField
                        size="small"
                        type="number"
                        placeholder="0"
                        value={row.quantity_billed}
                        onChange={(e) => updateLine(idx, 'quantity_billed', e.target.value)}
                        onBlur={(e) => {
                          const rounded = roundMoney(e.target.value);
                          if (rounded) updateLine(idx, 'quantity_billed', rounded);
                        }}
                        onKeyDown={fromPo ? undefined : onManualEnter(idx, 'quantity_billed')}
                        inputProps={{ 'aria-label': 'Quantity', step: '0.01' }}
                        sx={{ width: '100%', ...erpNumericInputSx }}
                      />
                      {fromPo && (pending != null || prev > 0) && (
                        <Typography sx={{ fontSize: '11px', color: slate[500], mt: 0.25, textAlign: 'right', lineHeight: 1.3 }}>
                          {pending != null && (
                            <Box component="span" sx={{ color: pending < 0 ? 'error.main' : pending > 0 ? '#b45309' : slate[600], fontWeight: 600 }}>
                              Pending {fmtQty(pending)}
                            </Box>
                          )}
                          {prev > 0 && `${pending != null ? ' · ' : ''}Earlier ${fmtQty(prev)}`}
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell sx={{ fontSize: '13px', fontWeight: 600, color: slate[700] }}>
                      <TextField
                        select
                        size="small"
                        fullWidth
                        value={unitChoiceValue(row.unit) || 'PCS'}
                        onChange={(e) => updateLine(idx, 'unit', e.target.value)}
                        onKeyDown={fromPo ? undefined : onManualEnter(idx, 'unit')}
                        SelectProps={{ displayEmpty: true }}
                        inputProps={{ 'aria-label': 'Unit' }}
                        sx={erpInputSx}
                      >
                        {unitChoices(row.unit).map((unit) => (
                          <MenuItem key={unit} value={unit}>{unit}</MenuItem>
                        ))}
                      </TextField>
                    </TableCell>
                    <TableCell align="right">
                      <TextField
                        size="small"
                        type="number"
                        placeholder="0.000"
                        value={row.unit_price}
                        onChange={(e) => updateLine(idx, 'unit_price', e.target.value)}
                        onBlur={(e) => {
                          const rounded = roundRate(e.target.value);
                          if (rounded) updateLine(idx, 'unit_price', rounded);
                        }}
                        onKeyDown={fromPo ? undefined : onManualEnter(idx, 'unit_price')}
                        inputProps={{ 'aria-label': 'Rate', step: '0.001' }}
                        sx={{ width: '100%', ...erpNumericInputSx }}
                      />
                    </TableCell>
                    <TableCell align="right">
                      {fromPo ? (
                        <Box className="font-numeric" sx={erpCalcValueSx}>
                          {amt.toLocaleString(undefined, { minimumFractionDigits: 2 })}
                        </Box>
                      ) : (
                        <TextField
                          size="small"
                          type="number"
                          placeholder="0.00"
                          value={amountValue}
                          onChange={(e) => updateLine(idx, 'amount_direct', e.target.value)}
                          onBlur={(e) => {
                            if (!amountLocked(row)) return;
                            const rounded = roundMoney(e.target.value);
                            if (rounded) updateLine(idx, 'amount_direct', rounded);
                          }}
                          onFocus={(e) => e.target.select()}
                          onKeyDown={onManualEnter(idx, 'amount_direct')}
                          inputProps={{ 'aria-label': 'Amount' }}
                          sx={{ width: '100%', ...(amountLocked(row) ? erpNumericInputSx : erpCalculatedNumericSx) }}
                        />
                      )}
                    </TableCell>
                    <TableCell sx={{ px: 0.25 }}>
                      <Tooltip title="Remove line">
                        <IconButton size="small" onClick={() => removeLine(idx)} aria-label="Remove line" sx={{ color: slate[400] }}>
                          <Delete sx={{ fontSize: 18 }} />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </Box>
        <Button
          size="small"
          startIcon={<Add />}
          onClick={addLineAndFocus}
          sx={{ mt: 1, color: '#178a49', textTransform: 'none', fontWeight: 700, px: 0.5 }}
        >
          Add another line
        </Button>
      </ErpSection>

      <ErpSection textured icon={<Percent />} title="Notes, tax & total">
        <Grid container spacing={2}>
          <Grid item xs={12} md={4}>
            <Typography sx={{ fontSize: '12px', fontWeight: 700, color: '#0f766e', mb: 0.75 }}>Notes</Typography>
            <TextField
              fullWidth
              size="small"
              multiline
              rows={10}
              minRows={10}
              maxRows={10}
              placeholder="Add notes or remarks..."
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
              inputProps={{ 'aria-label': 'Notes' }}
              sx={{
                '& .MuiOutlinedInput-root': {
                  borderRadius: '8px',
                  fontSize: '13px',
                  backgroundColor: '#fff',
                  alignItems: 'flex-start',
                  py: '8px',
                  px: '10px',
                  '& fieldset': { borderColor: '#d9dedb', borderWidth: '1.5px' },
                  '&:hover fieldset': { borderColor: '#0f766e' },
                  '&.Mui-focused fieldset': { borderColor: '#0f766e', borderWidth: '1.5px' },
                },
                '& .MuiOutlinedInput-input, & textarea': {
                  p: '0 !important',
                  lineHeight: '20px',
                  height: '200px !important',
                  minHeight: '200px !important',
                  maxHeight: '200px !important',
                  overflow: 'auto !important',
                  resize: 'none',
                },
              }}
            />
          </Grid>
          <Grid item xs={12} md={4} sx={{ borderLeft: { md: '1px solid #d7eee6' }, borderRight: { md: '1px solid #d7eee6' }, pl: { md: 2 } }}>
            <Typography sx={{ fontSize: '12px', fontWeight: 700, color: '#0f766e', mb: 0.75 }}>Tax configuration</Typography>
            <RadioGroup row value={form.tax_mode} onChange={(e) => setForm((f) => ({ ...f, tax_mode: e.target.value }))} sx={{ mb: 1.25 }}>
              <FormControlLabel value="CGST_SGST" control={<Radio size="small" sx={{ color: '#0f766e', '&.Mui-checked': { color: '#0f766e' } }} />} label="CGST + SGST" />
              <FormControlLabel value="IGST" control={<Radio size="small" sx={{ color: '#0f766e', '&.Mui-checked': { color: '#0f766e' } }} />} label="IGST" />
            </RadioGroup>
            <Grid container spacing={1.25}>
              {form.tax_mode === 'IGST' ? (
                <Grid item xs={6}>
                  <ErpField label="IGST %">
                    <TextField
                      fullWidth
                      size="small"
                      value={form.igst_percent}
                      onChange={(e) => setForm((f) => ({ ...f, igst_percent: e.target.value }))}
                      inputProps={{ 'aria-label': 'IGST percent' }}
                      sx={erpInputSx}
                    />
                  </ErpField>
                </Grid>
              ) : (
                <>
                  <Grid item xs={6}>
                    <ErpField label="CGST %">
                      <TextField
                        fullWidth
                        size="small"
                        value={form.cgst_percent}
                        onChange={(e) => setForm((f) => ({ ...f, cgst_percent: e.target.value }))}
                        inputProps={{ 'aria-label': 'CGST percent' }}
                        sx={erpInputSx}
                      />
                    </ErpField>
                  </Grid>
                  <Grid item xs={6}>
                    <ErpField label="SGST %">
                      <TextField
                        fullWidth
                        size="small"
                        value={form.sgst_percent}
                        onChange={(e) => setForm((f) => ({ ...f, sgst_percent: e.target.value }))}
                        inputProps={{ 'aria-label': 'SGST percent' }}
                        sx={erpInputSx}
                      />
                    </ErpField>
                  </Grid>
                </>
              )}
            </Grid>
          </Grid>
          <Grid item xs={12} md={4}>
            <Typography sx={{ fontSize: '12px', fontWeight: 700, color: '#0f766e', mb: 0.75 }}>Total</Typography>
            {[
              ['Subtotal', totals.subtotal],
              ...(form.tax_mode === 'IGST'
                ? [[`IGST (${form.igst_percent}%)`, totals.igst]]
                : [[`CGST (${form.cgst_percent}%)`, totals.cgst], [`SGST (${form.sgst_percent}%)`, totals.sgst]]),
              ['Round Off', totals.roundOff],
            ].map(([label, val]) => (
              <Box key={label} sx={{ display: 'flex', justifyContent: 'space-between', py: 0.4 }}>
                <Typography sx={{ fontSize: '13px', color: '#5f6b65' }}>{label}</Typography>
                <Typography className="font-numeric" sx={{ fontSize: '13px', fontWeight: 600, color: '#1c2420' }}>
                  ₹ {Number(val).toLocaleString(undefined, { minimumFractionDigits: 2 })}
                </Typography>
              </Box>
            ))}
            <Box sx={{
              mt: 1.25,
              px: 1.5,
              py: 1.25,
              borderRadius: '10px',
              bgcolor: '#e8f6ef',
              border: '1px solid #cfe8dc',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}>
              <Typography sx={{ fontSize: '14px', fontWeight: 700, color: '#0f766e' }}>Total Payable</Typography>
              <Typography className="font-numeric" sx={{ fontSize: '1.2rem', fontWeight: 800, color: '#0f766e' }}>
                ₹ {Number(totals.total).toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </Typography>
            </Box>
          </Grid>
        </Grid>
      </ErpSection>

      <ErpSection icon={<ReceiptLong />} title="Invoice documents">
        <PurchaseBillDocuments
          billId={isNew ? null : Number(id)}
          documents={documents}
          onChange={setDocuments}
          onError={setFormError}
        />
      </ErpSection>
    </Box>
  );
}
