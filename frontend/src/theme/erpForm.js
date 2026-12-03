import React from 'react';
import { Box, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { accent, slate } from './appTheme';

export const erpPageSx = {
  mx: { xs: -2, sm: -3, md: -4 },
  mt: { xs: -2, sm: -3, md: -4 },
  mb: { xs: -5, md: -6 },
  px: { xs: 2, sm: 3, md: 4 },
  py: { xs: 2, sm: 2.5 },
  minHeight: 'calc(100vh - 76px)',
  bgcolor: '#f5f7f6',
};

export const erpSaveSx = {
  height: 36,
  px: 1.75,
  borderRadius: '8px',
  textTransform: 'none',
  fontWeight: 700,
  fontSize: '13.5px',
  boxShadow: 'none',
  bgcolor: '#1f8f4e',
  '&:hover': { bgcolor: '#187a42', boxShadow: 'none' },
};

export const erpGhostSx = {
  height: 36,
  px: 1.75,
  borderRadius: '8px',
  textTransform: 'none',
  fontWeight: 600,
  fontSize: '13.5px',
  color: '#3f4a44',
  borderColor: '#e3e6e4',
  bgcolor: '#fff',
  '&:hover': { borderColor: '#cfd5d1', bgcolor: '#fafafa' },
};

/** Flat panel for dense ERP screens. Reuse this instead of textured section papers. */
export const erpPanelSx = {
  bgcolor: '#fff',
  border: `1px solid ${slate[200]}`,
  borderRadius: '6px',
  boxShadow: 'none',
};

export const erpFieldLabelSx = {
  display: 'block',
  mb: '4px',
  fontSize: '12px',
  fontWeight: 600,
  lineHeight: '16px',
  color: slate[700],
};

const outline = (backgroundColor = '#fff') => ({
  borderRadius: '8px',
  fontSize: '13px',
  backgroundColor,
  boxShadow: `inset 0 1px 2px ${alpha(slate[900], 0.06)}`,
  '& fieldset': { borderColor: slate[300], borderWidth: '1.5px' },
  '&:hover fieldset': { borderColor: accent.main },
  '&.Mui-focused': {
    boxShadow: `0 0 0 3px ${alpha(accent.main, 0.22)}`,
    backgroundColor: '#fff',
  },
  '&.Mui-focused fieldset': { borderColor: accent.main, borderWidth: '1.5px' },
});

const inputText = {
  padding: '0 10px',
  height: '36px',
  boxSizing: 'border-box',
  fontSize: '13px',
  lineHeight: '36px',
};

/** Single-line field, 36px tall, label kept outside the control. */
export const erpInputSx = {
  '& .MuiOutlinedInput-root': {
    ...outline(),
    height: 36,
    '& .MuiOutlinedInput-input': inputText,
  },
};

export const erpNumericInputSx = {
  '& .MuiOutlinedInput-root': {
    ...outline(),
    height: 36,
    '& .MuiOutlinedInput-input': {
      ...inputText,
      padding: '0 8px',
      textAlign: 'right',
      fontWeight: 600,
      fontVariantNumeric: 'tabular-nums',
    },
  },
  '& input[type=number]': { MozAppearance: 'textfield' },
  '& input[type=number]::-webkit-outer-spin-button, & input[type=number]::-webkit-inner-spin-button': {
    WebkitAppearance: 'none',
    margin: 0,
  },
};

/** Read-only or derived value. Same height as an input, quieter surface. */
export const erpCalculatedInputSx = {
  '& .MuiOutlinedInput-root': {
    ...outline('#eef6fb'),
    height: 36,
    '& .MuiOutlinedInput-input': {
      ...inputText,
      fontWeight: 600,
      fontVariantNumeric: 'tabular-nums',
      color: slate[700],
    },
  },
};

export const erpCalculatedNumericSx = {
  '& .MuiOutlinedInput-root': {
    ...outline('#f3faf6'),
    height: 36,
    '& .MuiOutlinedInput-input': {
      ...inputText,
      padding: '0 8px',
      textAlign: 'right',
      fontWeight: 600,
      fontVariantNumeric: 'tabular-nums',
      color: slate[700],
    },
  },
};

export const erpComboSx = {
  '& .MuiOutlinedInput-root': {
    ...outline(),
    minHeight: 36,
    height: 'auto',
    py: '2px',
    '& .MuiOutlinedInput-input': {
      padding: '4px 8px',
      height: 'auto',
      fontSize: '13px',
    },
  },
};

/** Two-line item cell. Height stays locked so the row does not grow while typing. */
export const erpItemInputSx = {
  '& .MuiOutlinedInput-root': {
    ...outline(),
    height: 'auto',
    alignItems: 'flex-start',
    py: '6px',
    px: '8px',
    '& fieldset': { borderColor: slate[200] },
  },
  '& .MuiOutlinedInput-input, & textarea': {
    padding: '0 !important',
    lineHeight: '18px',
    height: '36px !important',
    minHeight: '36px !important',
    maxHeight: '36px !important',
    overflow: 'auto !important',
    fontSize: '13px',
    resize: 'none',
  },
};

export const erpSheetSx = {
  width: '100%',
  minWidth: 760,
  tableLayout: 'fixed',
  '& th': {
    bgcolor: '#e7f6ef',
    color: '#0f766e',
    fontSize: '12px',
    fontWeight: 600,
    letterSpacing: '0.01em',
    textTransform: 'none',
    py: 0.75,
    px: 1,
    lineHeight: 1.2,
    borderBottom: `1px solid ${slate[200]}`,
    whiteSpace: 'nowrap',
  },
  '& td': {
    py: 0.5,
    px: 0.75,
    verticalAlign: 'middle',
    borderBottom: `1px solid ${slate[100]}`,
  },
  '& tr:last-child td': { borderBottom: 0 },
};

export const erpCalcValueSx = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-end',
  minHeight: 36,
  px: 1,
  borderRadius: '6px',
  bgcolor: '#f3faf6',
  border: '1px solid #d7eee3',
  color: '#1c2420',
  fontSize: '13px',
  fontWeight: 600,
  fontVariantNumeric: 'tabular-nums',
};

