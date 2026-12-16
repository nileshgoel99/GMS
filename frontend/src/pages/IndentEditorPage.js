import React, { useState, useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useParams, useSearchParams, useLocation } from 'react-router-dom';
import {
  Box, Button, Typography, TextField, MenuItem, Grid, Paper,
  IconButton, Chip, Autocomplete, CircularProgress, Divider,
  Table, TableHead, TableBody, TableRow, TableCell, TableContainer, Tooltip,
  Checkbox, FormControlLabel, Collapse, Snackbar, Alert, Popper,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import {
  ArrowBack, Save, Print, Add, Delete, CheckCircle,
  AutoAwesome, LibraryAdd, ExpandMore, ExpandLess,
} from '@mui/icons-material';
import { useAuth } from '../context/AuthContext';
import { hasModuleAccess } from '../config/permissions';
import { ordersAPI, suppliersAPI, companyAPI } from '../services/api';
import { slate } from '../theme/appTheme';
import { formatDateDisplay } from '../utils/formatDate';
import AppDateField from '../components/AppDateField';
import {
  normalizeGarmentSize,
  sortGarmentSizes,
  sortSizeBreakdownEntries,
  sizeBreakdownColumn,
} from '../utils/normalizeGarmentSize';
import { continuedPageRules, flowRulesCss, pageNumberRules } from '../utils/documentPrint';
import { extractGsmFromFabricComposition, enrichFabricRowGsm } from '../utils/extractFabricGsm';
import { companyContactLines } from '../utils/formatCompanyPhone';
import AddTrimModal from '../components/trims/AddTrimModal';
import SupplierAutocomplete from '../components/suppliers/SupplierAutocomplete';
import {
  formatTrimPropertyLabel,
  formatTrimVariantDisplay,
  filterTrimPropertyNameOptions,
  isGarmentSizeTrimProperty,
  isNumericTrimProperty,
  normalizeTrimPropertyName,
  sortIndentTrimLines,
  TRIM_PROPERTY_NAME_SUGGESTIONS,
  TRIM_UNIT_OPTIONS,
} from '../components/trims/trimConstants';
import { useUnsavedDraft, useMarkSavedWhenReady } from '../hooks/useUnsavedChanges';

/** Indent print brand — navy + gold (matches Supplier PO / JBI letterhead). */
const INDENT_PRINT = {
  navy: '#1E3A5F',
  navyDark: '#152a45',
  gold: '#F3E21A',
  teal: '#0f766e',
  border: 'rgba(30, 58, 95, 0.22)',
  muted: '#475569',
  soft: 'rgba(30, 58, 95, 0.06)',
  softTeal: 'rgba(15, 118, 110, 0.08)',
  white: '#ffffff',
  black: '#0f172a',
  display: '"Libre Baskerville", "Georgia", "Times New Roman", serif',
  body: '"Source Sans 3", "Segoe UI", system-ui, sans-serif',
};

// ── Print styles ─────────────────────────────────────────────────────────────
// Print root is portaled to document.body so we can hide #root entirely and
// avoid blank pages from the tall editor layout under visibility:hidden.
function indentPrintStyle(header, footer) {
  return `
@import url('https://fonts.googleapis.com/css2?family=Libre+Baskerville:wght@400;700&family=Source+Sans+3:wght@400;500;600;700;800&display=swap');

@media print {
  @page {
    size: A4 portrait;
    margin: 12mm 5mm 12mm 5mm;
    ${pageNumberRules('"Source Sans 3", "Segoe UI", sans-serif', { header, footer })}
  }
  ${continuedPageRules()}
  html, body {
    height: auto !important;
    min-height: 0 !important;
    overflow: visible !important;
    margin: 0 !important;
    padding: 0 !important;
    background: #fff !important;
  }
  body > *:not(#indent-print-root) {
    display: none !important;
  }
  #indent-print-root {
    display: block !important;
    position: static !important;
    width: 100% !important;
    margin: 0 !important;
    padding: 0 !important;
    background: #fff !important;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  ${flowRulesCss('#indent-print-root')}
}
@media screen {
  #indent-print-root { display: none !important; }
}
`;
}

// ── Unit helpers ──────────────────────────────────────────────────────────────
const UNITS = ['MTRS', 'PCS', 'CONES', 'KG', 'SET', 'PAIR', 'ROLL', 'GROSS', 'GMS', 'CMS'];

// ── Empty row factories ───────────────────────────────────────────────────────
const emptyFabric = () => ({
  material: '', color: '', gsm: '', roll_width: '', consumption_per_pc: '', unit: 'MTRS',
  total_consumption: '', remarks: '', total_manual: false,
});
const emptyTrimPart = (label = '') => ({
  label, consumption_per_pc: '', unit: 'MTRS', total_consumption: '', total_unit: '', total_manual: false,
});
const emptyTrim = () => ({
  trim: null, trim_name: '', category: '', color_variant: '', size_variant: '',
  property_values: {}, consumption_per_pc: '', unit: 'PCS', total_consumption: '', total_unit: '', remarks: '',
  supplier: null, supplier_name: '', supplier_country: '',
  parts: [], total_manual: false,
});

/** Format BOM qty: 2 decimals, omit decimal when exact (.00 → whole number). */
const formatBomQty = (value) => {
  if (value === '' || value == null) return '';
  const n = typeof value === 'number' ? value : parseFloat(value);
  if (!Number.isFinite(n)) return '';
  const fixed = n.toFixed(2);
  return fixed.endsWith('.00') ? fixed.slice(0, -3) : fixed;
};

/** Normalize Hook/Loop (multi-part) payload from API so edit always restores rows. */
const normalizeTrimParts = (raw) => {
  let parts = raw;
  if (typeof parts === 'string') {
    try { parts = JSON.parse(parts); } catch { return []; }
  }
  if (!Array.isArray(parts) || !parts.length) return [];
  return parts.map((p, idx) => ({
    label: p?.label != null && String(p.label).trim() ? String(p.label) : (idx === 0 ? 'Hook' : idx === 1 ? 'Loop' : `Part ${idx + 1}`),
    consumption_per_pc: p?.consumption_per_pc != null && p.consumption_per_pc !== ''
      ? formatBomQty(p.consumption_per_pc)
      : '',
    unit: p?.unit || 'MTRS',
    total_consumption: p?.total_consumption != null && p.total_consumption !== ''
      ? formatBomQty(p.total_consumption)
      : '',
    total_unit: p?.total_unit || p?.unit || 'MTRS',
    // Persist saved part totals on edit — don't auto-overwrite until Cons./pc changes.
    total_manual: p?.total_consumption != null && p.total_consumption !== '',
  }));
};

const mapApiTrimLine = (r) => ({
  ...emptyTrim(),
  ...r,
  property_values: r.property_values || {},
  parts: normalizeTrimParts(r.parts),
  supplier: r.supplier ?? null,
  supplier_name: r.supplier_name || '',
  supplier_country: r.supplier_country || '',
  consumption_per_pc: r.consumption_per_pc != null && r.consumption_per_pc !== ''
    ? formatBomQty(r.consumption_per_pc)
    : '',
  total_consumption: r.total_consumption != null && r.total_consumption !== ''
    ? formatBomQty(r.total_consumption)
    : '',
  // Keep API/saved totals when reopening an indent (PI qty effect must not overwrite).
  total_manual: true,
});

/** Earlier-indent trim copy: drop the old row id and let totals follow this PI's qty. */
const mapPrefillTrimLine = (r) => {
  const row = mapApiTrimLine(r);
  delete row.id;
  return {
    ...row,
    total_manual: false,
    total_consumption: '',
    parts: (row.parts || []).map((part) => ({
      ...part,
      total_manual: false,
      total_consumption: '',
    })),
  };
};

const itemNameKey = (name) => {
  const text = String(name || '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  return text.split(' ').filter(Boolean).map((token) => {
    if (token.length > 4 && token.endsWith('ES') && !token.endsWith('SS')) return token.slice(0, -2);
    if (token.length > 3 && token.endsWith('S') && !token.endsWith('SS')) return token.slice(0, -1);
    return token;
  }).join(' ');
};

/** Trim-name Autocomplete filter — appends a "Create '<typed name>'" option when there's no match. */
const filterTrimNameOptions = (options, { inputValue }) => {
  const input = inputValue.trim();
  const filtered = !input
    ? options
    : options.filter((o) => o.name.toLowerCase().includes(input.toLowerCase()));
  if (input && !options.some((o) => o.name.toLowerCase() === input.toLowerCase())) {
    filtered.push({ __create: true, name: input });
  }
  return filtered;
};

const initPropertyValues = (properties) => {
  const vals = {};
  (properties || []).forEach((p) => { if (p.name) vals[p.name] = ''; });
  return vals;
};

// ── Helper: compute total from consumption × qty ──────────────────────────────
const calcTotal = (consumption, qty) => {
  const c = parseFloat(consumption);
  const q = parseFloat(qty);
  if (isNaN(c) || isNaN(q) || q <= 0) return '0';
  return formatBomQty(c * q);
};

const toApiDecimal = (value) => {
  if (value === '' || value == null) return 0;
  const n = parseFloat(value);
  return Number.isNaN(n) ? 0 : n;
};

const hasTrimParts = (row) => Array.isArray(row?.parts) && row.parts.length > 0;

/** Combined consumption/total across parts — kept on the row for backward-compat consumers. */
const sumTrimParts = (parts) => {
  let consumption = 0;
  let total = 0;
  let unit = '';
  let totalUnit = '';
  (parts || []).forEach((p) => {
    consumption += parseFloat(p.consumption_per_pc) || 0;
    total += parseFloat(p.total_consumption) || 0;
    unit = unit || p.unit || '';
    totalUnit = totalUnit || p.total_unit || p.unit || '';
  });
  return {
    consumption_per_pc: consumption ? formatBomQty(consumption) : '',
    total_consumption: total ? formatBomQty(total) : '',
    unit,
    total_unit: totalUnit,
  };
};

const serializeFabricLine = (row) => ({
  id: row.id,
  material: row.material,
  color: row.color || '',
  gsm: row.gsm || '',
  roll_width: row.roll_width || '',
  consumption_per_pc: toApiDecimal(row.consumption_per_pc),
  unit: row.unit || 'MTRS',
  total_consumption: toApiDecimal(row.total_consumption),
  remarks: row.remarks || '',
});

const serializeTrimLine = (row) => ({
  id: row.id,
  trim: row.trim || null,
  trim_name: row.trim_name,
  category: row.category || '',
  color_variant: row.color_variant || '',
  size_variant: row.size_variant || '',
  property_values: row.property_values || {},
  consumption_per_pc: toApiDecimal(row.consumption_per_pc),
  unit: row.unit || 'PCS',
  total_consumption: toApiDecimal(row.total_consumption),
  total_unit: row.total_unit || row.unit || '',
  remarks: row.remarks || '',
  supplier: row.supplier || null,
  parts: (row.parts || []).map((p) => ({
    label: p.label || '',
    consumption_per_pc: toApiDecimal(p.consumption_per_pc),
    unit: p.unit || 'MTRS',
    total_consumption: toApiDecimal(p.total_consumption),
    total_unit: p.total_unit || p.unit || '',
  })),
});

const rowQtyForColor = (color, colorQty, totalQty) => {
  if (color && colorQty[color] != null) return colorQty[color];
  const key = Object.keys(colorQty).find((k) => k.toLowerCase() === String(color || '').trim().toLowerCase());
  if (key) return colorQty[key];
  return totalQty;
};

const normalizeMatchKey = (value) => normalizeGarmentSize(value);

const findTrimPropertyValue = (propertyValues, pattern) => {
  const entry = Object.entries(propertyValues || {}).find(([k]) => pattern.test(String(k).trim()));
  const raw = entry?.[1];
  return raw != null && String(raw).trim() ? String(raw).trim() : '';
};

const getTrimColorFromRow = (row) =>
  findTrimPropertyValue(row.property_values, /^colou?r$/i) || (row.color_variant?.trim() || '');

const getTrimGarmentSizeFromRow = (row) =>
  normalizeGarmentSize(
    findTrimPropertyValue(row.property_values, /^garment\s*size$/i) || (row.size_variant?.trim() || ''),
  );

const piLineMatchesColor = (line, color) =>
  normalizeMatchKey(line.color) === normalizeMatchKey(color);

const sizesMatch = (a, b) => normalizeMatchKey(a) === normalizeMatchKey(b);

/** True when a trim's color property corresponds to an actual PI/garment colour. */
const colorMatchesAnyPiColor = (color, colorQty) => {
  if (!color) return false;
  return Object.keys(colorQty || {}).some((k) => normalizeMatchKey(k) === normalizeMatchKey(color));
};

/**
 * Qty from selected PI lines for a trim row's Color / Garment Size properties.
 * If the trim's colour doesn't match any actual PI colour (e.g. a Black velcro
 * shared across Navy Blue + Anthracite garments), the colour is treated as
 * "common to all colours" and ignored rather than zeroing out the quantity.
 */
const qtyFromPiForTrim = (row, piLines, colorQty) => {
  const rawColor = getTrimColorFromRow(row);
  const color = colorMatchesAnyPiColor(rawColor, colorQty) ? rawColor : '';
  const garmentSize = getTrimGarmentSizeFromRow(row);
  const lines = piLines || [];

  if (color && garmentSize) {
    let qty = 0;
    lines.forEach((line) => {
      if (!piLineMatchesColor(line, color)) return;
      (line.size_breakdown || []).forEach(({ size: s, qty: q }) => {
        if (sizesMatch(s, garmentSize)) qty += parseInt(q, 10) || 0;
      });
    });
    if (qty > 0) return qty;
  }

  if (color) {
    const fromMap = rowQtyForColor(color, colorQty, 0);
    if (fromMap > 0) return fromMap;
    let qty = 0;
    lines.forEach((line) => {
      if (piLineMatchesColor(line, color)) qty += line.quantity_pcs || 0;
    });
    return qty;
  }

  if (garmentSize) {
    let qty = 0;
    lines.forEach((line) => {
      (line.size_breakdown || []).forEach(({ size: s, qty: q }) => {
        if (sizesMatch(s, garmentSize)) qty += parseInt(q, 10) || 0;
      });
    });
    return qty;
  }

  return null;
};

const rowQtyForTrim = (row, piLines, colorQty, totalQty) => {
  const rawColor = getTrimColorFromRow(row);
  const color = colorMatchesAnyPiColor(rawColor, colorQty) ? rawColor : '';
  const garmentSize = getTrimGarmentSizeFromRow(row);
  if (!color && !garmentSize) return totalQty;
  const matched = qtyFromPiForTrim(row, piLines, colorQty);
  if (matched != null) return matched;
  return totalQty;
};

const calcRowTotal = (consumption, color, colorQty, totalQty) =>
  calcTotal(consumption, rowQtyForColor(color, colorQty, totalQty));

const fabricRowTotal = (row, colorQty, totalQty) =>
  calcRowTotal(row.consumption_per_pc, row.color, colorQty, totalQty);

const trimRowTotal = (row, piLines, colorQty, totalQty) =>
  calcTotal(row.consumption_per_pc, rowQtyForTrim(row, piLines, colorQty, totalQty));

const trimPartTotal = (row, part, piLines, colorQty, totalQty) =>
  calcTotal(part.consumption_per_pc, rowQtyForTrim(row, piLines, colorQty, totalQty));

// ── BOM table column helpers ───────────────────────────────────────────────────
const BOM_ROW_H = 46;
/** Fabric composition / color — tall enough for ~2 wrapped lines. */
const BOM_MULTILINE_H = 56;
const BOM_ROW_TOTAL = BOM_MULTILINE_H + 18;
const BOM_CELL_PAD_Y = (BOM_ROW_TOTAL - BOM_MULTILINE_H) / 2;
const FABRIC_COLS = [
  { label: 'Fabric composition *', width: '28%', align: 'left' },
  { label: 'Color', width: '14%', align: 'left' },
  { label: 'GSM', width: '9%', align: 'left' },
  { label: 'Roll W (CMS)', width: '11%', align: 'left' },
  { label: 'Cons./pc', width: '10%', align: 'left' },
  { label: 'Unit', width: '9%', align: 'left' },
  { label: 'Total', width: '11%', align: 'left' },
  { label: '', width: '8%', align: 'left' },
];

const TRIM_COLS = [
  { label: 'Trim & Properties', width: '34%', align: 'left' },
  { label: 'Supplier', width: '22%', align: 'left' },
  { label: 'Cons./pc', width: '9%', align: 'left' },
  { label: 'Unit', width: '8%', align: 'left' },
  { label: 'Total', width: '10%', align: 'left' },
  { label: 'Tot. Unit', width: '8%', align: 'left' },
  { label: '', width: '9%', align: 'left' },
];

/** Popper portaled above cards — prefers below the field, flips if needed. */
const AutocompleteSelectPopper = React.forwardRef(function AutocompleteSelectPopper(props, ref) {
  const { disablePortal, placement, style, modifiers, ...other } = props;
  return (
    <Popper
      {...other}
      ref={ref}
      disablePortal={false}
      placement="bottom-start"
      style={{ zIndex: 13000, ...(style || {}) }}
      modifiers={[
        {
          name: 'flip',
          enabled: true,
          options: { fallbackPlacements: ['top-start', 'bottom-end', 'top-end'] },
        },
        { name: 'preventOverflow', enabled: true, options: { altAxis: true, padding: 8 } },
        { name: 'offset', options: { offset: [0, 4] } },
      ]}
    />
  );
});

const AutocompleteMenuPaper = React.forwardRef(function AutocompleteMenuPaper(props, ref) {
  return (
    <Paper
      {...props}
      ref={ref}
      elevation={8}
      sx={{
        ...(props.sx || {}),
        bgcolor: '#fff',
        border: `1px solid ${slate[200]}`,
        borderRadius: 1.5,
        boxShadow: '0 8px 24px rgba(15, 23, 42, 0.14)',
        mt: 0.25,
      }}
    />
  );
});

const autocompleteSelectListboxProps = {
  sx: {
    maxHeight: 220,
    py: 0.5,
    bgcolor: '#fff',
    '& .MuiAutocomplete-option': {
      fontSize: '0.8125rem',
      fontWeight: 600,
      minHeight: 36,
      color: slate[800],
    },
  },
};

// Back-compat aliases (older references)
const AutocompleteTopPopper = AutocompleteSelectPopper;
const autocompleteTopListboxProps = autocompleteSelectListboxProps;

