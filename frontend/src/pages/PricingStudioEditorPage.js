import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Autocomplete,
  Box,
  Button,
  Chip,
  IconButton,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
  MenuItem,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import { Add, ArrowBack, Business, Delete, LibraryAdd } from '@mui/icons-material';
import PageHeader from '../components/PageHeader';
import AddTrimModal from '../components/trims/AddTrimModal';
import { TRIM_UNIT_OPTIONS, formatTrimPropertyLabel } from '../components/trims/trimConstants';
import { customersAPI, ordersAPI } from '../services/api';
import { accent, sectionPaperSx, slate, spectrum, warm } from '../theme/appTheme';
import AppDateField from '../components/AppDateField';

const UNIT_OPTIONS = ['per meter', 'per kg', 'per piece', ...TRIM_UNIT_OPTIONS];

let keySeq = 0;
const nextKey = () => `k${Date.now().toString(36)}${(keySeq += 1)}`;

const asList = (data) => (Array.isArray(data) ? data : data?.results ?? []);

const fetchPages = async (getPage) => {
  const rows = [];
  for (let page = 1; page <= 40; page += 1) {
    const res = await getPage(page);
    const chunk = asList(res.data);
    rows.push(...chunk);
    if (!res.data?.next || chunk.length === 0) break;
  }
  return rows;
};