export const erpButtonSx = {
  height: 36,
  borderRadius: '6px',
  boxShadow: 'none',
  fontWeight: 600,
  textTransform: 'none',
  px: 1.75,
  '&:hover': { boxShadow: 'none' },
};

export function ErpField({ label, required, children }) {
  return (
    <Box>
      {label ? (
        <Typography component="label" sx={erpFieldLabelSx}>
          {label}
          {required ? <Box component="span" sx={{ color: '#e11d48', ml: 0.25 }}>*</Box> : null}
        </Typography>
      ) : null}
      {children}
    </Box>
  );
}

export function ErpSection({ title, hint, action, icon, textured = false, children }) {
  return (
    <Box component="section" sx={{
      bgcolor: textured ? '#f4faf8' : '#fff',
      border: '1px solid #e6eae7',
      borderRadius: '12px',
      boxShadow: '0 1px 2px rgba(17, 24, 20, 0.04)',
      backgroundImage: textured ? `
        repeating-linear-gradient(-14deg, ${alpha('#0f766e', 0.055)} 0 1px, transparent 1px 8px),
        radial-gradient(circle at 1px 1px, ${alpha('#0f766e', 0.16)} 1px, transparent 0)
      ` : 'none',
      backgroundSize: 'auto, 16px 16px',
    }}>
      <Box sx={{
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'space-between',
        gap: 1.5,
        px: 2,
        pt: 1.75,
        pb: 1,
      }}>
        <Box sx={{ display: 'flex', gap: 1.25, minWidth: 0, alignItems: 'flex-start' }}>
          {icon ? (
            <Box sx={{
              width: 28,
              height: 28,
              mt: '1px',
              borderRadius: '8px',
              bgcolor: '#d7f3ea',
              color: '#0f766e',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              '& svg': { fontSize: 16 },
            }}>
              {icon}
            </Box>
          ) : null}
          <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: '15px', fontWeight: 700, color: '#0f766e', letterSpacing: '-0.015em', lineHeight: 1.25 }}>
              {title}
            </Typography>
            {hint ? (
              <Typography sx={{ fontSize: '12.5px', color: '#7b857f', lineHeight: 1.35, mt: '2px' }}>{hint}</Typography>
            ) : null}
          </Box>
        </Box>
        {action || null}
      </Box>
      <Box sx={{ px: 2, pb: 2, pt: 0.5 }}>{children}</Box>
    </Box>
  );
}