/** Tall wrapping field for fabric composition / color — full value visible, no ellipsis. */
const bomMultilineFieldSx = (align = 'left') => ({
  width: '100%',
  m: 0,
  '& .MuiFormControl-root': { m: 0, width: '100%' },
  '& .MuiInputBase-root': {
    fontSize: '0.8125rem',
    fontWeight: 600,
    minHeight: BOM_MULTILINE_H,
    height: 'auto !important',
    display: 'flex',
    alignItems: 'flex-start',
    boxSizing: 'border-box',
    py: '6px !important',
  },
  '& .MuiInputBase-input, & textarea.MuiInputBase-input, & .MuiAutocomplete-input': {
    py: '0 !important',
    px: '10px !important',
    height: 'auto !important',
    minHeight: '2.5em !important',
    lineHeight: '1.3 !important',
    boxSizing: 'border-box',
    textAlign: align,
    whiteSpace: 'pre-wrap !important',
    wordBreak: 'break-word',
    overflowWrap: 'anywhere',
    overflow: 'visible !important',
    textOverflow: 'clip !important',
    resize: 'none',
  },
  '& .MuiOutlinedInput-input': {
    py: '0 !important',
    px: '10px !important',
    height: 'auto !important',
    lineHeight: '1.3 !important',
  },
  '& .MuiAutocomplete-inputRoot': {
    height: 'auto !important',
    minHeight: `${BOM_MULTILINE_H}px !important`,
    py: '6px !important',
    flexWrap: 'nowrap',
    alignItems: 'flex-start !important',
    overflow: 'visible !important',
  },
  '& .MuiAutocomplete-endAdornment': {
    top: 8,
    transform: 'none',
  },
});

/** Select-style color field: pick from list or type a custom colour. */
const ColorFreeSelect = ({
  value,
  options = [],
  onChange,
  fieldSx,
  placeholder = 'Select or type color',
  multiline = false,
}) => (
  <Autocomplete
    freeSolo
    disableClearable
    options={options}
    value={value || ''}
    onChange={(_, v) => onChange(typeof v === 'string' ? v : v || '')}
    onInputChange={(_, v, reason) => {
      if (reason === 'input' || reason === 'clear') onChange(v);
    }}
    PopperComponent={AutocompleteSelectPopper}
    PaperComponent={AutocompleteMenuPaper}
    ListboxProps={autocompleteSelectListboxProps}
    forcePopupIcon
    selectOnFocus
    clearOnBlur={false}
    handleHomeEndKeys
    title={value || undefined}
    sx={{
      m: 0,
      width: '100%',
      minWidth: 0,
      '& .MuiAutocomplete-popupIndicator': { color: slate[500] },
      '& .MuiAutocomplete-inputRoot': {
        overflow: 'visible !important',
        ...(multiline ? {
          height: 'auto !important',
          minHeight: `${BOM_MULTILINE_H}px !important`,
          alignItems: 'flex-start !important',
          py: '6px !important',
        } : {}),
      },
      '& .MuiAutocomplete-input': multiline ? {
        textOverflow: 'clip !important',
        overflow: 'visible !important',
        whiteSpace: 'pre-wrap !important',
        wordBreak: 'break-word',
        overflowWrap: 'anywhere',
        height: 'auto !important',
        minHeight: '2.6em !important',
        lineHeight: '1.3 !important',
      } : {
        textOverflow: 'clip !important',
        overflow: 'visible !important',
        whiteSpace: 'nowrap !important',
        minWidth: '4ch !important',
      },
    }}
    renderOption={(props, option) => (
      <Box component="li" {...props} key={option} title={option}>
        <Typography
          sx={{
            fontSize: '0.8125rem',
            fontWeight: 600,
            color: slate[800],
            whiteSpace: 'normal',
            wordBreak: 'break-word',
          }}
        >
          {option}
        </Typography>
      </Box>
    )}
    renderInput={(params) => (
      <TextField
        {...params}
        size="small"
        fullWidth
        multiline={multiline}
        minRows={multiline ? 2 : undefined}
        maxRows={multiline ? 4 : undefined}
        placeholder={placeholder}
        inputProps={{
          ...params.inputProps,
          title: value || placeholder,
        }}
        sx={{
          ...fieldSx,
          ...(multiline ? bomMultilineFieldSx('left') : {}),
          '& .MuiAutocomplete-input, & input, & textarea': {
            textOverflow: 'clip !important',
            overflow: 'visible !important',
            whiteSpace: multiline ? 'pre-wrap !important' : 'nowrap !important',
            wordBreak: multiline ? 'break-word' : undefined,
            textAlign: 'left',
          },
        }}
      />
    )}
  />
);
const TRIM_ROW_MIN_H = 108;
const TRIM_NAME_FIELD_H = 38;
const TRIM_PROP_FIELD_H = 34;

const bomFieldSx = (align = 'left') => ({
  width: '100%',
  m: 0,
  '& .MuiFormControl-root': { m: 0, width: '100%' },
  '& .MuiInputBase-root': {
    fontSize: '0.875rem',
    height: BOM_ROW_H,
    minHeight: BOM_ROW_H,
    display: 'flex',
    alignItems: 'center',
    boxSizing: 'border-box',
  },
  '& .MuiInputBase-input': {
    py: '0 !important',
    px: '10px !important',
    height: `${BOM_ROW_H}px !important`,
    lineHeight: `${BOM_ROW_H}px !important`,
    boxSizing: 'border-box',
    textAlign: align,
    textOverflow: 'clip !important',
    overflow: 'visible !important',
  },
  '& .MuiOutlinedInput-input': {
    py: '0 !important',
    px: '10px !important',
    height: `${BOM_ROW_H}px !important`,
    lineHeight: `${BOM_ROW_H}px !important`,
  },
  '& .MuiSelect-select': {
    textAlign: align,
    py: '0 !important',
    px: '10px !important',
    height: `${BOM_ROW_H}px !important`,
    minHeight: `${BOM_ROW_H}px !important`,
    lineHeight: `${BOM_ROW_H}px !important`,
    display: 'flex',
    alignItems: 'center',
    boxSizing: 'border-box',
    textOverflow: 'clip !important',
    overflow: 'visible !important',
  },
  '& .MuiSelect-icon': {
    top: '50%',
    transform: 'translateY(-50%)',
  },
  '& .MuiAutocomplete-root': {
    m: 0,
    width: '100%',
    display: 'flex',
    alignItems: 'center',
  },
  '& .MuiAutocomplete-inputRoot': {
    height: `${BOM_ROW_H}px !important`,
    minHeight: `${BOM_ROW_H}px !important`,
    py: '0 !important',
    flexWrap: 'nowrap',
    alignItems: 'center !important',
    overflow: 'visible !important',
  },
  '& .MuiAutocomplete-input': {
    py: '0 !important',
    px: '0 !important',
    textOverflow: 'clip !important',
    overflow: 'visible !important',
  },
});

/** Cons./pc fields — bolder text so the key BOM input stands out (no tint, stays obviously editable). */
const bomConsFieldSx = (align = 'left') => ({
  ...bomFieldSx(align),
  '& input': { fontWeight: 700, fontSize: '0.9rem', color: slate[900] },
});

/** Total fields — strongest emphasis in the row (computed BOM output). */
const bomTotalFieldSx = (align = 'left') => ({
  ...bomFieldSx(align),
  '& .MuiInputBase-root': {
    ...bomFieldSx(align)['& .MuiInputBase-root'],
    bgcolor: alpha('#4f46e5', 0.1),
    border: `1px solid ${alpha('#4f46e5', 0.3)}`,
    borderRadius: '6px',
  },
  '& input': { fontWeight: 800, fontSize: '0.92rem', color: '#3730a3' },
});

const bomTableBaseSx = (slateColor) => ({
  width: '100%',
  tableLayout: 'fixed',
  borderCollapse: 'collapse',
  '& .MuiTableBody-root .MuiTableRow-root': {
    height: 'auto',
    minHeight: BOM_ROW_TOTAL,
  },
  '& .MuiTableCell-root': {
    px: '8px !important',
    py: `${BOM_CELL_PAD_Y}px !important`,
    height: 'auto',
    minHeight: BOM_ROW_TOTAL,
    verticalAlign: 'middle !important',
    borderBottom: `1px solid ${slateColor[200]}`,
    borderRight: `1px solid ${slateColor[100]}`,
    overflow: 'visible',
    '&:last-child': { borderRight: 'none' },
  },
  '& .MuiTableCell-sizeSmall': {
    px: '8px !important',
    py: `${BOM_CELL_PAD_Y}px !important`,
  },
  '& .MuiTableHead-root .MuiTableCell-root': {
    verticalAlign: 'middle !important',
    bgcolor: alpha(slateColor[900], 0.04),
    fontWeight: 700,
    fontSize: '0.72rem',
    whiteSpace: 'normal',
    lineHeight: 1.25,
    height: 44,
    py: '0 !important',
    px: '8px !important',
  },
});

const bomCellInner = (align = 'left') => ({
  display: 'flex',
  alignItems: 'center',
  justifyContent: align === 'right' ? 'flex-end' : align === 'center' ? 'center' : 'flex-start',
  minHeight: BOM_MULTILINE_H,
  width: '100%',
});

const trimNameFieldSx = (align = 'left') => ({
  ...bomFieldSx(align),
  '& .MuiInputBase-root': {
    ...bomFieldSx(align)['& .MuiInputBase-root'],
    height: TRIM_NAME_FIELD_H,
    minHeight: TRIM_NAME_FIELD_H,
  },
  '& .MuiInputBase-input': {
    ...bomFieldSx(align)['& .MuiInputBase-input'],
    height: `${TRIM_NAME_FIELD_H}px !important`,
    lineHeight: `${TRIM_NAME_FIELD_H}px !important`,
  },
  '& .MuiOutlinedInput-input': {
    ...bomFieldSx(align)['& .MuiOutlinedInput-input'],
    height: `${TRIM_NAME_FIELD_H}px !important`,
    lineHeight: `${TRIM_NAME_FIELD_H}px !important`,
  },
  '& .MuiAutocomplete-inputRoot': {
    height: `${TRIM_NAME_FIELD_H}px !important`,
    minHeight: `${TRIM_NAME_FIELD_H}px !important`,
  },
});

/** Supplier cell — wraps full name; equal padding keeps text vertically centered. */
const SUPPLIER_FIELD_MIN_H = 40;
const supplierFieldSx = {
  width: '100%',
  m: 0,
  '& .MuiFormControl-root': { m: 0, width: '100%' },
  '& .MuiInputBase-root': {
    fontSize: '0.8125rem',
    fontWeight: 600,
    display: 'flex',
    alignItems: 'center !important',
    boxSizing: 'border-box',
    minHeight: SUPPLIER_FIELD_MIN_H,
    height: 'auto !important',
    py: '8px !important',
    px: '10px !important',
  },
  '& .MuiAutocomplete-inputRoot': {
    height: 'auto !important',
    minHeight: `${SUPPLIER_FIELD_MIN_H}px !important`,
    alignItems: 'center !important',
    flexWrap: 'nowrap',
    py: '8px !important',
  },
  '& textarea.MuiInputBase-input, & textarea.MuiAutocomplete-input': {
    padding: '0 !important',
    margin: '0 !important',
    height: 'auto !important',
    minHeight: '0 !important',
    maxHeight: 'none !important',
    lineHeight: '1.4 !important',
    whiteSpace: 'pre-wrap !important',
    wordBreak: 'break-word',
    overflowWrap: 'anywhere',
    overflow: 'visible !important',
    textOverflow: 'clip !important',
    resize: 'none',
    boxSizing: 'border-box',
  },
  '& .MuiAutocomplete-endAdornment': { display: 'none' },
};

const trimPropFieldSx = (align = 'left') => ({
  width: '100%',
  m: 0,
  '& .MuiFormControl-root': { m: 0, width: '100%' },
  '& .MuiInputBase-root': {
    fontSize: '0.8125rem',
    height: TRIM_PROP_FIELD_H,
    minHeight: TRIM_PROP_FIELD_H,
    display: 'flex',
    alignItems: 'center',
    boxSizing: 'border-box',
    bgcolor: '#fff',
    border: `1px solid ${alpha('#6366f1', 0.18)}`,
    borderRadius: '6px',
    overflow: 'visible',
  },
  '& .MuiOutlinedInput-notchedOutline': {
    border: 'none',
  },
  '& .MuiInputBase-input': {
    py: '0 !important',
    px: '8px !important',
    height: `${TRIM_PROP_FIELD_H}px !important`,
    lineHeight: `${TRIM_PROP_FIELD_H}px !important`,
    boxSizing: 'border-box',
    textAlign: align,
    color: slate[900],
    textOverflow: 'clip !important',
    overflow: 'visible !important',
  },
  '& .MuiOutlinedInput-input': {
    py: '0 !important',
    px: '8px !important',
    height: `${TRIM_PROP_FIELD_H}px !important`,
    lineHeight: `${TRIM_PROP_FIELD_H}px !important`,
  },
  '& .MuiAutocomplete-inputRoot': {
    height: `${TRIM_PROP_FIELD_H}px !important`,
    minHeight: `${TRIM_PROP_FIELD_H}px !important`,
    py: '0 !important',
    flexWrap: 'nowrap',
    overflow: 'visible',
  },
  '& .MuiAutocomplete-input': {
    minWidth: '0 !important',
    width: '100% !important',
    textOverflow: 'clip !important',
    overflow: 'visible !important',
  },
  '& .MuiAutocomplete-endAdornment': {
    right: 4,
  },
});

const trimFieldLabelSx = {
  fontWeight: 700,
  fontSize: '0.65rem',
  color: 'text.secondary',
  textTransform: 'uppercase',
  letterSpacing: '0.06em',
  mb: 0.4,
  display: 'block',
  lineHeight: 1.2,
};

const trimPartColHeadSx = {
  fontSize: '0.62rem',
  fontWeight: 700,
  color: 'text.secondary',
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
  lineHeight: 1.2,
};

const trimBomTableSx = (slateColor) => ({
  ...bomTableBaseSx(slateColor),
  '& .MuiTableBody-root .MuiTableRow-root': {
    height: 'auto',
    minHeight: TRIM_ROW_MIN_H,
    bgcolor: '#fff',
    transition: 'background-color 0.15s ease',
  },
  '& .MuiTableBody-root .trim-row--alt': {
    bgcolor: `${alpha('#0f766e', 0.07)} !important`,
    backgroundImage: `
      repeating-linear-gradient(
        -11deg,
        ${alpha('#0f766e', 0.045)} 0px,
        ${alpha('#0f766e', 0.045)} 1px,
        transparent 1px,
        transparent 7px
      ),
      radial-gradient(circle at 1px 1px, ${alpha('#0f766e', 0.04)} 1px, transparent 0)
    `,
    backgroundSize: 'auto, 16px 16px',
  },
  '& .MuiTableBody-root .trim-row--alt:hover': {
    bgcolor: `${alpha('#0f766e', 0.12)} !important`,
  },
  '& .MuiTableBody-root .MuiTableRow-root:hover:not(.trim-row--alt)': {
    bgcolor: `${alpha('#0f766e', 0.04)} !important`,
  },
  '& .MuiTableCell-root': {
    height: 'auto',
    minHeight: TRIM_ROW_MIN_H,
    py: '10px !important',
    verticalAlign: 'middle !important',
    bgcolor: 'inherit',
    borderBottom: `1px solid ${slateColor[200]}`,
    overflow: 'visible',
  },
});

const BomColGroup = ({ cols }) => (
  <colgroup>
    {cols.map((col, i) => (
      <col key={i} style={{ width: col.width }} />
    ))}
  </colgroup>
);
const buildColorQty = (piLines) => {
  const map = {};
  (piLines || []).forEach((l) => {
    if (l.color) map[l.color] = (map[l.color] || 0) + (l.quantity_pcs || 0);
  });
  return map;
};

const piLineFabricComposition = (line) => String(line?.material || line?.fabric || '').trim();

const collectFabricCompositionOptions = (piLines, fabricRows) => {
  const options = new Set();
  (piLines || []).forEach((line) => {
    const composition = piLineFabricComposition(line);
    if (composition) options.add(composition);
  });
  (fabricRows || []).forEach((row) => {
    const material = String(row?.material || '').trim();
    if (material) options.add(material);
  });
  return [...options].sort((a, b) => a.localeCompare(b));
};

const formatLineSizes = (line) => {
  const sb = line?.size_breakdown || [];
  if (!sb.length) return '';
  return sortSizeBreakdownEntries(sb)
    .filter((s) => sizeBreakdownColumn(s) && (parseInt(s.qty, 10) || 0))
    .map((s) => `${sizeBreakdownColumn(s).label}: ${Number(s.qty).toLocaleString()}`)
    .join(' · ');
};

const buildSizeTable = (piLines) => {
  const columns = new Map();
  const rows = [];
  (piLines || []).forEach((line) => {
    const sb = line.size_breakdown || [];
    if (!sb.length) return;
    const sizeMap = {};
    sb.forEach((entry) => {
      const column = sizeBreakdownColumn(entry);
      if (!column) return;
      if (!columns.has(column.key)) columns.set(column.key, column);
      sizeMap[column.key] = (sizeMap[column.key] || 0) + (parseInt(entry.qty, 10) || 0);
    });
    rows.push({
      id: line.id,
      color: line.color || '—',
      itemName: line.item_name || '—',
      fabricComposition: piLineFabricComposition(line),
      sizeMap,
      total: line.quantity_pcs || Object.values(sizeMap).reduce((s, v) => s + v, 0),
    });
  });
  const sizes = sortSizeBreakdownEntries(
    [...columns.values()].map((column) => ({
      ...column,
      product_code: column.productCode,
    })),
  );
  return { sizes, rows };
};

const zipperLengthForColumn = (zipper, column) => {
  if (!zipper || !column) return '';
  if (zipper[column.key]) return zipper[column.key];
  if (!column.productCode && zipper[column.size]) return zipper[column.size];
  return '';
};

const lineHasZipper = (map, lineId) => Object.prototype.hasOwnProperty.call(map || {}, String(lineId));

const zipperUnitOf = (row) => (row?.unit === 'INCH' ? 'INCH' : 'CMS');

const zipperUnitLabel = (unit) => (unit === 'INCH' ? 'Inches' : 'CMS');