const num = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const money = (value) => num(value).toLocaleString(undefined, {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const lineCost = (line) => Math.round(num(line.quantity) * num(line.rate) * 100) / 100;

const trimDecimal = (value) => {
  if (value === null || value === undefined || value === '') return '';
  const text = String(value);
  if (!text.includes('.')) return text;
  return text.replace(/\.?0+$/, '');
};

const isFabricCategory = (name) => /^fabric\b/i.test(String(name || '').trim());

const isFabricTrim = (trim) => /fabric/i.test(String(trim?.category || ''));

const blankLine = () => ({
  clientKey: nextKey(),
  trim: null,
  item_name: '',
  color: '',
  gsm: '',
  roll_width: '',
  layer: '',
  quantity: '',
  rate: '',
  unit: '',
  property_values: {},
});

const blankStyle = () => ({
  clientKey: nextKey(),
  style_name: '',
  fabricLines: [blankLine()],
  trimLines: [blankLine()],
});

const mapLine = (line = {}) => ({
  clientKey: nextKey(),
  trim: line.trim || null,
  item_name: line.item_name || '',
  color: line.color || '',
  gsm: line.gsm || '',
  roll_width: line.roll_width || '',
  layer: line.layer || '',
  quantity: trimDecimal(line.quantity),
  rate: trimDecimal(line.rate),
  unit: line.unit || '',
  property_values: line.property_values && typeof line.property_values === 'object' ? line.property_values : {},
});

const linesFromCategories = (categories, fabric) => {
  const rows = [];
  (categories || []).forEach((category) => {
    if (isFabricCategory(category.name) !== fabric) return;
    (category.lines || []).forEach((line) => rows.push(mapLine(line)));
  });
  return rows.length ? rows : [blankLine()];
};

const todayISO = () => {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
};

const fromApi = (data) => ({
  customer: data.customer || null,
  company_name: data.company_name || '',
  priced_on: data.priced_on || todayISO(),
  status: data.status || 'saved',
  styles: (data.styles?.length ? data.styles : [{ style_name: '', categories: [] }]).map((style) => ({
    clientKey: nextKey(),
    style_name: style.style_name || '',
    fabricLines: linesFromCategories(style.categories, true),
    trimLines: linesFromCategories(style.categories, false),
  })),
});

const sumLines = (lines) => (lines || []).reduce((sum, line) => sum + lineCost(line), 0);

const styleTotal = (style) => sumLines(style.fabricLines) + sumLines(style.trimLines);

const lineHasContent = (line) => Boolean(
  line.trim
  || line.item_name.trim()
  || line.color.trim()
  || String(line.gsm || '').trim()
  || String(line.roll_width || '').trim()
  || String(line.layer || '').trim()
  || line.quantity !== ''
  || line.rate !== ''
  || line.unit.trim()
  || Object.values(line.property_values || {}).some((value) => String(value || '').trim()),
);

const errText = (error) => {
  const data = error.response?.data;
  if (!data) return error.message || 'Save failed';
  if (typeof data === 'string') return data;
  if (data.detail) return String(data.detail);
  if (data.styles) return Array.isArray(data.styles) ? data.styles.join(' ') : String(data.styles);
  return 'Save failed';
};

const millTexture = {
  backgroundColor: warm.canvas,
  backgroundImage: `
    radial-gradient(ellipse 80% 60% at 0% -10%, ${alpha(accent.main, 0.18)}, transparent 58%),
    radial-gradient(ellipse 55% 45% at 100% 0%, ${alpha('#b45309', 0.14)}, transparent 52%),
    radial-gradient(ellipse 40% 30% at 70% 100%, ${alpha(spectrum.cyan, 0.1)}, transparent 60%),
    repeating-linear-gradient(-11deg, ${alpha(slate[800], 0.028)} 0 1px, transparent 1px 7px),
    radial-gradient(circle at 1px 1px, ${alpha(accent.dark, 0.09)} 1px, transparent 0)
  `,
  backgroundSize: 'auto, auto, auto, auto, 18px 18px',
};

const panelSx = (tone) => ({
  ...sectionPaperSx('alt', {
    p: 1.5,
    mb: 1.5,
    borderRadius: 3,
    borderWidth: '1px',
    borderStyle: 'solid',
    borderColor: alpha(tone, 0.22),
    borderTopWidth: 4,
    borderTopColor: tone,
  }),
});

const headCellSx = {
  fontSize: '0.68rem',
  fontWeight: 800,
  letterSpacing: '0.06em',
  textTransform: 'uppercase',
  py: 1.1,
  whiteSpace: 'nowrap',
};

const toneHead = (tone) => ({
  ...headCellSx,
  color: tone,
  bgcolor: alpha(tone, 0.1),
  borderBottom: `2px solid ${alpha(tone, 0.4)}`,
});

const bodyCellSx = {
  borderBottom: `1px solid ${slate[100]}`,
  py: 0.35,
  px: 0.75,
  verticalAlign: 'middle',
};

const fieldSx = {
  m: 0,
  '& .MuiInputBase-root': {
    fontSize: '0.8125rem',
    fontWeight: 500,
    bgcolor: '#fff',
  },
  '& .MuiOutlinedInput-input': {
    py: '6px',
  },
};

const filterLibrary = (options, { inputValue }) => {
  const input = inputValue.trim().toLowerCase();
  const filtered = !input
    ? options
    : options.filter((option) => option.name.toLowerCase().includes(input));
  if (input && !options.some((option) => option.name.toLowerCase() === input)) {
    filtered.push({ __create: true, id: `__create__${input}`, name: inputValue.trim() });
  }
  return filtered;
};

const propertyValuesForTrim = (trim) => {
  const values = {};
  const defaults = trim?.default_property_values || {};
  (trim?.properties || []).forEach((prop) => {
    const name = String(prop?.name || '').trim();
    if (!name) return;
    const match = Object.keys(defaults).find((key) => key.toLowerCase() === name.toLowerCase());
    values[name] = match == null || defaults[match] == null ? '' : String(defaults[match]);
  });
  return values;
};

const colorPropertyName = (trim) => {
  const prop = (trim?.properties || []).find((item) => /^colou?r$/i.test(String(item?.name || '').trim()));
  return prop ? String(prop.name).trim() : '';
};

function UnitField({ value, onChange }) {
  const shown = String(value || '');
  const chars = Math.max(shown.length, 10) + 1;
  return (
    <Autocomplete
      freeSolo
      size="small"
      options={UNIT_OPTIONS}
      value={shown}
      onInputChange={(_, next, reason) => {
        if (reason === 'input' || reason === 'clear') onChange(next);
      }}
      onChange={(_, next) => onChange(typeof next === 'string' ? next : '')}
      sx={{ minWidth: `${chars}ch` }}
      renderInput={(params) => (
        <TextField
          {...params}
          placeholder="per meter"
          sx={{
            ...fieldSx,
            minWidth: `${chars}ch`,
            '& .MuiAutocomplete-input': {
              textOverflow: 'clip',
              width: `${chars}ch !important`,
              minWidth: `${chars}ch !important`,
            },
          }}
          inputProps={{
            ...params.inputProps,
            size: chars,
            title: shown || undefined,
          }}
        />
      )}
    />
  );
}

function TrimProperties({ trim, values, onChange }) {
  const props = (trim?.properties || []).filter((prop) => String(prop?.name || '').trim());
  if (!trim || !props.length) return null;
  const shown = { ...propertyValuesForTrim(trim), ...(values || {}) };
  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mt: 0.75 }}>
      {props.map((prop) => {
        const name = String(prop.name).trim();
        const label = formatTrimPropertyLabel(prop);
        return (
          <TextField
            key={name}
            size="small"
            label={label}
            value={shown[name] ?? ''}
            onChange={(event) => onChange({ ...shown, [name]: event.target.value })}
            sx={{
              ...fieldSx,
              width: Math.max(128, Math.min(280, (String(shown[name] || label).length + 4) * 8)),
            }}
          />
        );
      })}
    </Box>
  );
}

function LibraryField({ line, options, placeholder, onPick, onType, onCreate }) {
  const selected = options.find((trim) => trim.id === line.trim)
    || (line.trim ? { id: line.trim, name: line.item_name, category: '' } : null);
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5 }}>
      <Autocomplete
        freeSolo
        options={options}
        value={selected}
        inputValue={line.item_name}
        filterOptions={filterLibrary}
        getOptionLabel={(option) => (typeof option === 'string' ? option : option.name || '')}
        isOptionEqualToValue={(option, value) => option.id === value.id}
        onInputChange={(_, value, reason) => {
          if (reason === 'input' || reason === 'clear') onType(value);
        }}
        onChange={(_, option) => {
          if (!option || typeof option === 'string') return;
          if (option.__create) onCreate(option.name);
          else onPick(option);
        }}
        sx={{ flex: 1, minWidth: 0 }}
        renderOption={(props, option) => (
          option.__create ? (
            <Box component="li" {...props} sx={{ display: 'flex', alignItems: 'center', gap: 0.75, color: '#7c3aed' }}>
              <LibraryAdd sx={{ fontSize: 17 }} />
              <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: 'inherit' }}>
                {`Create "${option.name}"`}
              </Typography>
            </Box>
          ) : (
            <Box component="li" {...props}>
              <Typography sx={{ fontSize: '0.82rem', fontWeight: 600 }}>{option.name}</Typography>
              {option.category && (
                <Chip label={option.category} size="small" sx={{ mt: 0.25, height: 18, fontSize: '0.62rem', fontWeight: 700 }} />
              )}
            </Box>
          )
        )}
        renderInput={(params) => (
          <TextField {...params} size="small" placeholder={placeholder} sx={fieldSx} />
        )}
      />
      <Tooltip title="Create in trim library">
        <IconButton size="small" onClick={() => onCreate(line.item_name)} sx={{ color: '#7c3aed', mt: 0.25 }}>
          <LibraryAdd fontSize="small" />
        </IconButton>
      </Tooltip>
    </Box>
  );
}