/** Whole centimetres or inches, plus one decimal, such as 18.5. */
const cleanZipperLength = (raw, typing = false) => {
  const text = String(raw ?? '').replace(/[^\d.]/g, '');
  if (!text) return '';
  const dot = text.indexOf('.');
  if (dot === -1) return text.slice(0, 3);
  const whole = text.slice(0, dot).slice(0, 3);
  const frac = text.slice(dot + 1).replace(/\./g, '').slice(0, 1);
  if (!frac) return typing ? `${whole}.` : whole;
  return `${whole || '0'}.${frac}`;
};

const zipperSizesFromApi = (value) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const perLine = {};
  Object.entries(value).forEach(([lineId, sizes]) => {
    if (!sizes || typeof sizes !== 'object' || Array.isArray(sizes)) return;
    perLine[String(lineId)] = sizes;
  });
  return perLine;
};

// ── Table cell sx ─────────────────────────────────────────────────────────────
const indentCellSx = {
  border: `1px solid ${INDENT_PRINT.border}`,
  p: '4px 7px',
  fontSize: '8pt',
  fontFamily: INDENT_PRINT.body,
  verticalAlign: 'middle',
  color: INDENT_PRINT.black,
  lineHeight: 1.35,
};
const indentThSx = {
  ...indentCellSx,
  fontWeight: 800,
  bgcolor: INDENT_PRINT.navy,
  color: INDENT_PRINT.white,
  textAlign: 'left',
  fontSize: '7.2pt',
  letterSpacing: '0.04em',
  textTransform: 'uppercase',
  border: `1px solid ${INDENT_PRINT.navyDark}`,
};
const indentSectionLabelSx = {
  fontFamily: INDENT_PRINT.body,
  fontWeight: 800,
  fontSize: '7.5pt',
  color: INDENT_PRINT.navy,
  textTransform: 'uppercase',
  letterSpacing: '0.08em',
  mb: 0.6,
};