function rowActions(index, onInsert, onRemove, lineKey) {
  return (
    <Stack direction="row" spacing={0.25} justifyContent="flex-end">
      <Tooltip title="Insert row below">
        <IconButton size="small" color="primary" onClick={() => onInsert(index)}>
          <Add fontSize="small" />
        </IconButton>
      </Tooltip>
      <Tooltip title="Remove row">
        <IconButton size="small" color="error" onClick={() => onRemove(lineKey)}>
          <Delete fontSize="small" />
        </IconButton>
      </Tooltip>
    </Stack>
  );
}

function FabricSection({ lines, onAdd, onInsert, onRemove, onPatch }) {
  return (
    <Paper elevation={0} sx={panelSx(accent.main)}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 0.5 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 800, fontSize: '0.95rem', color: accent.dark }}>Fabric</Typography>
          <Typography sx={{ fontSize: '0.75rem', color: slate[500], mt: 0.25 }}>
            Composition, colour, GSM, roll width, and whether the layer is outer or inner.
          </Typography>
        </Box>
        <Typography sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: slate[800] }}>
          {money(sumLines(lines))}
        </Typography>
        <Button size="small" variant="contained" startIcon={<Add />} onClick={onAdd} sx={{ fontWeight: 700, textTransform: 'none' }}>
          Add row
        </Button>
      </Box>
      <Box sx={{ overflowX: 'auto', border: `1px solid ${slate[200]}`, borderRadius: 1.5, mt: 1.5, bgcolor: '#fff' }}>
        <Table size="small" sx={{ minWidth: 1180 }}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ ...toneHead(accent.main), width: 120 }}>Layer</TableCell>
              <TableCell sx={{ ...toneHead(accent.main), width: '24%' }}>Composition</TableCell>
              <TableCell sx={{ ...toneHead(accent.main), width: '14%' }}>Color</TableCell>
              <TableCell sx={{ ...toneHead(accent.main), width: 90 }}>GSM</TableCell>
              <TableCell sx={{ ...toneHead(accent.main), width: 120 }}>Roll W (CMS)</TableCell>
              <TableCell sx={{ ...toneHead(accent.main), width: 100 }} align="right">Total qty</TableCell>
              <TableCell sx={{ ...toneHead(accent.main), width: 100 }} align="right">Rate</TableCell>
              <TableCell sx={{ ...toneHead(accent.main), minWidth: 180 }}>Unit</TableCell>
              <TableCell sx={{ ...toneHead(accent.main), width: 90 }} align="right">Cost</TableCell>
              <TableCell sx={{ ...toneHead(accent.main), width: 76 }} />
            </TableRow>
          </TableHead>
          <TableBody>
            {lines.map((line, index) => (
              <TableRow key={line.clientKey} hover sx={{ bgcolor: index % 2 ? alpha(slate[50], 0.7) : '#fff' }}>
                <TableCell sx={bodyCellSx}>
                  <TextField
                    select
                    size="small"
                    fullWidth
                    value={line.layer || ''}
                    onChange={(event) => onPatch(line.clientKey, { layer: event.target.value })}
                    sx={fieldSx}
                  >
                    <MenuItem value="">—</MenuItem>
                    <MenuItem value="Outer">Outer</MenuItem>
                    <MenuItem value="Inner">Inner</MenuItem>
                  </TextField>
                </TableCell>
                <TableCell sx={bodyCellSx}>
                  <TextField
                    size="small"
                    fullWidth
                    placeholder="300D coated fabric"
                    value={line.item_name}
                    onChange={(event) => onPatch(line.clientKey, { item_name: event.target.value })}
                    sx={fieldSx}
                  />
                </TableCell>
                <TableCell sx={bodyCellSx}>
                  <TextField
                    size="small"
                    fullWidth
                    placeholder="Color"
                    value={line.color}
                    onChange={(event) => onPatch(line.clientKey, { color: event.target.value })}
                    sx={fieldSx}
                  />
                </TableCell>
                <TableCell sx={bodyCellSx}>
                  <TextField
                    size="small"
                    fullWidth
                    placeholder="180"
                    value={line.gsm}
                    onChange={(event) => onPatch(line.clientKey, { gsm: event.target.value })}
                    sx={fieldSx}
                  />
                </TableCell>
                <TableCell sx={bodyCellSx}>
                  <TextField
                    size="small"
                    fullWidth
                    placeholder="150"
                    value={line.roll_width}
                    onChange={(event) => onPatch(line.clientKey, { roll_width: event.target.value })}
                    sx={fieldSx}
                  />
                </TableCell>
                <TableCell sx={bodyCellSx}>
                  <TextField
                    size="small"
                    fullWidth
                    placeholder="0"
                    value={line.quantity}
                    onChange={(event) => onPatch(line.clientKey, { quantity: event.target.value })}
                    sx={fieldSx}
                    inputProps={{ inputMode: 'decimal', style: { textAlign: 'right' } }}
                  />
                </TableCell>
                <TableCell sx={bodyCellSx}>
                  <TextField
                    size="small"
                    fullWidth
                    placeholder="0"
                    value={line.rate}
                    onChange={(event) => onPatch(line.clientKey, { rate: event.target.value })}
                    sx={fieldSx}
                    inputProps={{ inputMode: 'decimal', style: { textAlign: 'right' } }}
                  />
                </TableCell>
                <TableCell sx={{ ...bodyCellSx, minWidth: 180 }}>
                  <UnitField
                    value={line.unit}
                    onChange={(unit) => onPatch(line.clientKey, { unit })}
                  />
                </TableCell>
                <TableCell align="right" sx={bodyCellSx}>
                  <Typography sx={{ fontWeight: 800, fontSize: '0.84rem', fontVariantNumeric: 'tabular-nums' }}>
                    {money(lineCost(line))}
                  </Typography>
                </TableCell>
                <TableCell sx={bodyCellSx}>
                  {rowActions(index, onInsert, onRemove, line.clientKey)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Box>
    </Paper>
  );
}

function CostSection({
  title,
  hint,
  lines,
  options,
  placeholder,
  createCategory,
  onAdd,
  onInsert,
  onRemove,
  onPatch,
  onCreate,
}) {
  const total = sumLines(lines);
  const tone = '#b45309';
  return (
    <Paper elevation={0} sx={panelSx(tone)}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 0.5 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography sx={{ fontWeight: 800, fontSize: '0.95rem', color: tone }}>{title}</Typography>
          <Typography sx={{ fontSize: '0.75rem', color: slate[500], mt: 0.25 }}>{hint}</Typography>
        </Box>
        <Typography sx={{ fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: slate[800] }}>
          {money(total)}
        </Typography>
        <Button size="small" variant="contained" startIcon={<Add />} onClick={onAdd} sx={{ fontWeight: 700, textTransform: 'none' }}>
          Add row
        </Button>
      </Box>
      <Box sx={{ overflowX: 'auto', border: `1px solid ${slate[200]}`, borderRadius: 1.5, mt: 1.5, bgcolor: '#fff' }}>
        <Table size="small" sx={{ minWidth: 920 }}>
          <TableHead>
            <TableRow>
              <TableCell sx={{ ...toneHead(tone), width: '34%' }}>Trim</TableCell>
              <TableCell sx={{ ...toneHead(tone), width: '14%' }}>Color</TableCell>
              <TableCell sx={{ ...toneHead(tone), width: '12%' }} align="right">Total qty</TableCell>
              <TableCell sx={{ ...toneHead(tone), width: '12%' }} align="right">Rate</TableCell>
              <TableCell sx={{ ...toneHead(tone), minWidth: 180 }}>Unit</TableCell>
              <TableCell sx={{ ...toneHead(tone), width: '10%' }} align="right">Cost</TableCell>
              <TableCell sx={{ ...toneHead(tone), width: 76 }} />
            </TableRow>
          </TableHead>
          <TableBody>
            {lines.map((line, index) => {
              const master = options.find((trim) => trim.id === line.trim);
              const colorOnTrim = colorPropertyName(master);
              const rowCellSx = {
                ...bodyCellSx,
                py: 1.1,
                borderBottom: index === lines.length - 1 ? 'none' : `2px solid ${slate[400]}`,
              };
              return (
              <TableRow key={line.clientKey} hover sx={{ bgcolor: index % 2 ? alpha('#b45309', 0.045) : '#fff' }}>
                <TableCell sx={{ ...rowCellSx, minWidth: 240 }}>
                  <LibraryField
                    line={line}
                    options={options}
                    placeholder={placeholder}
                    onType={(value) => {
                      const same = value.trim().toLowerCase() === line.item_name.trim().toLowerCase();
                      onPatch(line.clientKey, {
                        item_name: value,
                        trim: same ? line.trim : null,
                        property_values: same ? line.property_values : {},
                      });
                    }}
                    onPick={(trim) => {
                      const values = propertyValuesForTrim(trim);
                      const colorName = colorPropertyName(trim);
                      if (colorName && !String(values[colorName] || '').trim() && line.color.trim()) {
                        values[colorName] = line.color.trim();
                      }
                      onPatch(line.clientKey, {
                        trim: trim.id,
                        item_name: trim.name,
                        unit: line.unit || trim.default_unit || '',
                        color: colorName ? '' : line.color,
                        property_values: values,
                      });
                    }}
                    onCreate={(name) => onCreate(line.clientKey, name || line.item_name, createCategory)}
                  />
                  <TrimProperties
                    trim={master}
                    values={line.property_values}
                    onChange={(property_values) => onPatch(line.clientKey, { property_values })}
                  />
                </TableCell>
                <TableCell sx={rowCellSx}>
                  {colorOnTrim ? null : (
                    <TextField
                      size="small"
                      fullWidth
                      placeholder="Color"
                      value={line.color}
                      onChange={(event) => onPatch(line.clientKey, { color: event.target.value })}
                      sx={fieldSx}
                    />
                  )}
                </TableCell>
                <TableCell sx={rowCellSx}>
                  <TextField
                    size="small"
                    fullWidth
                    placeholder="0"
                    value={line.quantity}
                    onChange={(event) => onPatch(line.clientKey, { quantity: event.target.value })}
                    sx={fieldSx}
                    inputProps={{ inputMode: 'decimal', style: { textAlign: 'right' } }}
                  />
                </TableCell>
                <TableCell sx={rowCellSx}>
                  <TextField
                    size="small"
                    fullWidth
                    placeholder="0"
                    value={line.rate}
                    onChange={(event) => onPatch(line.clientKey, { rate: event.target.value })}
                    sx={fieldSx}
                    inputProps={{ inputMode: 'decimal', style: { textAlign: 'right' } }}
                  />
                </TableCell>
                <TableCell sx={{ ...rowCellSx, minWidth: 180 }}>
                  <UnitField
                    value={line.unit}
                    onChange={(unit) => onPatch(line.clientKey, { unit })}
                  />
                </TableCell>
                <TableCell align="right" sx={rowCellSx}>
                  <Typography sx={{ fontWeight: 800, fontSize: '0.84rem', fontVariantNumeric: 'tabular-nums' }}>
                    {money(lineCost(line))}
                  </Typography>
                </TableCell>
                <TableCell sx={rowCellSx}>
                  {rowActions(index, onInsert, onRemove, line.clientKey)}
                </TableCell>
              </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Box>
    </Paper>
  );
}

function TotalTile({ label, value, tone }) {
  return (
    <Box sx={{
      flex: '1 1 150px',
      px: 1.75,
      py: 1.4,
      borderRadius: 2,
      position: 'relative',
      overflow: 'hidden',
      border: `1px solid ${alpha(tone, 0.28)}`,
      bgcolor: alpha(tone, 0.08),
      backgroundImage: `
        radial-gradient(circle at 100% 0%, ${alpha(tone, 0.22)}, transparent 55%),
        radial-gradient(circle at 1px 1px, ${alpha(tone, 0.18)} 1px, transparent 0)
      `,
      backgroundSize: 'auto, 14px 14px',
      boxShadow: `inset 0 1px 0 ${alpha('#fff', 0.7)}`,
    }}>
      <Typography sx={{ fontSize: '0.68rem', fontWeight: 800, letterSpacing: '0.08em', textTransform: 'uppercase', color: tone }}>
        {label}
      </Typography>
      <Typography sx={{ fontWeight: 800, fontSize: '1.2rem', fontVariantNumeric: 'tabular-nums', mt: 0.35, color: slate[900] }}>
        {money(value)}
      </Typography>
    </Box>
  );
}

export default function PricingStudioEditorPage() {
  const { id } = useParams();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const [sheet, setSheet] = useState(() => ({
    customer: null,
    company_name: '',
    priced_on: todayISO(),
    status: 'saved',
    styles: [blankStyle()],
  }));
  const [activeKey, setActiveKey] = useState(sheet.styles[0].clientKey);
  const [loading, setLoading] = useState(!isNew);
  const [saving, setSaving] = useState(false);
  const [trims, setTrims] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [styleNames, setStyleNames] = useState([]);
  const [companyNames, setCompanyNames] = useState([]);
  const [createTrim, setCreateTrim] = useState(null);
  const styleNameRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [trimRows, customerRows, styleRes, companyRes] = await Promise.all([
          fetchPages((page) => ordersAPI.getTrimsMaster({ page })),
          fetchPages((page) => customersAPI.getAll({ page })),
          ordersAPI.getPricingStyleNames(),
          ordersAPI.getPricingCompanyNames(),
        ]);
        if (cancelled) return;
        setTrims(trimRows);
        setCustomers(customerRows);
        setStyleNames(asList(styleRes.data));
        setCompanyNames(asList(companyRes.data));
      } catch (error) {
        console.error(error);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (isNew) return undefined;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await ordersAPI.getPricingSheet(id);
        if (cancelled) return;
        const next = fromApi(res.data);
        setSheet(next);
        setActiveKey(next.styles[0]?.clientKey);
      } catch (error) {
        if (!cancelled) alert(errText(error));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [id, isNew]);

  const active = sheet.styles.find((style) => style.clientKey === activeKey) || sheet.styles[0];

  const companyOptions = useMemo(() => {
    const map = new Map();
    customers.forEach((customer) => {
      const label = (customer.company_legal_name || customer.trading_name || '').trim();
      if (label) map.set(label.toLowerCase(), { label, customerId: customer.id });
    });
    companyNames.forEach((name) => {
      const label = String(name || '').trim();
      if (label && !map.has(label.toLowerCase())) {
        map.set(label.toLowerCase(), { label, customerId: null });
      }
    });
    return [...map.values()];
  }, [customers, companyNames]);

  const styleOptions = useMemo(() => {
    const names = new Set(styleNames.map((name) => String(name)));
    sheet.styles.forEach((style) => {
      const name = style.style_name.trim();
      if (name) names.add(name);
    });
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [styleNames, sheet.styles]);

  const trimOptions = useMemo(() => [...trims].sort((a, b) => {
    const rank = Number(isFabricTrim(a)) - Number(isFabricTrim(b));
    if (rank !== 0) return rank;
    return String(a.name).localeCompare(String(b.name));
  }), [trims]);

  const grandTotal = useMemo(
    () => sheet.styles.reduce((sum, style) => sum + styleTotal(style), 0),
    [sheet.styles],
  );

  const patchStyle = (styleKey, recipe) => {
    setSheet((prev) => ({
      ...prev,
      styles: prev.styles.map((style) => (style.clientKey === styleKey ? recipe(style) : style)),
    }));
  };

  const patchLines = (styleKey, field, lineKey, patch) => {
    patchStyle(styleKey, (style) => ({
      ...style,
      [field]: style[field].map((line) => (line.clientKey === lineKey ? { ...line, ...patch } : line)),
    }));
  };

  const addLine = (styleKey, field) => {
    patchStyle(styleKey, (style) => ({ ...style, [field]: [...style[field], blankLine()] }));
  };

  const insertLine = (styleKey, field, index) => {
    patchStyle(styleKey, (style) => ({
      ...style,
      [field]: [...style[field].slice(0, index + 1), blankLine(), ...style[field].slice(index + 1)],
    }));
  };

  const removeLine = (styleKey, field, lineKey) => {
    patchStyle(styleKey, (style) => ({
      ...style,
      [field]: style[field].filter((line) => line.clientKey !== lineKey),
    }));
  };

  const addStyle = () => {
    const style = blankStyle();
    setSheet((prev) => ({ ...prev, styles: [...prev.styles, style] }));
    setActiveKey(style.clientKey);
    setTimeout(() => styleNameRef.current?.focus(), 0);
  };

  const removeStyle = (styleKey) => {
    if (sheet.styles.length === 1) return;
    if (!window.confirm('Remove this style from the sheet?')) return;
    setSheet((prev) => {
      const styles = prev.styles.filter((style) => style.clientKey !== styleKey);
      setActiveKey(styles[0].clientKey);
      return { ...prev, styles };
    });
  };

  const onTrimSaved = (saved) => {
    if (!saved?.id || !createTrim) return;
    setTrims((prev) => (
      prev.some((trim) => trim.id === saved.id)
        ? prev.map((trim) => (trim.id === saved.id ? saved : trim))
        : [...prev, saved]
    ));
    const values = propertyValuesForTrim(saved);
    const colorName = colorPropertyName(saved);
    const style = sheet.styles.find((row) => row.clientKey === createTrim.styleKey);
    const line = style?.[createTrim.field]?.find((row) => row.clientKey === createTrim.lineKey);
    if (colorName && !String(values[colorName] || '').trim() && line?.color?.trim()) {
      values[colorName] = line.color.trim();
    }
    patchLines(createTrim.styleKey, createTrim.field, createTrim.lineKey, {
      trim: saved.id,
      item_name: saved.name || createTrim.name,
      unit: saved.default_unit || '',
      ...(colorName ? { color: '' } : {}),
      property_values: values,
    });
    setCreateTrim(null);
  };

  const serializeLines = (lines) => lines.filter(lineHasContent).map((line, index) => ({
    trim: line.trim,
    item_name: line.item_name.trim(),
    color: Object.keys(line.property_values || {}).some((key) => /^colou?r$/i.test(key))
      ? ''
      : line.color.trim(),
    gsm: String(line.gsm || '').trim(),
    roll_width: String(line.roll_width || '').trim(),
    layer: String(line.layer || '').trim(),
    quantity: line.quantity === '' ? 0 : num(line.quantity),
    rate: line.rate === '' ? 0 : num(line.rate),
    unit: line.unit.trim(),
    property_values: line.property_values || {},
    sort_order: index,
  }));

  const save = async (asDraft = false) => {
    const company = sheet.company_name.trim();
    if (!asDraft && !company) {
      alert('Add the company this pricing is for.');
      return;
    }
    if (!asDraft) {
      const seen = new Set();
      for (const style of sheet.styles) {
        const name = style.style_name.trim();
        if (!name) {
          alert('Each style needs a name.');
          setActiveKey(style.clientKey);
          return;
        }
        const key = name.replace(/\s+/g, ' ').toLowerCase();
        if (seen.has(key)) {
          alert(`Style "${name}" is already on this sheet.`);
          setActiveKey(style.clientKey);
          return;
        }
        seen.add(key);
        const missing = style.trimLines.find((line) => lineHasContent(line) && !line.trim);
        if (missing) {
          alert(`"${missing.item_name || 'This line'}" is not in the trim library. Create it before saving.`);
          setActiveKey(style.clientKey);
          return;
        }
      }
    }

    const payload = {
      customer: sheet.customer,
      company_name: company,
      priced_on: sheet.priced_on || todayISO(),
      status: asDraft ? 'draft' : 'saved',
      notes: '',
      styles: sheet.styles.map((style, styleIndex) => ({
        style_name: style.style_name.trim(),
        sort_order: styleIndex,
        categories: [
          { name: 'Fabric', sort_order: 0, lines: serializeLines(style.fabricLines) },
          { name: 'Trims', sort_order: 1, lines: serializeLines(style.trimLines) },
        ],
      })),
    };

    setSaving(true);
    try {
      const currentName = (sheet.styles.find((style) => style.clientKey === activeKey)?.style_name || '')
        .trim()
        .toLowerCase();
      const res = isNew
        ? await ordersAPI.createPricingSheet(payload)
        : await ordersAPI.updatePricingSheet(id, payload);
      const next = fromApi(res.data);
      setSheet(next);
      const match = next.styles.find((style) => style.style_name.trim().toLowerCase() === currentName);
      setActiveKey((match || next.styles[0])?.clientKey);
      setStyleNames((prev) => [...new Set([...prev, ...next.styles.map((style) => style.style_name)])]);
      if (company && !companyNames.some((name) => name.toLowerCase() === company.toLowerCase())) {
        setCompanyNames((prev) => [...prev, company]);
      }
      if (isNew && res.data?.id) navigate(`/pricing/${res.data.id}`, { replace: true });
    } catch (error) {
      alert(errText(error));
    } finally {
      setSaving(false);
    }
  };

  const removeSheet = async () => {
    if (isNew || !window.confirm('Delete this pricing sheet?')) return;
    try {
      await ordersAPI.deletePricingSheet(id);
      navigate('/pricing');
    } catch (error) {
      alert(errText(error));
    }
  };

  if (loading || !active) {
    return (
      <Box>
        <PageHeader title="Pricing sheet" />
        <Typography color="text.secondary">Loading pricing sheet…</Typography>
      </Box>
    );
  }

  return (
    <Box sx={{ ...millTexture, mx: { xs: -1, sm: -2 }, px: { xs: 1, sm: 2 }, py: 2, borderRadius: 3 }}>
      <PageHeader
        kicker="Pricing Studio"
        title={active.style_name.trim() || 'New pricing'}
        subtitle={sheet.company_name.trim() || 'Add the company, then cost fabric and trims for each style.'}
        compact
        actions={(
          <Stack direction="row" spacing={1}>
            <Button startIcon={<ArrowBack />} onClick={() => navigate('/pricing')}>All sheets</Button>
            {!isNew && <Button color="error" onClick={removeSheet}>Delete</Button>}
            <Button variant="outlined" onClick={() => save(true)} disabled={saving}>Save draft</Button>
            <Button variant="contained" onClick={() => save(false)} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
          </Stack>
        )}
      />

      <Paper elevation={0} sx={sectionPaperSx('plain', { p: 0, mb: 2.5, borderRadius: 3, overflow: 'hidden' })}>
        <Box sx={{
          display: 'flex',
          gap: 1.25,
          p: { xs: 1.5, md: 2 },
          alignItems: 'center',
          flexWrap: 'wrap',
          bgcolor: warm[50],
          backgroundImage: `
            radial-gradient(ellipse 70% 80% at 0% 0%, ${alpha(accent.main, 0.07)}, transparent 60%),
            repeating-linear-gradient(-12deg, ${alpha(slate[800], 0.025)} 0 1px, transparent 1px 8px)
          `,
        }}>
          <Box sx={{
            width: 56,
            height: 56,
            borderRadius: 2,
            display: 'grid',
            placeItems: 'center',
            flexShrink: 0,
            bgcolor: '#fff',
            color: accent.dark,
            border: `1px solid ${alpha(accent.main, 0.22)}`,
            fontWeight: 800,
            fontSize: '1.05rem',
            letterSpacing: '0.03em',
          }}>
            {sheet.company_name.trim()
              ? sheet.company_name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]).join('').toUpperCase()
              : <Business sx={{ fontSize: 26, color: accent.main }} />}
          </Box>
          <Box sx={{ flex: '1 1 280px', minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: slate[500], mb: 0.75 }}>
              Company
            </Typography>
            <Autocomplete
              freeSolo
              fullWidth
              options={companyOptions}
              value={sheet.company_name}
              getOptionLabel={(option) => (typeof option === 'string' ? option : option.label)}
              isOptionEqualToValue={(option, value) => (
                (typeof option === 'string' ? option : option.label)
                === (typeof value === 'string' ? value : value?.label)
              )}
              onChange={(_, value) => {
                if (value && typeof value === 'object') {
                  setSheet((prev) => ({ ...prev, customer: value.customerId, company_name: value.label }));
                  return;
                }
                setSheet((prev) => ({ ...prev, customer: null, company_name: value || '' }));
              }}
              onInputChange={(_, value, reason) => {
                if (reason === 'input') setSheet((prev) => ({ ...prev, customer: null, company_name: value }));
              }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  size="small"
                  placeholder="Select a buyer or type a company"
                  sx={{
                    bgcolor: '#fff',
                    borderRadius: 1.5,
                    '& .MuiInputBase-root': { fontSize: '0.95rem', fontWeight: 600, bgcolor: '#fff' },
                  }}
                />
              )}
            />
            <Typography sx={{ mt: 0.5, fontSize: '0.75rem', color: slate[500] }}>
              {sheet.customer ? 'Linked to a buyer on file' : 'This name is kept for the next sheet'}
            </Typography>
          </Box>
          <AppDateField
            size="small"
            label="Date"
            value={sheet.priced_on}
            onChange={(event) => setSheet((prev) => ({ ...prev, priced_on: event.target.value }))}
            InputLabelProps={{ shrink: true }}
            sx={{ width: 150, bgcolor: '#fff' }}
          />
          <Box sx={{
            px: 2,
            py: 1.25,
            borderRadius: 2,
            minWidth: 150,
            bgcolor: '#fff',
            border: `1px solid ${slate[200]}`,
          }}>
            <Typography sx={{ fontSize: '0.68rem', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: slate[500] }}>
              Sheet total
            </Typography>
            <Typography sx={{ fontWeight: 800, fontSize: '1.35rem', lineHeight: 1.2, mt: 0.35, color: slate[900], fontVariantNumeric: 'tabular-nums' }}>
              {money(grandTotal)}
            </Typography>
          </Box>
        </Box>

        <Box sx={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'stretch',
          gap: 1,
          px: 2,
          pt: 1.25,
        }}>
          {sheet.styles.map((style) => {
            const selected = style.clientKey === active.clientKey;
            return (
              <Box
                key={style.clientKey}
                onClick={() => {
                  setActiveKey(style.clientKey);
                  setTimeout(() => styleNameRef.current?.focus(), 0);
                }}
                sx={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 0.5,
                  maxWidth: '100%',
                  px: 1.25,
                  py: 0.85,
                  cursor: 'pointer',
                  borderRadius: 1.5,
                  border: '1px solid',
                  borderColor: selected ? alpha(accent.main, 0.45) : slate[200],
                  bgcolor: selected ? alpha(accent.main, 0.08) : '#fff',
                }}
              >
                <Typography sx={{
                  fontWeight: 700,
                  fontSize: '0.9rem',
                  lineHeight: 1.4,
                  whiteSpace: 'normal',
                  wordBreak: 'break-word',
                  color: selected ? accent.dark : slate[800],
                }}>
                  {style.style_name.trim() || 'New style'}
                </Typography>
                {sheet.styles.length > 1 && (
                  <IconButton
                    size="small"
                    onClick={(event) => {
                      event.stopPropagation();
                      removeStyle(style.clientKey);
                    }}
                    sx={{ color: slate[400], mt: -0.25 }}
                  >
                    <Delete sx={{ fontSize: 16 }} />
                  </IconButton>
                )}
              </Box>
            );
          })}
          <Button
            size="small"
            startIcon={<Add />}
            onClick={addStyle}
            sx={{ fontWeight: 700, textTransform: 'none', alignSelf: 'center' }}
          >
            Add style
          </Button>
        </Box>

        <Box sx={{ px: 2, pt: 1, pb: 1.5 }}>
          <Autocomplete
            freeSolo
            fullWidth
            options={styleOptions}
            value={active.style_name}
            onInputChange={(_, value, reason) => {
              if (reason === 'input' || reason === 'clear') {
                patchStyle(active.clientKey, (row) => ({ ...row, style_name: value }));
              }
            }}
            onChange={(_, value) => {
              patchStyle(active.clientKey, (row) => ({
                ...row,
                style_name: typeof value === 'string' ? value : '',
              }));
            }}
            renderInput={(params) => (
              <TextField
                {...params}
                inputRef={styleNameRef}
                size="small"
                label="Style name"
                placeholder="Storm Coat Jacket_OHW 3000"
                sx={{ bgcolor: '#fff' }}
              />
            )}
          />
        </Box>
      </Paper>

      <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" sx={{ mb: 1.5 }}>
        <TotalTile label="Fabric" value={sumLines(active.fabricLines)} tone={accent.main} />
        <TotalTile label="Trims" value={sumLines(active.trimLines)} tone="#b45309" />
        <TotalTile label="Style total" value={styleTotal(active)} tone={spectrum.indigo} />
        <TotalTile label="All styles" value={grandTotal} tone={spectrum.emerald} />
      </Stack>

      <FabricSection
        lines={active.fabricLines}
        onAdd={() => addLine(active.clientKey, 'fabricLines')}
        onInsert={(index) => insertLine(active.clientKey, 'fabricLines', index)}
        onRemove={(lineKey) => removeLine(active.clientKey, 'fabricLines', lineKey)}
        onPatch={(lineKey, patch) => patchLines(active.clientKey, 'fabricLines', lineKey, patch)}
      />

      <CostSection
        title="Trims"
        hint="Waistband, thread, tape, labels, and the rest of the BOM. Pick from the trim library."
        lines={active.trimLines}
        options={trimOptions}
        placeholder="Search trim library"
        createCategory=""
        onAdd={() => addLine(active.clientKey, 'trimLines')}
        onInsert={(index) => insertLine(active.clientKey, 'trimLines', index)}
        onRemove={(lineKey) => removeLine(active.clientKey, 'trimLines', lineKey)}
        onPatch={(lineKey, patch) => patchLines(active.clientKey, 'trimLines', lineKey, patch)}
        onCreate={(lineKey, name, category) => setCreateTrim({
          styleKey: active.clientKey,
          field: 'trimLines',
          lineKey,
          name,
          categoryName: category,
        })}
      />

      <AddTrimModal
        open={Boolean(createTrim)}
        onClose={() => setCreateTrim(null)}
        onSaved={onTrimSaved}
        initialName={createTrim?.name || ''}
        initialCategory={createTrim?.categoryName || ''}
      />
    </Box>
  );
}