// ── Printed Indent Document ───────────────────────────────────────────────────
function IndentDocument({
  pi, indent, fabricLines, trimLines, company, selectedLines, suppliers = [], trimsList = [],
  zipperSizes = {},
}) {
  const piLines = selectedLines || pi?.lines || [];
  const colorQty = buildColorQty(piLines);
  const colors = Object.keys(colorQty);
  const totalQty = Object.values(colorQty).reduce((s, v) => s + v, 0);

  const itemName = [...new Set(piLines.map((l) => l.item_name).filter(Boolean))].join(' / ');
  const itemCode = [...new Set(piLines.map((l) => l.item_code).filter(Boolean))].join(' / ');
  const poNumber = pi?.buyer_po_number || '';
  const printedSizes = buildSizeTable(piLines);
  const sizes = printedSizes.sizes;

  const companyName = company?.legal_name || company?.company_legal_name || 'J B INTERNATIONAL';
  const logoSrc = company?.logo_url || company?.logo || '';
  const { phone, email } = companyContactLines(company);
  const address = [
    company?.address_line1,
    company?.address_line2,
    [company?.city, company?.region_state, company?.postal_code].filter(Boolean).join(', '),
    company?.country,
  ].filter(Boolean).join(', ');
  const contact = [phone && `Tel: ${phone}`, email && `Email: ${email}`, company?.website].filter(Boolean).join('  ·  ');

  const fabricRows = fabricLines.filter((r) => r.material);
  const trimRows = sortIndentTrimLines(trimLines.filter((r) => r.trim_name));

  const supplierLabelForTrim = (row) => {
    if (row?.supplier_name) {
      return row.supplier_country
        ? `${row.supplier_name} · ${row.supplier_country}`
        : row.supplier_name;
    }
    if (row?.supplier) {
      const s = suppliers.find((x) => x.id === row.supplier);
      if (s?.name) {
        return s.country ? `${s.name} · ${s.country}` : s.name;
      }
    }
    return '';
  };

  const metaChip = (label, value) => (
    <Box sx={{
      flex: '1 1 0',
      minWidth: 0,
      px: 1,
      py: 0.55,
      borderRadius: '4px',
      bgcolor: INDENT_PRINT.soft,
      border: `1px solid ${INDENT_PRINT.border}`,
    }}>
      <Typography sx={{
        fontFamily: INDENT_PRINT.body, fontSize: '6.2pt', fontWeight: 700,
        color: INDENT_PRINT.muted, textTransform: 'uppercase', letterSpacing: '0.06em', lineHeight: 1.2,
      }}>
        {label}
      </Typography>
      <Typography sx={{
        fontFamily: INDENT_PRINT.body, fontSize: '8.5pt', fontWeight: 800,
        color: INDENT_PRINT.navyDark, lineHeight: 1.25, mt: 0.15,
        wordBreak: 'break-word',
      }}>
        {value || '—'}
      </Typography>
    </Box>
  );

  return (
    <Box sx={{
      fontFamily: INDENT_PRINT.body,
      fontSize: '8.5pt',
      color: INDENT_PRINT.black,
      bgcolor: INDENT_PRINT.white,
      width: '100%',
      maxWidth: 'none',
      mx: 0,
      boxSizing: 'border-box',
    }}>
      {/* ── Letterhead header ── */}
      <Box className="indent-print-no-break" sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.25,
        mb: 1,
        pb: 1,
        borderBottom: `3px solid ${INDENT_PRINT.navy}`,
        background: `linear-gradient(180deg, ${INDENT_PRINT.soft} 0%, ${INDENT_PRINT.white} 100%)`,
        px: 0.5,
        pt: 0.25,
      }}>
        {logoSrc ? (
          <Box
            component="img"
            src={logoSrc}
            alt="JBI"
            sx={{ width: 52, height: 52, objectFit: 'contain', flexShrink: 0 }}
          />
        ) : (
          <Box sx={{
            width: 52, height: 52, flexShrink: 0, borderRadius: '6px',
            bgcolor: INDENT_PRINT.navy, color: INDENT_PRINT.gold,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontFamily: INDENT_PRINT.display, fontWeight: 700, fontSize: '14pt',
          }}>
            JBI
          </Box>
        )}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{
            fontFamily: INDENT_PRINT.display, fontWeight: 700, fontSize: '13pt',
            color: INDENT_PRINT.navyDark, lineHeight: 1.15, textTransform: 'uppercase',
          }}>
            {companyName}
          </Typography>
          {address && (
            <Typography sx={{
              fontFamily: INDENT_PRINT.body, fontSize: '6.8pt', color: INDENT_PRINT.muted,
              mt: 0.25, lineHeight: 1.3,
            }}>
              {address}
            </Typography>
          )}
        </Box>
        <Box sx={{
          px: 1.25, py: 0.75, borderRadius: '4px',
          bgcolor: INDENT_PRINT.gold, color: INDENT_PRINT.navyDark,
          textAlign: 'center', flexShrink: 0,
          border: `1px solid ${alpha(INDENT_PRINT.navy, 0.15)}`,
        }}>
          <Typography sx={{
            fontFamily: INDENT_PRINT.body, fontWeight: 800, fontSize: '7pt',
            letterSpacing: '0.12em', textTransform: 'uppercase', lineHeight: 1.2,
          }}>
            Material
          </Typography>
          <Typography sx={{
            fontFamily: INDENT_PRINT.display, fontWeight: 700, fontSize: '11pt', lineHeight: 1.15,
          }}>
            INDENT
          </Typography>
        </Box>
      </Box>

      {/* ── Meta chips ── */}
      <Box className="indent-print-no-break" sx={{ display: 'flex', gap: 0.75, mb: 1.25, flexWrap: 'wrap' }}>
        {metaChip('Indent No', indent?.indent_number)}
        {metaChip('Date', formatDateDisplay(indent?.indent_date) === '—' ? '—' : formatDateDisplay(indent?.indent_date))}
        {metaChip('PI Ref', pi?.pi_number)}
        {metaChip('PO No', poNumber)}
        {metaChip('Buyer', pi?.client_name)}
      </Box>

      {/* ── Item + qty ── */}
      <Box className="indent-print-no-break" sx={{ mb: 1.25 }}>
        <Typography className="doc-heading" sx={indentSectionLabelSx}>Style / Item</Typography>
        <Box sx={{
          display: 'flex', alignItems: 'stretch', gap: 1,
          p: 0.85, borderRadius: '4px',
          bgcolor: INDENT_PRINT.softTeal,
          border: `1px solid ${alpha(INDENT_PRINT.teal, 0.35)}`,
        }}>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{
              fontFamily: INDENT_PRINT.body, fontWeight: 800, fontSize: '9pt',
              color: INDENT_PRINT.navyDark, textTransform: 'uppercase', lineHeight: 1.3,
              wordBreak: 'break-word',
            }}>
              {itemName || '—'}
            </Typography>
            <Typography sx={{
              fontFamily: INDENT_PRINT.body, fontWeight: 700, fontSize: '7.5pt',
              color: INDENT_PRINT.muted, mt: 0.35, lineHeight: 1.3, wordBreak: 'break-word',
            }}>
              Item Code: {itemCode || '—'}
            </Typography>
          </Box>
          <Box sx={{
            px: 1.25, py: 0.5, borderRadius: '4px', bgcolor: INDENT_PRINT.white,
            border: `1px solid ${alpha(INDENT_PRINT.teal, 0.4)}`,
            display: 'flex', flexDirection: 'column', justifyContent: 'center', flexShrink: 0,
          }}>
            <Typography sx={{ fontSize: '6pt', fontWeight: 700, color: INDENT_PRINT.muted, textTransform: 'uppercase' }}>
              Total Qty
            </Typography>
            <Typography sx={{
              fontFamily: INDENT_PRINT.body, fontWeight: 800, fontSize: '11pt',
              color: INDENT_PRINT.teal, fontVariantNumeric: 'tabular-nums', lineHeight: 1.15,
            }}>
              {totalQty.toLocaleString()} pcs
            </Typography>
          </Box>
        </Box>
      </Box>

      {/* ── Colour × Qty ── */}
      {colors.length > 0 && (
        <Box className="indent-print-no-break" sx={{ mb: 1.25 }}>
          <Typography className="doc-heading" sx={indentSectionLabelSx}>Colour breakdown</Typography>
          <Box component="table" className="indent-print-table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
            <Box component="tbody">
              <Box component="tr">
                <Box component="td" sx={{ ...indentThSx, width: 70 }}>Colour</Box>
                {colors.map((c) => (
                  <Box component="td" key={c} sx={{ ...indentThSx, textAlign: 'center' }}>{c}</Box>
                ))}
                <Box component="td" sx={{ ...indentThSx, textAlign: 'center', bgcolor: INDENT_PRINT.teal, borderColor: INDENT_PRINT.teal }}>Total</Box>
              </Box>
              <Box component="tr">
                <Box component="td" sx={{ ...indentCellSx, fontWeight: 800, bgcolor: INDENT_PRINT.soft }}>Qty</Box>
                {colors.map((c) => (
                  <Box component="td" key={c} sx={{ ...indentCellSx, textAlign: 'center', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                    {colorQty[c]}
                  </Box>
                ))}
                <Box component="td" sx={{
                  ...indentCellSx, textAlign: 'center', fontWeight: 800,
                  bgcolor: alpha(INDENT_PRINT.teal, 0.12), fontVariantNumeric: 'tabular-nums',
                }}>
                  {totalQty}
                </Box>
              </Box>
            </Box>
          </Box>
        </Box>
      )}

      {/* ── Fabric ── */}
      <Box sx={{ mb: 1.25 }}>
        <Typography className="doc-heading" sx={indentSectionLabelSx}>Fabric</Typography>
        <Box component="table" className="indent-print-table" sx={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
          <Box component="thead">
            <Box component="tr">
              {[
                ['Material', '30%'],
                ['Color', '18%'],
                ['GSM', '9%'],
                ['Roll W', '11%'],
                ['Cons./pc', '11%'],
                ['Unit', '8%'],
                ['Total', '13%'],
              ].map(([h, w]) => (
                <Box component="th" key={h} sx={{ ...indentThSx, width: w }}>{h}</Box>
              ))}
            </Box>
          </Box>
          <Box component="tbody">
            {fabricRows.length === 0 ? (
              <Box component="tr">
                <Box component="td" colSpan={7} sx={{ ...indentCellSx, color: INDENT_PRINT.muted, fontStyle: 'italic' }}>
                  No fabric lines
                </Box>
              </Box>
            ) : fabricRows.map((row, i) => (
              <Box component="tr" key={`f${i}`} sx={{ bgcolor: i % 2 ? INDENT_PRINT.soft : INDENT_PRINT.white }}>
                <Box component="td" sx={{ ...indentCellSx, fontWeight: 700 }}>{row.material}</Box>
                <Box component="td" sx={indentCellSx}>{row.color || '—'}</Box>
                <Box component="td" sx={indentCellSx}>{row.gsm ? `${formatBomQty(row.gsm) || row.gsm}` : '—'}</Box>
                <Box component="td" sx={indentCellSx}>{row.roll_width || '—'}</Box>
                <Box component="td" sx={{ ...indentCellSx, fontWeight: 600 }}>{formatBomQty(row.consumption_per_pc) || row.consumption_per_pc || '—'}</Box>
                <Box component="td" sx={indentCellSx}>{row.unit}</Box>
                <Box component="td" sx={{ ...indentCellSx, fontWeight: 800, color: INDENT_PRINT.navy }}>{formatBomQty(row.total_consumption) || row.total_consumption || '—'}</Box>
              </Box>
            ))}
          </Box>
        </Box>
      </Box>

      {/* ── Trims ── */}
      <Box sx={{ mb: 1.25 }}>
        <Typography className="doc-heading" sx={indentSectionLabelSx}>Trims &amp; Accessories</Typography>
        <Box component="table" className="indent-print-table" sx={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed' }}>
          <Box component="thead">
            <Box component="tr">
              {[
                ['Trim Name', '24%'],
                ['Properties', '22%'],
                ['Supplier', '18%'],
                ['Cons./pc', '13%'],
                ['Unit', '9%'],
                ['Total', '14%'],
              ].map(([h, w]) => (
                <Box component="th" key={h} sx={{ ...indentThSx, width: w }}>{h}</Box>
              ))}
            </Box>
          </Box>
          <Box component="tbody">
            {trimRows.length === 0 ? (
              <Box component="tr">
                <Box component="td" colSpan={6} sx={{ ...indentCellSx, color: INDENT_PRINT.muted, fontStyle: 'italic' }}>
                  No trim lines
                </Box>
              </Box>
            ) : trimRows.map((row, i) => {
              const parts = row.parts?.length ? row.parts : null;
              const supplierLabel = supplierLabelForTrim(row);
              const trimSchema = row.trim
                ? trimsList.find((t) => t.id === row.trim)
                : trimsList.find((t) => String(t.name || '').toLowerCase() === String(row.trim_name || '').toLowerCase());
              return (
                <Box component="tr" key={`t${i}`} sx={{ bgcolor: i % 2 ? INDENT_PRINT.soft : INDENT_PRINT.white }}>
                  <Box component="td" sx={{ ...indentCellSx, fontWeight: 700, textTransform: 'uppercase' }}>{row.trim_name}</Box>
                  <Box component="td" sx={indentCellSx}>{formatTrimVariantDisplay(row, trimSchema) || '—'}</Box>
                  <Box component="td" sx={{ ...indentCellSx, fontWeight: supplierLabel ? 700 : 400 }}>{supplierLabel || '—'}</Box>
                  <Box component="td" sx={{ ...indentCellSx, fontWeight: 600, whiteSpace: 'pre-line' }}>
                    {parts
                      ? parts.map((p) => `${(p.label || 'Part').toUpperCase()}: ${formatBomQty(p.consumption_per_pc) || p.consumption_per_pc || '—'}`).join('\n')
                      : (formatBomQty(row.consumption_per_pc) || row.consumption_per_pc || '—')}
                  </Box>
                  <Box component="td" sx={{ ...indentCellSx, whiteSpace: 'pre-line' }}>
                    {parts ? parts.map((p) => p.unit).join('\n') : row.unit}
                  </Box>
                  <Box component="td" sx={{ ...indentCellSx, fontWeight: 800, color: INDENT_PRINT.navy, whiteSpace: 'pre-line' }}>
                    {parts
                      ? parts.map((p) => `${(p.label || 'Part').toUpperCase()}: ${formatBomQty(p.total_consumption) || p.total_consumption || '—'}`).join('\n')
                      : (formatBomQty(row.total_consumption) || row.total_consumption || '—')}
                  </Box>
                </Box>
              );
            })}
          </Box>
        </Box>
      </Box>

      {/* ── Size breakdown ── */}
      {sizes.length > 0 && (
        <Box sx={{ mb: 1.25 }}>
          <Typography className="doc-heading" sx={indentSectionLabelSx}>Size details</Typography>
          <Box component="table" className="indent-print-table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
            <Box component="thead">
              <Box component="tr">
                <Box component="th" sx={{ ...indentThSx, width: '28%' }}>Color</Box>
                {sizes.map((column) => <Box component="th" key={column.key} sx={{ ...indentThSx, textAlign: 'center', whiteSpace: 'nowrap' }}>{column.label}</Box>)}
                <Box component="th" sx={{ ...indentThSx, textAlign: 'center', bgcolor: INDENT_PRINT.teal, borderColor: INDENT_PRINT.teal }}>Total</Box>
              </Box>
            </Box>
            <Box component="tbody">
              {piLines.map((line, li) => {
                if (!line.size_breakdown?.length) return null;
                const sizeMap = printedSizes.rows.find((row) => row.id === line.id)?.sizeMap || {};
                const zipper = zipperSizes[String(line.id)];
                return (
                  <React.Fragment key={line.id || li}>
                    <Box component="tr" sx={{ bgcolor: li % 2 ? INDENT_PRINT.soft : INDENT_PRINT.white }}>
                      <Box component="td" sx={{ ...indentCellSx, fontWeight: 700, borderBottom: zipper ? `1px solid ${INDENT_PRINT.border}` : `2px solid ${INDENT_PRINT.navy}` }}>{line.color}</Box>
                      {sizes.map((column) => (
                        <Box component="td" key={column.key} sx={{ ...indentCellSx, textAlign: 'center', fontVariantNumeric: 'tabular-nums', borderBottom: zipper ? `1px solid ${INDENT_PRINT.border}` : `2px solid ${INDENT_PRINT.navy}` }}>
                          {sizeMap[column.key] || ''}
                        </Box>
                      ))}
                      <Box component="td" sx={{ ...indentCellSx, textAlign: 'center', fontWeight: 800, fontVariantNumeric: 'tabular-nums', borderBottom: zipper ? `1px solid ${INDENT_PRINT.border}` : `2px solid ${INDENT_PRINT.navy}` }}>
                        {line.quantity_pcs}
                      </Box>
                    </Box>
                    {zipper && (
                      <Box component="tr" sx={{ bgcolor: li % 2 ? INDENT_PRINT.soft : INDENT_PRINT.white }}>
                        <Box component="td" sx={{ ...indentCellSx, fontWeight: 800, color: INDENT_PRINT.muted, borderBottom: `2px solid ${INDENT_PRINT.navy}` }}>
                          Zipper · {zipperUnitLabel(zipperUnitOf(zipper))}
                        </Box>
                        {sizes.map((column) => (
                          <Box component="td" key={column.key} sx={{ ...indentCellSx, textAlign: 'center', fontWeight: 700, fontVariantNumeric: 'tabular-nums', borderBottom: `2px solid ${INDENT_PRINT.navy}` }}>
                            {zipperLengthForColumn(zipper, column)}
                          </Box>
                        ))}
                        <Box component="td" sx={{ ...indentCellSx, borderBottom: `2px solid ${INDENT_PRINT.navy}` }} />
                      </Box>
                    )}
                  </React.Fragment>
                );
              })}
            </Box>
          </Box>
        </Box>
      )}

      {/* ── Notes (space for handwritten notes too) ── */}
      <Box className="indent-print-no-break" sx={{ mb: 1.5 }}>
        <Typography className="doc-heading" sx={indentSectionLabelSx}>Notes</Typography>
        <Box sx={{
          minHeight: 48,
          px: 1, py: 0.75,
          borderRadius: '4px',
          border: `1px dashed ${INDENT_PRINT.border}`,
          bgcolor: INDENT_PRINT.soft,
        }}>
          <Typography sx={{
            fontFamily: INDENT_PRINT.body, fontSize: '8pt', color: INDENT_PRINT.black,
            whiteSpace: 'pre-wrap', lineHeight: 1.4, minHeight: 36,
          }}>
            {indent?.notes || ''}
          </Typography>
        </Box>
      </Box>

      {/* ── Sign-off with signature padding ── */}
      <Box className="indent-print-no-break" sx={{
        display: 'flex',
        justifyContent: 'space-between',
        gap: 1.5,
        mt: 2.5,
        pt: 1.25,
        borderTop: `2px solid ${INDENT_PRINT.navy}`,
      }}>
        {[
          ['Prepared By', indent?.prepared_by],
          ['Received By', indent?.received_by],
          ['Approved By', indent?.approved_by],
        ].map(([label, val]) => (
          <Box key={label} sx={{
            flex: 1,
            textAlign: 'center',
            px: 0.75,
            pb: 0.5,
            borderRadius: '4px',
            border: `1px solid ${INDENT_PRINT.border}`,
            bgcolor: INDENT_PRINT.white,
          }}>
            {/* Signature / stamp space */}
            <Box sx={{
              height: 120,
              mb: 0.5,
              borderBottom: `1px solid ${INDENT_PRINT.border}`,
              bgcolor: alpha(INDENT_PRINT.navy, 0.02),
            }} />
            <Typography sx={{
              fontFamily: INDENT_PRINT.body, fontWeight: 800, fontSize: '7.5pt',
              color: INDENT_PRINT.navy, textTransform: 'uppercase', letterSpacing: '0.04em',
            }}>
              {label}
            </Typography>
            <Typography sx={{
              fontFamily: INDENT_PRINT.body, fontSize: '8pt', fontWeight: 700,
              color: INDENT_PRINT.black, mt: 0.25, minHeight: '1.2em',
            }}>
              {val || ' '}
            </Typography>
          </Box>
        ))}
      </Box>

      {/* ── Document footer ── */}
      <Box className="indent-print-no-break" sx={{
        mt: 1.75,
        pt: 0.85,
        borderTop: `1px solid ${INDENT_PRINT.border}`,
        display: 'flex',
        justifyContent: 'space-between',
        gap: 1.5,
        alignItems: 'flex-start',
      }}>
        <Box sx={{ minWidth: 0, flex: 1 }}>
          <Typography sx={{
            fontFamily: INDENT_PRINT.display, fontWeight: 700, fontSize: '8pt',
            color: INDENT_PRINT.navyDark, lineHeight: 1.3,
          }}>
            {companyName}
          </Typography>
          {contact && (
            <Typography sx={{ fontFamily: INDENT_PRINT.body, fontSize: '6.8pt', color: INDENT_PRINT.muted, mt: 0.2, lineHeight: 1.35 }}>
              {contact}
            </Typography>
          )}
          {company?.pdf_footer_note && (
            <Typography sx={{
              fontFamily: INDENT_PRINT.body, fontSize: '6.5pt', color: INDENT_PRINT.muted,
              mt: 0.35, whiteSpace: 'pre-line', lineHeight: 1.35,
            }}>
              {company.pdf_footer_note}
            </Typography>
          )}
        </Box>
        <Typography sx={{
          fontFamily: INDENT_PRINT.body, fontSize: '7pt', fontWeight: 700,
          color: INDENT_PRINT.navy, textAlign: 'right', flexShrink: 0, lineHeight: 1.35,
        }}>
          {[
            indent?.indent_number && `Indent: ${indent.indent_number}`,
            pi?.pi_number && `PI: ${pi.pi_number}`,
          ].filter(Boolean).join('\n') || 'Material Indent'}
        </Typography>
      </Box>
    </Box>
  );
}

const asApiList = (data) => (Array.isArray(data) ? data : data?.results || []);

const piFromIndentData = (data) => {
  if (data?.pi_detail) {
    return { ...data.pi_detail, lines: data.pi_detail.lines || data.pi_lines || [] };
  }
  return {
    id: data.pi,
    pi_number: data.pi_number,
    client_name: data.pi_client_name || '',
    buyer_po_number: data.buyer_po_number || data.pi_buyer_po_number || '',
    lines: data.pi_lines || [],
  };
};

const loadIndentTrims = async () => {
  try {
    const res = await ordersAPI.getIndentTrimsLibrary();
    return asApiList(res.data);
  } catch {
    const res = await ordersAPI.getTrimsMaster();
    return asApiList(res.data);
  }
};

const loadIndentPiContext = async (piId) => {
  try {
    const res = await ordersAPI.getIndentPiContext(piId);
    return res.data;
  } catch {
    const res = await ordersAPI.getPI(piId);
    return res.data;
  }
};

const loadIndentPiOptions = async () => {
  try {
    const res = await ordersAPI.getIndentPiOptions();
    return asApiList(res.data);
  } catch {
    const res = await ordersAPI.getPIs({ page_size: 200 });
    return asApiList(res.data);
  }
};

// ── Main Editor Page ──────────────────────────────────────────────────────────
const INDENT_FIELD_LABELS = {
  indent_number: 'Indent number',
  indent_date: 'Indent date',
  pi: 'Proforma invoice',
  selected_pi_line_ids: 'PI lines',
  fabric_lines: 'Fabric',
  trim_lines: 'Trims',
  zipper_sizes: 'Zipper size',
  notes: 'Notes',
  status: 'Status',
  prepared_by: 'Prepared by',
  received_by: 'Received by',
  approved_by: 'Approved by',
};

const plainApiText = (raw) => {
  if (typeof raw === 'string') return raw.trim();
  if (Array.isArray(raw)) return raw.filter((part) => typeof part === 'string').join(' ').trim();
  return '';
};

const friendlyIndentMessage = (key, text) => {
  const label = INDENT_FIELD_LABELS[key] || String(key || '').replace(/_/g, ' ');
  if (key === 'indent_date' && /format|valid/i.test(text || '')) return 'Enter the indent date as DD/MM/YYYY.';
  if ((key === 'detail' || key === 'non_field_errors') && /server error/i.test(text || '')) {
    return 'The indent could not be saved. Check the details and try again.';
  }
  if (!text) return '';
  if (!key || key === 'detail' || key === 'non_field_errors') return text;
  return `${label}: ${text}`;
};

const describeIndentError = (data) => {
  const fields = {};
  const lines = [];
  const walk = (value, key) => {
    const text = plainApiText(value);
    if (text) {
      const message = friendlyIndentMessage(key, text);
      if (message) {
        if (key && INDENT_FIELD_LABELS[key] && !fields[key]) fields[key] = message;
        lines.push(message);
      }
      return;
    }
    if (Array.isArray(value)) {
      const section = INDENT_FIELD_LABELS[key] || String(key || '').replace(/_/g, ' ');
      value.forEach((item, index) => {
        if (!item || typeof item !== 'object') return;
        const nested = describeIndentError(item);
        nested.lines.forEach((line) => lines.push(section ? `${section}, row ${index + 1}: ${line}` : line));
      });
      return;
    }
    if (value && typeof value === 'object') {
      Object.entries(value).forEach(([childKey, child]) => walk(child, childKey));
    }
  };
  if (data == null || data === '') return { fields, message: 'The indent could not be saved.' };
  if (typeof data === 'string') return { fields, message: friendlyIndentMessage('detail', data) || 'The indent could not be saved.' };
  if (typeof data !== 'object') return { fields, message: 'The indent could not be saved.' };
  walk(data, '');
  return { fields, message: lines.filter(Boolean).join('\n') || 'The indent could not be saved.' };
};

export default function IndentEditorPage() {
  const navigate    = useNavigate();
  const location    = useLocation();
  const { user }    = useAuth();
  const canManageTrimsLibrary = hasModuleAccess(user, 'trims');
  const { id }      = useParams();
  const [searchParams] = useSearchParams();
  const isNew       = id === 'new';
  const piIdFromUrl = searchParams.get('piId');

  const [loading,  setLoading]  = useState(true);
  const [saving,   setSaving]   = useState(false);
  const [pi,       setPi]       = useState(null);
  const [company,  setCompany]  = useState(null);
  const [piList,   setPiList]   = useState([]);
  const [trimsList, setTrimsList] = useState([]);
  const [suppliers, setSuppliers] = useState([]);

  // Form state
  const [indent,       setIndent]      = useState(null);
  const [indentNumber, setIndentNumber] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [indentDate,   setIndentDate]  = useState(new Date().toISOString().split('T')[0]);
  const [status,       setStatus]      = useState('DRAFT');
  const [preparedBy,   setPreparedBy]  = useState('');
  const [receivedBy,   setReceivedBy]  = useState('');
  const [approvedBy,   setApprovedBy]  = useState('');
  const [notes,        setNotes]       = useState('');
  const [fabricLines,  setFabricLines] = useState([emptyFabric()]);
  const [trimLines,    setTrimLines]   = useState([emptyTrim()]);
  const [selectedLineIds, setSelectedLineIds] = useState([]);
  const [autoFilled,   setAutoFilled]  = useState(false);
  const [trimPrefillNote, setTrimPrefillNote] = useState('');
  const trimsEditedRef = useRef(false);
  const indentNumberTouched = useRef(false);
  const trimPrefillSeq = useRef(0);
  const [trimModalOpen, setTrimModalOpen] = useState(false);
  const [trimModalTargetRow, setTrimModalTargetRow] = useState(null);
  const [trimModalInitialName, setTrimModalInitialName] = useState('');
  const [sizeBreakdownOpen, setSizeBreakdownOpen] = useState(true);
  const [zipperSizes, setZipperSizes] = useState({});
  const [saveNotice, setSaveNotice] = useState('');
  const [addPropRow, setAddPropRow] = useState(null);
  const [newPropName, setNewPropName] = useState('');
  const [newPropUnit, setNewPropUnit] = useState('');
  const [addingProp, setAddingProp] = useState(false);

  const draft = useMemo(() => ({
    indentNumber,
    indentDate,
    status,
    preparedBy,
    receivedBy,
    approvedBy,
    notes,
    selectedLineIds,
    fabricLines,
    trimLines,
    zipperSizes,
    piId: pi?.id ?? null,
  }), [
    indentNumber, indentDate, status, preparedBy, receivedBy, approvedBy, notes,
    selectedLineIds, fabricLines, trimLines, zipperSizes, pi?.id,
  ]);
  const { markSaved } = useUnsavedDraft(draft);
  useMarkSavedWhenReady(markSaved, { ready: !loading, loadKey: id });

  const resetBomFormState = () => {
    setFabricLines([emptyFabric()]);
    setTrimLines([emptyTrim()]);
    setPreparedBy('');
    setReceivedBy('');
    setApprovedBy('');
    setNotes('');
    setZipperSizes({});
    setAutoFilled(false);
    setTrimPrefillNote('');
    trimsEditedRef.current = false;
  };

  const markTrimsEdited = () => {
    trimsEditedRef.current = true;
  };

  const resetNewIndentForm = () => {
    resetBomFormState();
    setPi(null);
    setSelectedLineIds([]);
    setIndent(null);
    setIndentDate(new Date().toISOString().split('T')[0]);
    setStatus('DRAFT');
  };

  const activeLines = useMemo(() => {
    if (!pi?.lines || !selectedLineIds.length) return [];
    return pi.lines.filter((l) => selectedLineIds.includes(l.id));
  }, [pi, selectedLineIds]);

  const selectedPiLines = useMemo(() => {
    if (!pi?.lines || !selectedLineIds.length) return [];
    return pi.lines.filter((l) => selectedLineIds.includes(l.id));
  }, [pi, selectedLineIds]);

  const colorQty = useMemo(() => buildColorQty(activeLines), [activeLines]);
  const totalQty = useMemo(() => Object.values(colorQty).reduce((s, v) => s + v, 0), [colorQty]);
  const selectedItemName = useMemo(() => {
    const names = [...new Set(selectedPiLines.map((l) => (l.item_name || '').trim()).filter(Boolean))];
    const keys = [...new Set(names.map(itemNameKey).filter(Boolean))];
    return keys.length === 1 ? names[0] : '';
  }, [selectedPiLines]);

  // '' = nothing selected, null = several item names, otherwise the one item name.
  const trimPrefillKey = !selectedPiLines.length ? '' : (selectedItemName || null);

  const sizeTable = useMemo(() => buildSizeTable(selectedPiLines), [selectedPiLines]);
  const sizeBreakdownSummary = useMemo(() => {
    if (!sizeTable.rows.length) return '';
    const totalPcs = sizeTable.rows.reduce((sum, row) => sum + row.total, 0);
    const lineLabel = `${sizeTable.rows.length} line${sizeTable.rows.length !== 1 ? 's' : ''}`;
    const sizeLabel = `${sizeTable.sizes.length} size${sizeTable.sizes.length !== 1 ? 's' : ''}`;
    return `${lineLabel} · ${sizeLabel} · ${totalPcs.toLocaleString()} pcs`;
  }, [sizeTable]);
  const piColorOptions = useMemo(() => Object.keys(colorQty), [colorQty]);
  const piSizeOptions = useMemo(() => {
    const sizes = new Set();
    activeLines.forEach((line) => {
      (line.size_breakdown || []).forEach(({ size }) => {
        const normalizedSize = normalizeGarmentSize(size);
        if (normalizedSize) sizes.add(normalizedSize);
      });
    });
    return sortGarmentSizes(sizes);
  }, [activeLines]);
  const fabricCompositionOptions = useMemo(
    () => collectFabricCompositionOptions(pi?.lines, fabricLines),
    [pi, fabricLines],
  );

  const getTrimMaster = (row) => (row.trim ? trimsList.find((t) => t.id === row.trim) : null);

  /** Master properties + any keys already on the row (supports custom types added on indent). */
  const getTrimSchema = (row) => {
    const byName = new Map();
    (getTrimMaster(row)?.properties || []).forEach((p) => {
      if (p?.name) byName.set(String(p.name).trim().toLowerCase(), { name: p.name, unit: p.unit || '' });
    });
    (row.extra_properties || []).forEach((p) => {
      if (p?.name) byName.set(String(p.name).trim().toLowerCase(), { name: p.name, unit: p.unit || '' });
    });
    Object.keys(row.property_values || {}).forEach((name) => {
      const key = String(name || '').trim().toLowerCase();
      if (key && !byName.has(key)) byName.set(key, { name, unit: '' });
    });
    return [...byName.values()];
  };

  const openAddProperty = (rowIndex) => {
    setAddPropRow(rowIndex);
    setNewPropName('');
    setNewPropUnit('');
  };

  const cancelAddProperty = () => {
    setAddPropRow(null);
    setNewPropName('');
    setNewPropUnit('');
  };

  const commitAddProperty = async (rowIndex) => {
    markTrimsEdited();
    const name = normalizeTrimPropertyName(newPropName);
    if (!name) {
      alert('Enter a property type name (e.g. Width, Pantone).');
      return;
    }
    const unit = isNumericTrimProperty(name) ? '' : String(newPropUnit || '').trim();
    const row = trimLines[rowIndex];
    if (!row) return;
    const schema = getTrimSchema(row);
    if (schema.some((p) => String(p.name).toLowerCase() === name.toLowerCase())) {
      alert(`Property “${name}” already exists on this trim.`);
      return;
    }

    setAddingProp(true);
    try {
      const master = getTrimMaster(row);
      if (master && canManageTrimsLibrary) {
        const nextProps = [...(master.properties || []), { name, unit }];
        const res = await ordersAPI.updateTrim(master.id, { properties: nextProps });
        setTrimsList((prev) => prev.map((t) => (t.id === master.id ? res.data : t)));
      }
      setTrimLines((prev) => {
        const next = [...prev];
        const cur = next[rowIndex];
        const extra = [...(cur.extra_properties || [])];
        if (!master || !canManageTrimsLibrary) {
          extra.push({ name, unit });
        }
        next[rowIndex] = {
          ...cur,
          extra_properties: extra,
          property_values: { ...(cur.property_values || {}), [name]: '' },
        };
        return next;
      });
      cancelAddProperty();
    } catch (e) {
      const described = describeIndentError(e.response?.data);
      alert(described.message === 'The indent could not be saved.'
        ? 'Could not add that property. Try again.'
        : described.message);
    } finally {
      setAddingProp(false);
    }
  };

  useEffect(() => {
    if (location.state?.saveMessage) {
      setSaveNotice(location.state.saveMessage);
      navigate(location.pathname + location.search, { replace: true, state: {} });
    }
  }, [location.pathname, location.search, location.state, navigate]);

  // Load suppliers for per-trim-line picker
  useEffect(() => {
    (async () => {
      try {
        const res = await suppliersAPI.getAll({ is_active: true, page_size: 500 });
        setSuppliers(asApiList(res.data));
      } catch (err) {
        console.error('Failed to load suppliers:', err);
      }
    })();
  }, []);

  // Company letterhead (logo + footer) for indent print
  useEffect(() => {
    (async () => {
      try {
        const res = await companyAPI.getProfile();
        setCompany(res.data);
      } catch (err) {
        console.error('Failed to load company profile:', err);
      }
    })();
  }, []);

  // Browser uses document.title as the default PDF / print save name.
  const defaultDocTitleRef = useRef(document.title);
  useEffect(() => {
    const setPrintTitle = () => {
      const name = String(indentNumber || '').trim();
      document.title = name || ' ';
    };
    const restoreTitle = () => {
      document.title = defaultDocTitleRef.current;
    };
    window.addEventListener('beforeprint', setPrintTitle);
    window.addEventListener('afterprint', restoreTitle);
    return () => {
      window.removeEventListener('beforeprint', setPrintTitle);
      window.removeEventListener('afterprint', restoreTitle);
      restoreTitle();
    };
  }, [indentNumber]);

  const handlePrint = () => {
    const name = String(indentNumber || '').trim();
    if (name) document.title = name;
    window.print();
  };

  // Recalculate totals when selected PI lines / qty change — never overwrite manual/saved totals.
  useEffect(() => {
    setFabricLines((prev) => prev.map((row) => {
      if (row.total_manual || !row.consumption_per_pc) return row;
      const nextTotal = fabricRowTotal(row, colorQty, totalQty);
      if (String(row.total_consumption) === String(nextTotal)) return row;
      return { ...row, total_consumption: nextTotal };
    }));
    setTrimLines((prev) => prev.map((row) => {
      if (row.total_manual) return row;
      if (hasTrimParts(row)) {
        const parts = row.parts.map((p) => {
          if (p.total_manual || !p.consumption_per_pc) return p;
          return { ...p, total_consumption: trimPartTotal(row, p, activeLines, colorQty, totalQty) };
        });
        return { ...row, parts, ...sumTrimParts(parts) };
      }
      if (!row.consumption_per_pc) return row;
      const nextTotal = trimRowTotal(row, activeLines, colorQty, totalQty);
      if (String(row.total_consumption) === String(nextTotal)) return row;
      return { ...row, total_consumption: nextTotal };
    }));
  }, [colorQty, totalQty, activeLines]);

  // ── Load on mount ──────────────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        if (isNew) {
          indentNumberTouched.current = false;
          resetNewIndentForm();
          const [trims, piArr] = await Promise.all([loadIndentTrims(), loadIndentPiOptions()]);
          if (cancelled) return;
          setTrimsList(trims);
          setPiList(piArr);

          if (piIdFromUrl) {
            const piData = await loadIndentPiContext(piIdFromUrl);
            if (cancelled) return;
            setPi(piData);
            setSelectedLineIds([]);
          }
          const numRes = await ordersAPI.getNextIndentNumber();
          if (cancelled) return;
          const next = numRes.data?.indent_number || '';
          setIndentNumber(next);
          if (!next) {
            setFieldErrors({ indent_number: 'The next indent number could not be loaded. Refresh the page and try again.' });
          }
        } else {
          const res = await ordersAPI.getIndent(id);
          const data = res.data;
          setIndent(data);
          setIndentNumber(data.indent_number);
          setIndentDate(data.indent_date);
          setStatus(data.status);
          setPreparedBy(data.prepared_by || '');
          setReceivedBy(data.received_by || '');
          setApprovedBy(data.approved_by || '');
          setNotes(data.notes || '');
          setZipperSizes(zipperSizesFromApi(data.zipper_sizes));
          setFabricLines(
            data.fabric_lines?.length
              ? data.fabric_lines.map((r) => enrichFabricRowGsm({
                ...emptyFabric(),
                ...r,
                consumption_per_pc: r.consumption_per_pc != null && r.consumption_per_pc !== ''
                  ? formatBomQty(r.consumption_per_pc)
                  : '',
                total_consumption: r.total_consumption != null && r.total_consumption !== ''
                  ? formatBomQty(r.total_consumption)
                  : '',
                total_manual: true,
              }))
              : [emptyFabric()],
          );
          setTrimLines(
            data.trim_lines?.length
              ? sortIndentTrimLines(data.trim_lines.map(mapApiTrimLine))
              : [emptyTrim()],
          );
          trimsEditedRef.current = (data.trim_lines || []).some((r) => (r.trim_name || '').trim());
          setSelectedLineIds(data.selected_pi_line_ids?.length ? data.selected_pi_line_ids : []);

          const piData = piFromIndentData(data);
          setPi(piData);
          if (!data.selected_pi_line_ids?.length) {
            setSelectedLineIds((piData.lines || []).map((l) => l.id));
          }

          const libraryTrims = await loadIndentTrims();
          const linked = data.linked_trims || [];
          const merged = [...libraryTrims];
          linked.forEach((t) => {
            if (!merged.some((m) => m.id === t.id)) merged.push(t);
          });
          setTrimsList(merged);
        }
      } catch (e) {
        console.error(e);
        if (!cancelled && isNew) {
          setFieldErrors({ indent_number: 'The next indent number could not be loaded. Refresh the page and try again.' });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id, isNew, piIdFromUrl]); // eslint-disable-line

  useEffect(() => {
    if (!isNew) return undefined;
    const refreshNextNumber = () => {
      if (document.visibilityState === 'hidden' || indentNumberTouched.current) return;
      ordersAPI.getNextIndentNumber()
        .then((res) => {
          const next = res.data?.indent_number;
          if (next && !indentNumberTouched.current) setIndentNumber(next);
        })
        .catch(() => {});
    };
    window.addEventListener('focus', refreshNextNumber);
    document.addEventListener('visibilitychange', refreshNextNumber);
    return () => {
      window.removeEventListener('focus', refreshNextNumber);
      document.removeEventListener('visibilitychange', refreshNextNumber);
    };
  }, [isNew]);

  const tryAutoFillForLines = async (lines) => {
    if (!lines?.length) return;
    const names = [...new Set(lines.map((l) => l.item_name))];
    for (const name of names) {
      try {
        const res = await ordersAPI.getIndentTemplate(name);
        if (res.data) {
          const tmpl = res.data;
          if (tmpl.fabric_lines?.length) {
            setFabricLines(tmpl.fabric_lines.map((r) => enrichFabricRowGsm({ ...emptyFabric(), ...r })));
          }
          if (tmpl.trim_lines?.length) {
            setTrimLines(sortIndentTrimLines(tmpl.trim_lines.map(mapApiTrimLine)));
          }
          setAutoFilled(true);
          break;
        }
      } catch (_) { /* no template */ }
    }
  };

  const loadItemTemplate = async () => {
    if (!activeLines.length) return;
    await tryAutoFillForLines(activeLines);
    trimsEditedRef.current = true;
  };

  useEffect(() => {
    if (loading) return undefined;
    if (trimsEditedRef.current) return undefined;
    if (trimPrefillKey === null) return undefined;
    if (!trimPrefillKey) {
      setTrimLines([emptyTrim()]);
      setTrimPrefillNote('');
      setAutoFilled(false);
      return undefined;
    }

    const requestId = ++trimPrefillSeq.current;
    const itemName = trimPrefillKey;
    (async () => {
      try {
        const res = await ordersAPI.getIndentTrimPrefill(itemName, isNew ? undefined : id);
        if (requestId !== trimPrefillSeq.current || trimsEditedRef.current) return;
        const data = res.data || {};
        const lines = data.trim_lines || [];
        if (!data.found || !lines.length) {
          setTrimLines([emptyTrim()]);
          setTrimPrefillNote('');
          setAutoFilled(false);
          return;
        }
        setTrimLines(sortIndentTrimLines(lines.map(mapPrefillTrimLine)));
        const sourceName = data.source_item_name && data.source_item_name !== itemName
          ? `${data.source_item_name} · `
          : '';
        const when = data.source_indent_date ? formatDateDisplay(data.source_indent_date) : '';
        setTrimPrefillNote(
          `Trims filled from ${data.source_indent_number || 'an earlier indent'}`
          + (when ? ` (${when})` : '')
          + ` · ${sourceName}${itemName}`,
        );
        setAutoFilled(true);
      } catch (e) {
        if (requestId !== trimPrefillSeq.current) return;
        console.error(e);
      }
    })();
    return undefined;
  }, [trimPrefillKey, loading, isNew, id]);

  const loadFullPi = async (piSummary) => {
    if (!piSummary?.id) return null;
    return loadIndentPiContext(piSummary.id);
  };

  const handlePiSelect = async (piSummary) => {
    resetBomFormState();
    if (!piSummary) {
      setPi(null);
      setSelectedLineIds([]);
      return;
    }
    const piData = await loadFullPi(piSummary);
    setPi(piData);
    setSelectedLineIds([]);
  };

  const toggleLine = (lineId) => {
    setSelectedLineIds((prev) =>
      prev.includes(lineId) ? prev.filter((id) => id !== lineId) : [...prev, lineId],
    );
  };

  const selectAllLines = () => setSelectedLineIds((pi?.lines || []).map((l) => l.id));
  const clearAllLines = () => setSelectedLineIds([]);

  // ── Fabric row helpers ─────────────────────────────────────────────────────
  const setFabricField = (i, field, value) => {
    setFabricLines((prev) => {
      const next = [...prev];
      const updated = { ...next[i], [field]: value };
      if (field === 'material') {
        const gsmFromComposition = extractGsmFromFabricComposition(value);
        if (gsmFromComposition) updated.gsm = gsmFromComposition;
      }
      if (field === 'total_consumption') {
        updated.total_manual = true;
        next[i] = updated;
      } else if (field === 'remarks' || field === 'material' || field === 'unit' || field === 'gsm' || field === 'roll_width') {
        next[i] = updated;
      } else {
        // consumption / color — resume auto total
        updated.total_manual = false;
        updated.total_consumption = fabricRowTotal(updated, colorQty, totalQty);
        next[i] = updated;
      }
      return next;
    });
  };

  const addFabricRow = () => setFabricLines((p) => [...p, emptyFabric()]);
  const insertFabricRowAfter = (i) => setFabricLines((p) => [...p.slice(0, i + 1), emptyFabric(), ...p.slice(i + 1)]);
  const removeFabricRow = (i) => setFabricLines((p) => p.filter((_, idx) => idx !== i));

  // ── Trim row helpers ───────────────────────────────────────────────────────
  const setTrimField = (i, field, value) => {
    markTrimsEdited();
    setTrimLines((prev) => {
      const next = [...prev];
      const nextValue = field === 'size_variant' ? normalizeGarmentSize(value) : value;
      let updated = { ...next[i], [field]: nextValue };
      if (field === 'total_consumption') {
        updated.total_manual = true;
      } else if (field === 'consumption_per_pc' || field === 'color_variant' || field === 'size_variant') {
        updated.total_manual = false;
        if (hasTrimParts(updated)) {
          const parts = updated.parts.map((p) => ({
            ...p,
            total_manual: false,
            total_consumption: trimPartTotal(updated, p, activeLines, colorQty, totalQty),
          }));
          updated = { ...updated, parts, ...sumTrimParts(parts) };
        } else {
          updated.total_consumption = trimRowTotal(updated, activeLines, colorQty, totalQty);
        }
      }
      next[i] = updated;
      return next;
    });
  };

  const addTrimRow = () => { markTrimsEdited(); setTrimLines((p) => [...p, emptyTrim()]); };
  const insertTrimRowAfter = (i) => { markTrimsEdited(); setTrimLines((p) => [...p.slice(0, i + 1), emptyTrim(), ...p.slice(i + 1)]); };
  const removeTrimRow = (i) => { markTrimsEdited(); setTrimLines((p) => p.filter((_, idx) => idx !== i)); };

  /** Toggle multi-part consumption (e.g. Velcro Hook & Loop) for a trim row. */
  const toggleTrimParts = (i, enabled) => {
    markTrimsEdited();
    setTrimLines((prev) => {
      const next = [...prev];
      const row = next[i];
      if (enabled) {
        const parts = [emptyTrimPart('Hook'), emptyTrimPart('Loop')];
        next[i] = { ...row, parts, ...sumTrimParts(parts) };
      } else {
        next[i] = { ...row, parts: [] };
      }
      return next;
    });
  };

  const addTrimPart = (i) => {
    markTrimsEdited();
    setTrimLines((prev) => {
      const next = [...prev];
      const row = next[i];
      const parts = [...(row.parts || []), emptyTrimPart(`Part ${row.parts.length + 1}`)];
      next[i] = { ...row, parts, ...sumTrimParts(parts) };
      return next;
    });
  };

  const removeTrimPart = (i, partIdx) => {
    markTrimsEdited();
    setTrimLines((prev) => {
      const next = [...prev];
      const row = next[i];
      const parts = row.parts.filter((_, pIdx) => pIdx !== partIdx);
      next[i] = { ...row, parts, ...sumTrimParts(parts) };
      return next;
    });
  };

  const setTrimPartField = (i, partIdx, field, value) => {
    markTrimsEdited();
    setTrimLines((prev) => {
      const next = [...prev];
      const row = next[i];
      const parts = row.parts.map((p, pIdx) => {
        if (pIdx !== partIdx) return p;
        const updatedPart = { ...p, [field]: value };
        if (field === 'total_consumption') {
          updatedPart.total_manual = true;
        } else if (field === 'consumption_per_pc') {
          updatedPart.total_manual = false;
          updatedPart.total_consumption = trimPartTotal(row, updatedPart, activeLines, colorQty, totalQty);
        }
        return updatedPart;
      });
      const summed = { ...row, parts, ...sumTrimParts(parts) };
      // Row total is derived from parts when Cons./pc or part Total changes.
      if (field === 'consumption_per_pc' || field === 'total_consumption') {
        summed.total_manual = true;
      }
      next[i] = summed;
      return next;
    });
  };

  const selectTrimFromLibrary = (i, trim) => {
    markTrimsEdited();
    setTrimLines((prev) => {
      const next = [...prev];
      let row = {
        ...next[i],
        trim: trim?.id || null,
        trim_name: trim?.name || '',
        category: trim?.category || '',
        unit: trim?.default_unit || 'PCS',
        total_unit: trim?.default_unit || 'PCS',
        property_values: initPropertyValues(trim?.properties),
        color_variant: '',
        size_variant: '',
      };
      if (row.consumption_per_pc) {
        row.total_consumption = trimRowTotal(row, activeLines, colorQty, totalQty);
      }
      next[i] = row;
      return next;
    });
  };

  const setTrimPropertyValue = (i, propName, value) => {
    markTrimsEdited();
    setTrimLines((prev) => {
      const next = [...prev];
      const nextValue = isGarmentSizeTrimProperty(propName) ? normalizeGarmentSize(value) : value;
      let row = { ...next[i], property_values: { ...(next[i].property_values || {}), [propName]: nextValue } };
      // Color / garment size change the qty basis — resume auto total. Other props keep a manual total.
      const qtyBasisChanged = /^colou?r$/i.test(String(propName).trim()) || isGarmentSizeTrimProperty(propName);
      if (qtyBasisChanged || !row.total_manual) {
        row.total_manual = false;
        if (hasTrimParts(row)) {
          const parts = row.parts.map((p) => ({
            ...p,
            total_manual: false,
            total_consumption: trimPartTotal(row, p, activeLines, colorQty, totalQty),
          }));
          row = { ...row, parts, ...sumTrimParts(parts) };
        } else {
          row.total_consumption = trimRowTotal(row, activeLines, colorQty, totalQty);
        }
      }
      next[i] = row;
      return next;
    });
  };

  const openTrimModal = (rowIndex = null, initialName = '') => {
    setTrimModalTargetRow(rowIndex);
    setTrimModalInitialName(initialName || '');
    setTrimModalOpen(true);
  };

  const handleTrimCreated = (newTrim) => {
    markTrimsEdited();
    setTrimsList((prev) => [...prev, newTrim].sort((a, b) => a.name.localeCompare(b.name)));
    if (trimModalTargetRow != null) {
      selectTrimFromLibrary(trimModalTargetRow, newTrim);
    } else {
      setTrimLines((prev) => {
        const entry = {
          ...emptyTrim(),
          trim: newTrim.id,
          trim_name: newTrim.name,
          category: newTrim.category || '',
          unit: newTrim.default_unit || 'PCS',
          total_unit: newTrim.default_unit || 'PCS',
          property_values: initPropertyValues(newTrim.properties),
        };
        const blankIdx = prev.findIndex((r) => !r.trim_name.trim());
        if (blankIdx >= 0) {
          const next = [...prev];
          next[blankIdx] = entry;
          return next;
        }
        return [...prev, entry];
      });
    }
    setTrimModalTargetRow(null);
    setTrimModalInitialName('');
  };

  // ── Save ───────────────────────────────────────────────────────────────────
  const handleSave = async (nextStatus) => {
    if (!pi) { alert('Please select a PI first.'); return; }
    if (!selectedLineIds.length) { alert('Select at least one PI line item.'); return; }
    let number = String(indentNumber).trim();
    if (isNew && !number) {
      try {
        const numRes = await ordersAPI.getNextIndentNumber();
        number = numRes.data?.indent_number || '';
        if (number) setIndentNumber(number);
      } catch {
        number = '';
      }
    }
    if (!number) { alert('Indent number is required.'); return; }

    setSaving(true);
    setFieldErrors({});
    try {
      const orderedTrimLines = sortIndentTrimLines(
        trimLines.filter((r) => r.trim_name.trim()),
      );
      // Carton Box is a normal trim with user-defined properties — clear legacy indent carton fields.
      const payload = {
        pi: pi.id,
        selected_pi_line_ids: selectedLineIds,
        indent_number: number,
        indent_date: indentDate,
        status: nextStatus || status,
        pcs_per_carton: 0,
        carton_ply: '',
        carton_dimensions: '',
        carton_dimensions_unit: 'CMS',
        carton_boxes: [],
        prepared_by: preparedBy,
        received_by: receivedBy,
        approved_by: approvedBy,
        notes,
        include_zipper_size: sizeTable.rows.some((row) => lineHasZipper(zipperSizes, row.id)),
        zipper_sizes: Object.fromEntries(
          sizeTable.rows
            .filter((row) => lineHasZipper(zipperSizes, row.id))
            .map((row) => {
              const current = zipperSizes[String(row.id)] || {};
              const cleaned = { unit: zipperUnitOf(current) };
              sizeTable.sizes.forEach((column) => {
                const value = cleanZipperLength(current[column.key] || zipperLengthForColumn(current, column) || '');
                if (value) cleaned[column.key] = value;
              });
              return [String(row.id), cleaned];
            }),
        ),
        fabric_lines: fabricLines.filter((r) => r.material.trim()).map(serializeFabricLine),
        trim_lines: orderedTrimLines.map(serializeTrimLine),
      };

      let res;
      const savedStatus = nextStatus || status;
      const successMessage = savedStatus === 'CONFIRMED'
        ? `Indent ${number} confirmed and saved.`
        : isNew
          ? `Indent ${number} created successfully.`
          : `Indent ${number} saved successfully.`;

      if (isNew) {
        res = await ordersAPI.createIndent(payload);
        markSaved(draft);
        navigate(`/indents/${res.data.id}`, {
          replace: true,
          state: { saveMessage: successMessage },
        });
      } else {
        res = await ordersAPI.updateIndent(id, payload);
        setIndent(res.data);
        setStatus(res.data.status);
        setZipperSizes(zipperSizesFromApi(res.data.zipper_sizes));
        if (res.data.trim_lines?.length) {
          setTrimLines(sortIndentTrimLines(res.data.trim_lines.map(mapApiTrimLine)));
        } else {
          setTrimLines(orderedTrimLines.length ? orderedTrimLines : [emptyTrim()]);
        }
        if (res.data.linked_trims?.length) {
          setTrimsList((prev) => {
            const merged = [...prev];
            res.data.linked_trims.forEach((t) => {
              const idx = merged.findIndex((m) => m.id === t.id);
              if (idx >= 0) merged[idx] = t;
              else merged.push(t);
            });
            return merged;
          });
        }
        setSaveNotice(successMessage);
        markSaved({
          indentNumber,
          indentDate,
          status: res.data.status,
          preparedBy,
          receivedBy,
          approvedBy,
          notes,
          selectedLineIds,
          fabricLines,
          trimLines: res.data.trim_lines?.length
            ? sortIndentTrimLines(res.data.trim_lines.map(mapApiTrimLine))
            : (orderedTrimLines.length ? orderedTrimLines : [emptyTrim()]),
          zipperSizes: zipperSizesFromApi(res.data.zipper_sizes),
          piId: pi?.id ?? null,
        });
      }
    } catch (e) {
      const described = describeIndentError(e.response?.data);
      const nextFields = { ...described.fields };
      let message = described.message;
      if (e.response?.data?.indent_number) {
        let next = '';
        try {
          const numRes = await ordersAPI.getNextIndentNumber();
          next = numRes.data?.indent_number || '';
        } catch {
          next = '';
        }
        if (next && next !== number) {
          setIndentNumber(next);
          message = `Indent number ${number} is already used. It has been changed to ${next}. Save again.`;
        } else {
          message = `Indent number ${number} is already used. Enter a different number, then save again.`;
        }
        nextFields.indent_number = message;
      } else if ((e.response?.status || 0) >= 500) {
        message = 'The indent could not be saved because of a problem on the server. Check the details and try again.';
      }
      setFieldErrors(nextFields);
      alert(message);
    } finally {
      setSaving(false);
    }
  };

  const sxInput = { '& .MuiInputBase-root': { fontSize: '0.82rem' } };
  const bomTableSx = bomTableBaseSx(slate);
  const trimTableSx = trimBomTableSx(slate);
  const headCell = (align) => ({ textAlign: align, verticalAlign: 'middle' });
  const bodyCell = (align) => ({ textAlign: align, verticalAlign: 'middle' });

  if (loading) {
    return <Box sx={{ display: 'flex', justifyContent: 'center', mt: 10 }}><CircularProgress /></Box>;
  }

  const colorChips = Object.entries(colorQty);

  return (
    <>
    <style>{indentPrintStyle(
      [company?.legal_name || 'J B INTERNATIONAL', 'Material Indent', indentNumber].filter(Boolean).join(' · '),
      [company?.legal_name || 'J B INTERNATIONAL', indentNumber].filter(Boolean).join(' · '),
    )}</style>
    <Box sx={{ p: { xs: 1.5, sm: 2.5 } }}>
      <Snackbar
        open={Boolean(saveNotice)}
        autoHideDuration={5000}
        onClose={() => setSaveNotice('')}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert
          onClose={() => setSaveNotice('')}
          severity="success"
          variant="filled"
          sx={{ width: '100%', fontWeight: 600 }}
        >
          {saveNotice}
        </Alert>
      </Snackbar>

      {/* ── Toolbar ── */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2.5, flexWrap: 'wrap' }}>
        <IconButton onClick={() => navigate('/indents')} size="small"><ArrowBack /></IconButton>
        <Typography sx={{ fontWeight: 800, fontSize: '1.15rem', flex: 1 }}>
          {isNew ? (indentNumber ? `New Indent · ${indentNumber}` : 'New Indent') : `Indent: ${indentNumber}`}
        </Typography>
        {!isNew && (
          <Button startIcon={<Print />} variant="outlined" size="small"
            onClick={handlePrint}
            sx={{ fontWeight: 700, textTransform: 'none', borderRadius: 1.5 }}>
            Print
          </Button>
        )}
        {status !== 'CONFIRMED' && (
          <Button variant="outlined" size="small" color="success"
            startIcon={<CheckCircle />} onClick={() => handleSave('CONFIRMED')} disabled={saving}
            sx={{ fontWeight: 700, textTransform: 'none', borderRadius: 1.5 }}>
            Confirm
          </Button>
        )}
        <Button variant="contained" size="small" startIcon={saving ? <CircularProgress size={14} color="inherit" /> : <Save />}
          disabled={saving} onClick={() => handleSave()}
          sx={{ fontWeight: 800, textTransform: 'none', borderRadius: 1.5, px: 3 }}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
      </Box>

      {/* ── Indent Details (top, horizontal) ── */}
      <Paper elevation={0} sx={{ p: 2.5, mb: 2.5, border: `1px solid ${slate[200]}`, borderRadius: 2 }}>
        <Typography sx={{ fontWeight: 800, fontSize: '0.85rem', mb: 2, color: 'text.secondary', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
          Indent Details
        </Typography>
        <Grid container spacing={2} alignItems="flex-end">
          <Grid item xs={12} md={isNew ? 4 : 3}>
            {isNew ? (
              <Autocomplete
                options={piList}
                getOptionLabel={(o) => `${o.pi_number} — ${o.client_name || ''}`}
                isOptionEqualToValue={(a, b) => a?.id === b?.id}
                value={pi}
                onChange={(_, v) => handlePiSelect(v)}
                renderInput={(params) => <TextField {...params} size="small" label="Proforma Invoice *" sx={sxInput} />}
              />
            ) : (
              <Box sx={{ p: 1.25, bgcolor: alpha(slate[900], 0.04), borderRadius: 1.5, height: 40, display: 'flex', alignItems: 'center' }}>
                <Box>
                  <Typography sx={{ fontSize: '0.68rem', color: 'text.secondary', fontWeight: 600, lineHeight: 1 }}>PI</Typography>
                  <Typography sx={{ fontWeight: 700, fontSize: '0.85rem', lineHeight: 1.3 }}>{pi?.pi_number} — {pi?.client_name}</Typography>
                </Box>
              </Box>
            )}
          </Grid>
          <Grid item xs={12} sm={4} md={2}>
            <TextField
              size="small"
              fullWidth
              label="Indent Number *"
              value={indentNumber}
              error={Boolean(fieldErrors.indent_number)}
              helperText={fieldErrors.indent_number || (isNew ? 'Next available number' : ' ')}
              onChange={(e) => {
                indentNumberTouched.current = true;
                setIndentNumber(e.target.value);
                setFieldErrors((prev) => ({ ...prev, indent_number: '' }));
              }}
              onBlur={() => {
                if (!isNew || String(indentNumber).trim()) return;
                indentNumberTouched.current = false;
                ordersAPI.getNextIndentNumber()
                  .then((res) => {
                    const next = res.data?.indent_number;
                    if (next && !indentNumberTouched.current) setIndentNumber(next);
                  })
                  .catch(() => {});
              }}
              sx={sxInput}
            />
          </Grid>
          <Grid item xs={6} sm={4} md={3}>
            <AppDateField
              size="small"
              fullWidth
              label="Date"
              value={indentDate}
              error={Boolean(fieldErrors.indent_date)}
              helperText={fieldErrors.indent_date || ' '}
              onChange={(e) => {
                setIndentDate(e.target.value);
                setFieldErrors((prev) => ({ ...prev, indent_date: '' }));
              }}
              InputLabelProps={{ shrink: true }}
              sx={sxInput}
            />
          </Grid>
          <Grid item xs={6} sm={4} md={2}>
            <TextField size="small" fullWidth select label="Status" value={status}
              onChange={(e) => setStatus(e.target.value)} sx={sxInput}>
              <MenuItem value="DRAFT">Draft</MenuItem>
              <MenuItem value="CONFIRMED">Confirmed</MenuItem>
            </TextField>
          </Grid>
          {pi && (
            <Grid item xs={12} sm={4} md={3}>
              <Box sx={{ pb: 0.5 }}>
                <Typography sx={{ fontSize: '0.68rem', color: 'text.secondary', fontWeight: 600, mb: 0.25 }}>Total Qty</Typography>
                <Typography sx={{ fontWeight: 800, fontSize: '0.95rem' }}>{totalQty.toLocaleString()} pcs</Typography>
                {autoFilled && (
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.25 }}>
                    <AutoAwesome sx={{ fontSize: 12, color: '#f59e0b' }} />
                    <Typography sx={{ fontSize: '0.68rem', color: '#92400e', fontWeight: 600 }}>Template loaded</Typography>
                  </Box>
                )}
              </Box>
            </Grid>
          )}
        </Grid>

        {isNew && pi && (
          <Box sx={{ mt: 1.5, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Button
              size="small"
              variant="outlined"
              startIcon={<AutoAwesome />}
              onClick={loadItemTemplate}
              sx={{
                fontWeight: 700,
                textTransform: 'none',
                borderColor: '#d97706',
                color: '#92400e',
                '&:hover': { borderColor: '#b45309', bgcolor: alpha('#f59e0b', 0.06) },
              }}
            >
              Load saved BOM for this item
            </Button>
            <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>
              Line items start unselected. Tick one item and its trims fill from the latest earlier indent with that name. This button also loads fabric.
            </Typography>
          </Box>
        )}

        {/* PI line items + size breakdown */}
        {pi?.lines?.length > 0 && (
          <Box sx={{ mt: 2, pt: 2, borderTop: `1px solid ${slate[200]}` }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5, flexWrap: 'wrap' }}>
              <Typography sx={{ fontWeight: 700, fontSize: '0.8rem', color: 'text.secondary', whiteSpace: 'nowrap' }}>
                PI Line Items ({selectedLineIds.length}/{pi.lines.length})
              </Typography>
              <Button size="small" onClick={selectAllLines} sx={{ textTransform: 'none', fontWeight: 700, minWidth: 0, py: 0 }}>All</Button>
              <Button size="small" onClick={clearAllLines} sx={{ textTransform: 'none', fontWeight: 700, minWidth: 0, py: 0 }}>None</Button>
              {colorChips.length > 0 && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
                  {colorChips.map(([color, qty]) => (
                    <Chip key={color} label={`${color}: ${qty.toLocaleString()}`} size="small"
                      sx={{ fontWeight: 700, fontSize: '0.68rem', bgcolor: alpha('#6366f1', 0.1), color: '#4338ca' }} />
                  ))}
                </Box>
              )}
            </Box>

            <Box sx={{
              display: 'grid',
              gridTemplateColumns: {
                xs: '1fr',
                lg: sizeTable.rows.length > 0 ? 'minmax(0, 1fr) minmax(0, 1fr)' : '1fr',
              },
              gap: 1.5,
              alignItems: 'start',
            }}>
              {/* Line selection */}
              <Box sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))', lg: '1fr' },
                gap: 1,
                maxHeight: { lg: sizeTable.rows.length > 0 ? 320 : 'none' },
                overflowY: { lg: sizeTable.rows.length > 0 ? 'auto' : 'visible' },
                pr: { lg: sizeTable.rows.length > 0 ? 0.5 : 0 },
              }}>
                {pi.lines.map((line) => {
                  const selected = selectedLineIds.includes(line.id);
                  const sizeText = formatLineSizes(line);
                  const fabricComposition = piLineFabricComposition(line);
                  return (
                    <Box
                      key={line.id}
                      onClick={() => toggleLine(line.id)}
                      sx={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 0.75,
                        px: 1.25,
                        py: 1,
                        borderRadius: 1.5,
                        cursor: 'pointer',
                        minWidth: 0,
                        border: `1px solid ${selected ? '#6366f1' : slate[300]}`,
                        bgcolor: selected ? alpha('#6366f1', 0.08) : 'transparent',
                        '&:hover': { bgcolor: alpha('#6366f1', 0.05) },
                      }}
                    >
                      <Checkbox size="small" checked={selected} sx={{ p: 0.25, mt: 0.15 }} tabIndex={-1} />
                      <Box sx={{ minWidth: 0, flex: 1 }}>
                        <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, lineHeight: 1.35, wordBreak: 'break-word' }}>
                          {line.item_name}
                        </Typography>
                        {fabricComposition && (
                          <Typography sx={{ fontSize: '0.68rem', color: slate[600], mt: 0.35, lineHeight: 1.4, fontWeight: 600 }}>
                            Fabric composition: {fabricComposition}
                          </Typography>
                        )}
                        <Typography sx={{ fontSize: '0.72rem', color: slate[500], mt: 0.25, lineHeight: 1.35 }}>
                          {[
                            line.color,
                            line.quantity_pcs != null ? `${line.quantity_pcs.toLocaleString()} pcs` : null,
                            line.item_code,
                          ].filter(Boolean).join(' · ')}
                        </Typography>
                        {sizeText && (
                          <Typography sx={{ fontSize: '0.68rem', color: slate[600], mt: 0.5, lineHeight: 1.4, fontWeight: 600 }}>
                            Sizes: {sizeText}
                          </Typography>
                        )}
                      </Box>
                    </Box>
                  );
                })}
              </Box>

              {/* Size breakdown — collapsible */}
              {sizeTable.rows.length > 0 && (
                <Box sx={{
                  border: `1px solid ${slate[200]}`,
                  borderRadius: 1.5,
                  overflow: 'hidden',
                  bgcolor: '#fff',
                  minWidth: 0,
                }}>
                  <Box
                    onClick={() => setSizeBreakdownOpen((v) => !v)}
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 0.75,
                      px: 1.25,
                      py: 0.85,
                      bgcolor: slate[50],
                      borderBottom: sizeBreakdownOpen ? `1px solid ${slate[200]}` : 'none',
                      cursor: 'pointer',
                      userSelect: 'none',
                      '&:hover': { bgcolor: alpha('#6366f1', 0.04) },
                    }}
                  >
                    <Typography sx={{ fontSize: '0.75rem', fontWeight: 800, color: slate[700] }}>
                      Size breakdown
                    </Typography>
                    {!sizeBreakdownOpen && sizeBreakdownSummary && (
                      <Typography sx={{ fontSize: '0.68rem', color: slate[500], fontWeight: 600 }}>
                        {sizeBreakdownSummary}
                      </Typography>
                    )}
                    <IconButton
                      size="small"
                      onClick={(e) => { e.stopPropagation(); setSizeBreakdownOpen((v) => !v); }}
                      sx={{ ml: 'auto', color: slate[500] }}
                      aria-label={sizeBreakdownOpen ? 'Minimise size breakdown' : 'Expand size breakdown'}
                    >
                      {sizeBreakdownOpen ? <ExpandLess fontSize="small" /> : <ExpandMore fontSize="small" />}
                    </IconButton>
                  </Box>

                  <Collapse in={sizeBreakdownOpen}>
                    <TableContainer sx={{ maxHeight: 280, overflow: 'auto' }}>
                      <Table size="small" stickyHeader sx={{ minWidth: 360 }}>
                        <TableHead>
                          <TableRow>
                            <TableCell sx={{
                              fontWeight: 800,
                              fontSize: '0.68rem',
                              whiteSpace: 'nowrap',
                              minWidth: 100,
                              position: 'sticky',
                              left: 0,
                              zIndex: 4,
                              bgcolor: '#e0e7ff',
                              backgroundImage: 'none',
                              boxShadow: '2px 0 4px rgba(0,0,0,0.06)',
                              borderBottom: `1px solid ${slate[300]}`,
                            }}>
                              Colour
                            </TableCell>
                            {sizeTable.sizes.map((column) => (
                              <TableCell
                                key={column.key}
                                align="center"
                                sx={{
                                  fontWeight: 800,
                                  fontSize: '0.68rem',
                                  whiteSpace: 'nowrap',
                                  minWidth: column.productCode ? 72 : (sizeTable.rows.some((row) => lineHasZipper(zipperSizes, row.id)) ? 68 : 40),
                                  px: 0.75,
                                  py: 0.75,
                                  bgcolor: '#eef2ff',
                                  backgroundImage: 'none',
                                  borderBottom: `1px solid ${slate[300]}`,
                                }}
                              >
                                {column.label}
                              </TableCell>
                            ))}
                            <TableCell align="center" sx={{
                              fontWeight: 800,
                              fontSize: '0.68rem',
                              minWidth: 48,
                              px: 0.75,
                              bgcolor: '#eef2ff',
                              backgroundImage: 'none',
                              borderBottom: `1px solid ${slate[300]}`,
                            }}>
                              Total
                            </TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {sizeTable.rows.map((row) => {
                            const hasZipper = lineHasZipper(zipperSizes, row.id);
                            const itemDivider = { borderBottom: `2px solid ${hasZipper ? slate[300] : slate[500]}` };
                            const zipperDivider = { borderBottom: `2px solid ${slate[500]}` };
                            return (
                            <React.Fragment key={row.id}>
                            <TableRow hover>
                              <TableCell sx={{
                                fontSize: '0.72rem',
                                fontWeight: 600,
                                position: 'sticky',
                                left: 0,
                                zIndex: 1,
                                bgcolor: '#fff',
                                boxShadow: '2px 0 4px rgba(0,0,0,0.04)',
                                minWidth: 100,
                                py: 0.75,
                                ...itemDivider,
                              }}>
                                <Typography sx={{ fontSize: 'inherit', fontWeight: 'inherit', lineHeight: 1.3 }}>
                                  {row.color}
                                </Typography>
                                <Typography sx={{ fontSize: '0.62rem', color: slate[500], fontWeight: 500, lineHeight: 1.3, mt: 0.15 }}>
                                  {row.itemName}
                                </Typography>
                                {row.fabricComposition && (
                                  <Typography sx={{ fontSize: '0.6rem', color: slate[500], fontWeight: 500, lineHeight: 1.35, mt: 0.2 }}>
                                    {row.fabricComposition}
                                  </Typography>
                                )}
                                <Button
                                  size="small"
                                  onClick={() => setZipperSizes((prev) => {
                                    const key = String(row.id);
                                    if (lineHasZipper(prev, key)) {
                                      const next = { ...prev };
                                      delete next[key];
                                      return next;
                                    }
                                    return { ...prev, [key]: { unit: 'CMS' } };
                                  })}
                                  sx={{
                                    textTransform: 'none',
                                    fontWeight: 700,
                                    fontSize: '0.65rem',
                                    minWidth: 0,
                                    px: 0,
                                    py: 0,
                                    mt: 0.35,
                                    lineHeight: 1.2,
                                  }}
                                >
                                  {hasZipper ? 'Remove zipper' : 'Add zipper'}
                                </Button>
                                {hasZipper && (
                                  <Box sx={{ display: 'flex', gap: 0.4, mt: 0.45 }}>
                                    {['CMS', 'INCH'].map((unit) => {
                                      const selected = zipperUnitOf(zipperSizes[String(row.id)]) === unit;
                                      return (
                                        <Button
                                          key={unit}
                                          size="small"
                                          variant={selected ? 'contained' : 'outlined'}
                                          onClick={() => setZipperSizes((prev) => ({
                                            ...prev,
                                            [String(row.id)]: { ...(prev[String(row.id)] || {}), unit },
                                          }))}
                                          sx={{
                                            textTransform: 'none',
                                            fontWeight: 800,
                                            fontSize: '0.6rem',
                                            minWidth: 0,
                                            px: 0.6,
                                            py: 0,
                                            lineHeight: 1.6,
                                            borderRadius: 0.75,
                                          }}
                                        >
                                          {zipperUnitLabel(unit)}
                                        </Button>
                                      );
                                    })}
                                  </Box>
                                )}
                              </TableCell>
                              {sizeTable.sizes.map((column) => (
                                <TableCell key={column.key} align="center" sx={{ fontSize: '0.72rem', fontVariantNumeric: 'tabular-nums', px: 0.75, py: 0.75, ...itemDivider }}>
                                  {row.sizeMap[column.key] ? row.sizeMap[column.key].toLocaleString() : '—'}
                                </TableCell>
                              ))}
                              <TableCell align="center" sx={{ fontSize: '0.72rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', px: 0.75, py: 0.75, ...itemDivider }}>
                                {row.total.toLocaleString()}
                              </TableCell>
                            </TableRow>
                            {hasZipper && (
                              <TableRow>
                                <TableCell sx={{
                                  fontSize: '0.68rem',
                                  fontWeight: 800,
                                  position: 'sticky',
                                  left: 0,
                                  zIndex: 1,
                                  bgcolor: '#fff',
                                  boxShadow: '2px 0 4px rgba(0,0,0,0.04)',
                                  py: 0.5,
                                  color: slate[600],
                                  ...zipperDivider,
                                }}>
                                  Zipper · {zipperUnitLabel(zipperUnitOf(zipperSizes[String(row.id)]))}
                                </TableCell>
                                {sizeTable.sizes.map((column) => (
                                  <TableCell key={column.key} align="center" sx={{ px: 0.4, py: 0.4, ...zipperDivider }}>
                                    <TextField
                                      value={zipperSizes[String(row.id)]?.[column.key] || ''}
                                      onChange={(e) => {
                                        const next = cleanZipperLength(e.target.value, true);
                                        setZipperSizes((prev) => ({
                                          ...prev,
                                          [String(row.id)]: { ...(prev[String(row.id)] || {}), [column.key]: next },
                                        }));
                                      }}
                                      placeholder="18.5"
                                      inputProps={{ maxLength: 5, inputMode: 'decimal', 'aria-label': `Zipper size for ${row.color} ${column.label}` }}
                                      sx={{
                                        width: 58,
                                        '& .MuiInputBase-root': { height: 26, borderRadius: 0.75 },
                                        '& .MuiInputBase-input': {
                                          p: '2px 4px',
                                          textAlign: 'center',
                                          fontSize: '0.75rem',
                                          fontWeight: 700,
                                          fontVariantNumeric: 'tabular-nums',
                                        },
                                      }}
                                    />
                                  </TableCell>
                                ))}
                                <TableCell sx={zipperDivider} />
                              </TableRow>
                            )}
                            </React.Fragment>
                            );
                          })}
                          <TableRow sx={{ bgcolor: alpha(slate[900], 0.03) }}>
                            <TableCell sx={{
                              fontSize: '0.68rem',
                              fontWeight: 800,
                              position: 'sticky',
                              left: 0,
                              zIndex: 1,
                              bgcolor: alpha(slate[900], 0.03),
                              boxShadow: '2px 0 4px rgba(0,0,0,0.04)',
                              py: 0.75,
                            }}>
                              Total
                            </TableCell>
                            {sizeTable.sizes.map((column) => (
                              <TableCell key={column.key} align="center" sx={{ fontSize: '0.68rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', px: 0.75, py: 0.75 }}>
                                {sizeTable.rows.reduce((sum, row) => sum + (row.sizeMap[column.key] || 0), 0).toLocaleString() || '—'}
                              </TableCell>
                            ))}
                            <TableCell align="center" sx={{ fontSize: '0.68rem', fontWeight: 800, fontVariantNumeric: 'tabular-nums', px: 0.75, py: 0.75 }}>
                              {sizeTable.rows.reduce((sum, row) => sum + row.total, 0).toLocaleString()}
                            </TableCell>
                          </TableRow>
                        </TableBody>
                      </Table>
                    </TableContainer>
                  </Collapse>
                </Box>
              )}
            </Box>
          </Box>
        )}
      </Paper>

      {totalQty > 0 && (
        <Typography sx={{ fontSize: '0.75rem', color: 'text.secondary', mb: 1.5 }}>
          Totals auto-calculate from consumption × PI qty. Trims with Color use only the matching PI colour (e.g. Yellow buttons → Yellow pcs). Use Garment Size (not Size) when qty should follow PI size breakdown.
        </Typography>
      )}

      {/* ── FABRIC ── */}
      <Paper elevation={0} sx={{ p: 2.5, mb: 2.5, border: `1px solid ${slate[200]}`, borderRadius: 2, overflow: 'visible' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
              <Typography sx={{ fontWeight: 800, fontSize: '0.95rem', flex: 1 }}>Fabric</Typography>
              <Button size="small" startIcon={<Add />} onClick={addFabricRow}
                sx={{ fontWeight: 700, textTransform: 'none' }}>Add Row</Button>
            </Box>
            <Box sx={{ overflow: 'visible', border: `1px solid ${slate[200]}`, borderRadius: 1.5 }}>
              <Table size="small" sx={bomTableSx}>
                <BomColGroup cols={FABRIC_COLS} />
                <TableHead>
                  <TableRow>
                    {FABRIC_COLS.map((col) => (
                      <TableCell key={col.label || 'actions'} sx={headCell(col.align)}>{col.label}</TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {fabricLines.map((row, i) => (
                    <TableRow key={i} hover>
                      <TableCell sx={bodyCell('left')}>
                        <Box sx={{ ...bomCellInner('left'), alignItems: 'flex-start' }}>
                          <Autocomplete
                            freeSolo
                            options={fabricCompositionOptions}
                            value={row.material}
                            onChange={(_, v) => setFabricField(i, 'material', v || '')}
                            onInputChange={(_, v) => setFabricField(i, 'material', v)}
                            title={row.material || undefined}
                            sx={{
                              m: 0,
                              width: '100%',
                              '& .MuiAutocomplete-inputRoot': {
                                height: 'auto !important',
                                minHeight: `${BOM_MULTILINE_H}px !important`,
                                alignItems: 'flex-start !important',
                                py: '6px !important',
                                overflow: 'visible !important',
                              },
                            }}
                            renderInput={(params) => (
                              <TextField
                                {...params}
                                size="small"
                                fullWidth
                                multiline
                                minRows={2}
                                maxRows={4}
                                placeholder="Select from PI or type new fabric"
                                inputProps={{
                                  ...params.inputProps,
                                  title: row.material || 'Select from PI or type new fabric',
                                }}
                                sx={bomMultilineFieldSx('left')}
                              />
                            )}
                            renderOption={(props, option) => (
                              <Box component="li" {...props} key={option}>
                                <Typography sx={{
                                  fontSize: '0.78rem', fontWeight: 600, lineHeight: 1.35,
                                  whiteSpace: 'normal', wordBreak: 'break-word',
                                }}>
                                  {option}
                                </Typography>
                              </Box>
                            )}
                          />
                        </Box>
                      </TableCell>
                      <TableCell sx={bodyCell('left')}>
                        <Box sx={{ ...bomCellInner('left'), alignItems: 'flex-start' }}>
                          <ColorFreeSelect
                            value={row.color || ''}
                            options={Object.keys(colorQty)}
                            onChange={(v) => setFabricField(i, 'color', v)}
                            fieldSx={bomMultilineFieldSx('left')}
                            placeholder="Select or type color"
                            multiline
                          />
                        </Box>
                      </TableCell>
                      <TableCell sx={bodyCell('left')}>
                        <Box sx={bomCellInner('left')}>
                          <TextField size="small" fullWidth type="number" value={row.gsm || ''}
                            onChange={(e) => setFabricField(i, 'gsm', e.target.value)}
                            placeholder="245"
                            inputProps={{ step: '0.01', min: '0', style: { textAlign: 'left' } }}
                            sx={bomFieldSx('left')} />
                        </Box>
                      </TableCell>
                      <TableCell sx={bodyCell('left')}>
                        <Box sx={bomCellInner('left')}>
                          <TextField size="small" fullWidth type="number" value={row.roll_width || ''}
                            onChange={(e) => setFabricField(i, 'roll_width', e.target.value)}
                            placeholder="150"
                            inputProps={{ step: '1', min: '0', style: { textAlign: 'left' } }}
                            sx={bomFieldSx('left')} />
                        </Box>
                      </TableCell>
                      <TableCell sx={bodyCell('left')}>
                        <Box sx={bomCellInner('left')}>
                          <TextField size="small" fullWidth type="number" value={row.consumption_per_pc}
                            onChange={(e) => setFabricField(i, 'consumption_per_pc', e.target.value)}
                            onBlur={() => {
                              const formatted = formatBomQty(row.consumption_per_pc);
                              if (formatted !== '' && formatted !== String(row.consumption_per_pc)) {
                                setFabricField(i, 'consumption_per_pc', formatted);
                              }
                            }}
                            inputProps={{ step: '0.01', min: '0' }} sx={bomConsFieldSx('left')} />
                        </Box>
                      </TableCell>
                      <TableCell sx={bodyCell('left')}>
                        <Box sx={bomCellInner('left')}>
                          <TextField size="small" fullWidth select value={row.unit}
                            onChange={(e) => setFabricField(i, 'unit', e.target.value)} sx={bomFieldSx('left')}>
                            {UNITS.map((u) => <MenuItem key={u} value={u}>{u}</MenuItem>)}
                          </TextField>
                        </Box>
                      </TableCell>
                      <TableCell sx={bodyCell('left')}>
                        <Box sx={bomCellInner('left')}>
                          <TextField size="small" fullWidth value={row.total_consumption}
                            onChange={(e) => setFabricField(i, 'total_consumption', e.target.value)}
                            onBlur={() => {
                              const formatted = formatBomQty(row.total_consumption);
                              if (formatted !== '' && formatted !== String(row.total_consumption)) {
                                setFabricField(i, 'total_consumption', formatted);
                              }
                            }}
                            placeholder={totalQty ? 'Auto' : '—'}
                            sx={bomTotalFieldSx('left')} />
                        </Box>
                      </TableCell>
                      <TableCell sx={bodyCell('center')}>
                        <Box sx={{ ...bomCellInner('center'), gap: 0.25 }}>
                          <Tooltip title="Insert row below">
                            <IconButton size="small" color="primary" onClick={() => insertFabricRowAfter(i)}>
                              <Add fontSize="small" />
                            </IconButton>
                          </Tooltip>
                          <Tooltip title="Remove row">
                            <IconButton size="small" color="error" onClick={() => removeFabricRow(i)}>
                              <Delete fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </Box>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Box>
          </Paper>

          {/* ── TRIMS & ACCESSORIES ── */}
      <Paper elevation={0} sx={{ p: 2.5, mb: 2.5, border: `1px solid ${slate[200]}`, borderRadius: 2, overflow: 'visible' }}>
            <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 2 }}>
              <Box sx={{ flex: 1, minWidth: 160 }}>
                <Typography sx={{ fontWeight: 800, fontSize: '0.95rem' }}>Trims & Accessories</Typography>
                {trimPrefillNote && (
                  <Typography sx={{ fontSize: '0.72rem', color: '#92400e', fontWeight: 600, mt: 0.35 }}>
                    {trimPrefillNote}
                  </Typography>
                )}
              </Box>
              {canManageTrimsLibrary && (
              <Button size="small" variant="outlined" startIcon={<LibraryAdd />} onClick={() => openTrimModal(null)}
                sx={{ fontWeight: 700, textTransform: 'none', borderColor: '#7c3aed', color: '#7c3aed' }}>
                New Trim
              </Button>
              )}
              <Button size="small" variant="contained" startIcon={<Add />} onClick={addTrimRow}
                sx={{ fontWeight: 700, textTransform: 'none' }}>
                Add Row
              </Button>
            </Box>

            <Box sx={{ overflow: 'visible', border: `1px solid ${slate[200]}`, borderRadius: 1.5 }}>
              <Table size="small" sx={trimTableSx}>
                <BomColGroup cols={TRIM_COLS} />
                <TableHead>
                  <TableRow>
                    {TRIM_COLS.map((col) => (
                      <TableCell key={col.label || 'actions'} sx={headCell(col.align)}>{col.label}</TableCell>
                    ))}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {trimLines.map((row, i) => {
                    const schema = getTrimSchema(row);
                    const trimMaster = getTrimMaster(row);
                    return (
                      <TableRow key={i} hover className={i % 2 === 1 ? 'trim-row--alt' : undefined}>
                        <TableCell sx={{ ...bodyCell('left'), verticalAlign: 'top', overflow: 'visible' }}>
                          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, width: '100%', py: 0.25, overflow: 'visible' }}>
                            {/* Row 1 — Trim name */}
                            <Box>
                              <Typography sx={trimFieldLabelSx}>Trim Name *</Typography>
                              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                <Autocomplete
                                  freeSolo
                                  options={trimsList}
                                  filterOptions={filterTrimNameOptions}
                                  getOptionLabel={(o) => (typeof o === 'string' ? o : o.name)}
                                  inputValue={row.trim_name}
                                  onInputChange={(_, v) => setTrimField(i, 'trim_name', v.toUpperCase())}
                                  onChange={(_, v) => {
                                    if (!v || typeof v !== 'object') return;
                                    if (v.__create) openTrimModal(i, v.name);
                                    else selectTrimFromLibrary(i, v);
                                  }}
                                  sx={{ flex: 1, m: 0, minWidth: 0 }}
                                  renderOption={(props, o) => (
                                    o.__create ? (
                                      <Box component="li" {...props} sx={{ display: 'flex', alignItems: 'center', gap: 0.75, color: '#7c3aed' }}>
                                        <LibraryAdd sx={{ fontSize: 17 }} />
                                        <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: 'inherit' }}>
                                          Create "{o.name}"
                                        </Typography>
                                      </Box>
                                    ) : (
                                      <Box component="li" {...props}>
                                        <Typography sx={{ fontSize: '0.82rem', fontWeight: 600 }}>{o.name}</Typography>
                                        <Box sx={{ display: 'flex', gap: 0.5, mt: 0.25 }}>
                                          {o.category && (
                                            <Chip label={o.category} size="small" sx={{ height: 18, fontSize: '0.62rem', fontWeight: 700 }} />
                                          )}
                                        </Box>
                                      </Box>
                                    )
                                  )}
                                  renderInput={(params) => (
                                    <TextField {...params} size="small" fullWidth placeholder="Search trim library or type name" sx={trimNameFieldSx('left')} />
                                  )}
                                />
                                <Tooltip title="Create new trim">
                                  <IconButton size="small" onClick={() => openTrimModal(i, row.trim_name)} sx={{ color: '#7c3aed', flexShrink: 0 }}>
                                    <LibraryAdd fontSize="small" />
                                  </IconButton>
                                </Tooltip>
                              </Box>
                              {(trimMaster?.category || row.category) && (
                                <Chip
                                  label={trimMaster?.category || row.category}
                                  size="small"
                                  sx={{ mt: 0.75, height: 20, fontSize: '0.65rem', fontWeight: 700, bgcolor: alpha('#6366f1', 0.1), color: '#4338ca' }}
                                />
                              )}
                              <FormControlLabel
                                sx={{ mt: 0.5, ml: 0, display: 'flex' }}
                                control={
                                  <Checkbox
                                    size="small"
                                    checked={hasTrimParts(row)}
                                    onChange={(e) => toggleTrimParts(i, e.target.checked)}
                                    sx={{ p: 0.5 }}
                                  />
                                }
                                label={
                                  <Typography sx={{ fontSize: '0.68rem', fontWeight: 600, color: slate[600] }}>
                                    Multi-part consumption (e.g. Hook &amp; Loop)
                                  </Typography>
                                }
                              />
                            </Box>

                            {/* Row 2 — Properties */}
                            <Box sx={{
                              pt: 1.25,
                              borderTop: `1px dashed ${slate[200]}`,
                              overflow: 'visible',
                              position: 'relative',
                              zIndex: 1,
                            }}>
                              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.75 }}>
                                <Typography sx={{ ...trimFieldLabelSx, mb: 0, flex: 1 }}>Properties</Typography>
                                {addPropRow !== i && (
                                  <Button
                                    size="small"
                                    onClick={() => openAddProperty(i)}
                                    sx={{ fontSize: '0.65rem', fontWeight: 700, textTransform: 'none', p: 0, minWidth: 0 }}
                                  >
                                    + Add property type
                                  </Button>
                                )}
                              </Box>
                              {schema.length > 0 ? (
                                <Box sx={{
                                  display: 'grid',
                                  gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))',
                                  gap: 1,
                                  alignItems: 'start',
                                  overflow: 'visible',
                                }}>
                                  {schema.map((prop) => {
                                    const isColorProp = /^colou?r$/i.test(String(prop.name).trim());
                                    const isGarmentSizeProp = isGarmentSizeTrimProperty(prop.name);
                                    const isNumericProp = isNumericTrimProperty(prop.name);
                                    const propValue = row.property_values?.[prop.name] || '';
                                    return (
                                    <Box
                                      key={prop.name}
                                      sx={{
                                        minWidth: isColorProp ? 180 : 0,
                                        width: '100%',
                                        position: 'relative',
                                        gridColumn: isColorProp ? 'span 2' : 'auto',
                                      }}
                                    >
                                      <Typography sx={{
                                        fontSize: '0.68rem',
                                        fontWeight: 600,
                                        color: slate[600],
                                        mb: 0.35,
                                        lineHeight: 1.2,
                                        whiteSpace: 'normal',
                                        overflow: 'visible',
                                        textOverflow: 'clip',
                                        wordBreak: 'break-word',
                                      }}
                                      title={formatTrimPropertyLabel(prop)}
                                      >
                                        {prop.name}{prop.unit ? ` (${prop.unit})` : ''}
                                      </Typography>
                                      {isColorProp ? (
                                        <ColorFreeSelect
                                          value={propValue}
                                          options={piColorOptions}
                                          onChange={(v) => setTrimPropertyValue(i, prop.name, v)}
                                          fieldSx={bomMultilineFieldSx('left')}
                                          placeholder="Select or type color"
                                          multiline
                                        />
                                      ) : isGarmentSizeProp ? (
                                        <Autocomplete
                                          freeSolo
                                          options={piSizeOptions}
                                          value={propValue}
                                          onChange={(_, v) => setTrimPropertyValue(i, prop.name, v || '')}
                                          onInputChange={(_, v, reason) => {
                                            if (reason === 'input' || reason === 'clear') {
                                              setTrimPropertyValue(i, prop.name, v);
                                            }
                                          }}
                                          PopperComponent={AutocompleteSelectPopper}
                                          PaperComponent={AutocompleteMenuPaper}
                                          ListboxProps={autocompleteSelectListboxProps}
                                          forcePopupIcon
                                          sx={{ m: 0, width: '100%' }}
                                          renderInput={(params) => (
                                            <TextField {...params} size="small" fullWidth placeholder="PI garment size (S, M, L…)" sx={trimPropFieldSx('left')} />
                                          )}
                                        />
                                      ) : (
                                      <TextField
                                        size="small"
                                        fullWidth
                                        type={isNumericProp ? 'number' : 'text'}
                                        placeholder={isNumericProp ? '0' : 'Enter value'}
                                        value={propValue}
                                        onChange={(e) => setTrimPropertyValue(i, prop.name, e.target.value)}
                                        inputProps={{
                                          ...(isNumericProp ? { min: 0, step: /^gsm$/i.test(String(prop.name).trim()) ? '0.01' : '1' } : {}),
                                          style: { textAlign: 'left' },
                                        }}
                                        sx={trimPropFieldSx('left')}
                                      />
                                      )}
                                    </Box>
                                    );
                                  })}
                                </Box>
                              ) : addPropRow !== i ? (
                                <Typography sx={{ fontSize: '0.72rem', color: 'text.disabled', fontStyle: 'italic' }}>
                                  No properties yet — add Width, Color, or any custom type.
                                </Typography>
                              ) : null}

                              {addPropRow === i && (
                                <Box sx={{
                                  mt: 1,
                                  p: 1,
                                  borderRadius: 1,
                                  border: `1px solid ${slate[200]}`,
                                  bgcolor: alpha('#fff', 0.9),
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  gap: 1,
                                  alignItems: 'flex-end',
                                }}>
                                  <Box sx={{ flex: '1 1 140px', minWidth: 120 }}>
                                    <Typography sx={{ fontSize: '0.65rem', fontWeight: 700, color: slate[600], mb: 0.35 }}>
                                      Property type
                                    </Typography>
                                    <Autocomplete
                                      freeSolo
                                      size="small"
                                      autoHighlight
                                      options={TRIM_PROPERTY_NAME_SUGGESTIONS.filter(
                                        (n) => !schema.some((p) => String(p.name).toLowerCase() === n.toLowerCase()),
                                      )}
                                      filterOptions={filterTrimPropertyNameOptions}
                                      isOptionEqualToValue={(option, value) =>
                                        String(option || '').trim().toLowerCase() === String(value || '').trim().toLowerCase()
                                      }
                                      value={newPropName}
                                      onChange={(_, v) => setNewPropName(typeof v === 'string' ? v : v || '')}
                                      onInputChange={(_, v) => setNewPropName(v)}
                                      renderInput={(params) => (
                                        <TextField {...params} size="small" placeholder="Width, Pantone…" sx={trimPropFieldSx('left')} />
                                      )}
                                    />
                                  </Box>
                                  <Box sx={{ width: 110 }}>
                                    <Typography sx={{ fontSize: '0.65rem', fontWeight: 700, color: slate[600], mb: 0.35 }}>
                                      Unit
                                    </Typography>
                                    <Autocomplete
                                      freeSolo
                                      size="small"
                                      disabled={isNumericTrimProperty(newPropName)}
                                      options={TRIM_UNIT_OPTIONS}
                                      value={isNumericTrimProperty(newPropName) ? '' : newPropUnit}
                                      onChange={(_, v) => setNewPropUnit(typeof v === 'string' ? v : v || '')}
                                      onInputChange={(_, v) => setNewPropUnit(v)}
                                      renderInput={(params) => (
                                        <TextField
                                          {...params}
                                          size="small"
                                          placeholder={isNumericTrimProperty(newPropName) ? '—' : 'MM, CMS…'}
                                          sx={trimPropFieldSx('left')}
                                        />
                                      )}
                                    />
                                  </Box>
                                  <Button
                                    size="small"
                                    variant="contained"
                                    disabled={addingProp || !newPropName.trim()}
                                    onClick={() => commitAddProperty(i)}
                                    sx={{ fontWeight: 700, textTransform: 'none', height: TRIM_PROP_FIELD_H }}
                                  >
                                    {addingProp ? 'Adding…' : 'Add'}
                                  </Button>
                                  <Button
                                    size="small"
                                    disabled={addingProp}
                                    onClick={cancelAddProperty}
                                    sx={{ fontWeight: 700, textTransform: 'none', height: TRIM_PROP_FIELD_H }}
                                  >
                                    Cancel
                                  </Button>
                                </Box>
                              )}
                            </Box>
                          </Box>
                        </TableCell>
                        <TableCell sx={{
                          ...bodyCell('left'),
                          verticalAlign: 'middle',
                          overflow: 'visible !important',
                          whiteSpace: 'normal',
                        }}>
                          <Box sx={{
                            ...bomCellInner('left'),
                            overflow: 'visible',
                            alignItems: 'center',
                            py: 0.75,
                            minHeight: 0,
                          }}>
                            <SupplierAutocomplete
                              compact
                              suppliers={suppliers}
                              value={row.supplier || null}
                              onChange={(supplierId) => {
                                markTrimsEdited();
                                const s = supplierId ? suppliers.find((x) => x.id === supplierId) : null;
                                const hint = (row.trim_name || row.category || '').trim();
                                setTrimLines((prev) => {
                                  const next = [...prev];
                                  next[i] = {
                                    ...next[i],
                                    supplier: supplierId,
                                    supplier_name: s?.name || '',
                                    supplier_country: s?.country || '',
                                  };
                                  return next;
                                });
                                if (supplierId && hint) {
                                  setSuppliers((prev) => prev.map((sup) => {
                                    if (sup.id !== supplierId) return sup;
                                    const existing = Array.isArray(sup.supplies_in) ? sup.supplies_in : [];
                                    if (existing.some((x) => String(x).toLowerCase() === hint.toLowerCase())) {
                                      return sup;
                                    }
                                    return { ...sup, supplies_in: [...existing, hint] };
                                  }));
                                }
                              }}
                              onSuppliersChange={setSuppliers}
                              suppliesInHint={row.trim_name || row.category || ''}
                              placeholder="Supplier…"
                              TextFieldProps={{ sx: supplierFieldSx }}
                            />
                          </Box>
                        </TableCell>
                        {hasTrimParts(row) ? (
                          <TableCell colSpan={4} sx={{ ...bodyCell('left'), verticalAlign: 'top' }}>
                            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, width: '100%', py: 0.75 }}>
                              <Box sx={{ display: 'flex', gap: 0.5, px: 0.25 }}>
                                <Typography sx={{ ...trimPartColHeadSx, width: 72 }}>Part</Typography>
                                <Typography sx={{ ...trimPartColHeadSx, flex: 1, textAlign: 'left' }}>Cons./pc</Typography>
                                <Typography sx={{ ...trimPartColHeadSx, width: 72, textAlign: 'left' }}>Unit</Typography>
                                <Typography sx={{ ...trimPartColHeadSx, flex: 1.1, textAlign: 'left' }}>Total</Typography>
                                <Box sx={{ width: 28, flexShrink: 0 }} />
                              </Box>
                              {row.parts.map((part, pIdx) => (
                                <Box key={pIdx} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                  <TextField size="small" value={part.label}
                                    onChange={(e) => setTrimPartField(i, pIdx, 'label', e.target.value)}
                                    placeholder="Hook"
                                    sx={{ ...bomFieldSx('left'), width: 72, flexShrink: 0 }} />
                                  <TextField size="small" type="number" value={part.consumption_per_pc}
                                    onChange={(e) => setTrimPartField(i, pIdx, 'consumption_per_pc', e.target.value)}
                                    onBlur={() => {
                                      const formatted = formatBomQty(part.consumption_per_pc);
                                      if (formatted !== '' && formatted !== String(part.consumption_per_pc)) {
                                        setTrimPartField(i, pIdx, 'consumption_per_pc', formatted);
                                      }
                                    }}
                                    inputProps={{ step: '0.01', min: '0' }} sx={{ ...bomConsFieldSx('left'), flex: 1 }} />
                                  <TextField size="small" select value={part.unit}
                                    onChange={(e) => setTrimPartField(i, pIdx, 'unit', e.target.value)}
                                    sx={{ ...bomFieldSx('left'), width: 72, flexShrink: 0 }}>
                                    {UNITS.map((u) => <MenuItem key={u} value={u}>{u}</MenuItem>)}
                                  </TextField>
                                  <TextField
                                    size="small"
                                    value={part.total_consumption}
                                    onChange={(e) => setTrimPartField(i, pIdx, 'total_consumption', e.target.value)}
                                    onBlur={() => {
                                      const formatted = formatBomQty(part.total_consumption);
                                      if (formatted !== '' && formatted !== String(part.total_consumption)) {
                                        setTrimPartField(i, pIdx, 'total_consumption', formatted);
                                      }
                                    }}
                                    placeholder="Auto"
                                    sx={{ ...bomTotalFieldSx('left'), flex: 1.1 }}
                                  />
                                  <IconButton size="small" color="error" onClick={() => removeTrimPart(i, pIdx)} sx={{ width: 28, flexShrink: 0 }}>
                                    <Delete sx={{ fontSize: 15 }} />
                                  </IconButton>
                                </Box>
                              ))}
                              <Box sx={{ display: 'flex', alignItems: 'center', mt: 0.25 }}>
                                <Button size="small" onClick={() => addTrimPart(i)}
                                  sx={{ fontSize: '0.65rem', fontWeight: 700, textTransform: 'none', p: 0, minWidth: 0 }}>
                                  + Add part
                                </Button>
                              </Box>
                            </Box>
                          </TableCell>
                        ) : (
                          <>
                            <TableCell sx={bodyCell('left')}>
                              <Box sx={bomCellInner('left')}>
                                <TextField size="small" fullWidth type="number" value={row.consumption_per_pc}
                                  onChange={(e) => setTrimField(i, 'consumption_per_pc', e.target.value)}
                                  onBlur={() => {
                                    const formatted = formatBomQty(row.consumption_per_pc);
                                    if (formatted !== '' && formatted !== String(row.consumption_per_pc)) {
                                      setTrimField(i, 'consumption_per_pc', formatted);
                                    }
                                  }}
                                  inputProps={{ step: '0.01', min: '0' }} sx={bomConsFieldSx('left')} />
                              </Box>
                            </TableCell>
                            <TableCell sx={bodyCell('left')}>
                              <Box sx={bomCellInner('left')}>
                                <TextField size="small" fullWidth select value={row.unit}
                                  onChange={(e) => setTrimField(i, 'unit', e.target.value)} sx={bomFieldSx('left')}>
                                  {UNITS.map((u) => <MenuItem key={u} value={u}>{u}</MenuItem>)}
                                </TextField>
                              </Box>
                            </TableCell>
                            <TableCell sx={bodyCell('left')}>
                              <Box sx={bomCellInner('left')}>
                                <TextField
                                  size="small"
                                  fullWidth
                                  value={row.total_consumption}
                                  onChange={(e) => setTrimField(i, 'total_consumption', e.target.value)}
                                  onBlur={() => {
                                    const formatted = formatBomQty(row.total_consumption);
                                    if (formatted !== '' && formatted !== String(row.total_consumption)) {
                                      setTrimField(i, 'total_consumption', formatted);
                                    }
                                  }}
                                  sx={bomTotalFieldSx('left')}
                                />
                              </Box>
                            </TableCell>
                            <TableCell sx={bodyCell('left')}>
                              <Box sx={bomCellInner('left')}>
                                <TextField size="small" fullWidth select value={row.total_unit || row.unit}
                                  onChange={(e) => setTrimField(i, 'total_unit', e.target.value)} sx={bomFieldSx('left')}>
                                  {UNITS.map((u) => <MenuItem key={u} value={u}>{u}</MenuItem>)}
                                </TextField>
                              </Box>
                            </TableCell>
                          </>
                        )}
                        <TableCell sx={bodyCell('center')}>
                          <Box sx={{ ...bomCellInner('center'), gap: 0.25 }}>
                            <Tooltip title="Insert row below">
                              <IconButton size="small" color="primary" onClick={() => insertTrimRowAfter(i)}>
                                <Add fontSize="small" />
                              </IconButton>
                            </Tooltip>
                            <Tooltip title="Remove row">
                              <IconButton size="small" color="error" onClick={() => removeTrimRow(i)}>
                                <Delete fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          </Box>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </Box>
          </Paper>

      {/* ── Sign-off (last section) ── */}
      <Paper elevation={0} sx={{ p: 2.5, mb: 2.5, border: `1px solid ${slate[200]}`, borderRadius: 2 }}>
        <Typography sx={{ fontWeight: 800, fontSize: '0.85rem', mb: 2, color: 'text.secondary', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
          Sign-off
        </Typography>
        <Grid container spacing={2}>
          <Grid item xs={12} sm={4}>
            <TextField size="small" fullWidth label="Prepared By" value={preparedBy}
              onChange={(e) => setPreparedBy(e.target.value)} sx={sxInput} />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField size="small" fullWidth label="Received By" value={receivedBy}
              onChange={(e) => setReceivedBy(e.target.value)} sx={sxInput} />
          </Grid>
          <Grid item xs={12} sm={4}>
            <TextField size="small" fullWidth label="Approved By" value={approvedBy}
              onChange={(e) => setApprovedBy(e.target.value)} sx={sxInput} />
          </Grid>
          <Grid item xs={12}>
            <TextField size="small" fullWidth label="Notes" multiline minRows={2} value={notes}
              onChange={(e) => setNotes(e.target.value)} sx={sxInput} />
          </Grid>
        </Grid>
      </Paper>

      {/* ── Bottom actions ── */}
      <Box sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: 1.5,
        flexWrap: 'wrap',
        py: 2,
        px: { xs: 0, sm: 0.5 },
        mb: 1,
        borderTop: `1px solid ${slate[200]}`,
      }}>
        {!isNew && (
          <Button startIcon={<Print />} variant="outlined" size="small"
            onClick={handlePrint}
            sx={{ fontWeight: 700, textTransform: 'none', borderRadius: 1.5 }}>
            Print
          </Button>
        )}
        {status !== 'CONFIRMED' && (
          <Button variant="outlined" size="small" color="success"
            startIcon={<CheckCircle />} onClick={() => handleSave('CONFIRMED')} disabled={saving}
            sx={{ fontWeight: 700, textTransform: 'none', borderRadius: 1.5 }}>
            Confirm
          </Button>
        )}
        <Button variant="contained" size="small" startIcon={saving ? <CircularProgress size={14} color="inherit" /> : <Save />}
          disabled={saving} onClick={() => handleSave()}
          sx={{ fontWeight: 800, textTransform: 'none', borderRadius: 1.5, px: 3 }}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
      </Box>

      <AddTrimModal
        open={trimModalOpen}
        initialName={trimModalInitialName}
        onClose={() => { setTrimModalOpen(false); setTrimModalTargetRow(null); setTrimModalInitialName(''); }}
        onSaved={handleTrimCreated}
      />
    </Box>
    {createPortal(
      <Box id="indent-print-root">
        <IndentDocument
          pi={pi}
          selectedLines={activeLines}
          zipperSizes={zipperSizes}
          indent={{
            indent_number: indentNumber,
            indent_date: indentDate,
            prepared_by: preparedBy,
            received_by: receivedBy,
            approved_by: approvedBy,
            notes,
          }}
          fabricLines={fabricLines}
          trimLines={trimLines}
          company={company}
          suppliers={suppliers}
          trimsList={trimsList}
        />
      </Box>,
      document.body,
    )}
    </>
  );
}
