import React, { useEffect, useState } from 'react';
import { IconButton, InputAdornment, TextField } from '@mui/material';
import { CalendarToday } from '@mui/icons-material';
import { formatDateDMY, parseToIso } from '../utils/formatDate';

/** Date entry that shows and accepts DD/MM/YYYY. A valid value is stored as YYYY-MM-DD. */
export default function AppDateField({
  value,
  onChange,
  InputLabelProps,
  InputProps,
  inputProps,
  placeholder = 'DD/MM/YYYY',
  ...rest
}) {
  const [text, setText] = useState(() => formatDateDMY(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setText(formatDateDMY(value));
  }, [value, focused]);

  const emit = (iso) => {
    onChange?.({ target: { value: iso } });
  };

  const commit = (raw) => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) {
      setText('');
      emit('');
      return;
    }
    const iso = parseToIso(trimmed);
    if (!iso) {
      setText(trimmed);
      if (trimmed !== (value || '')) emit(trimmed);
      return;
    }
    setText(formatDateDMY(iso));
    if (iso !== (value || '')) emit(iso);
  };

  return (
    <TextField
      {...rest}
      type="text"
      value={text}
      placeholder={placeholder}
      onChange={(event) => {
        const next = event.target.value;
        setText(next);
        const iso = parseToIso(next);
        emit(iso === null ? next : iso);
      }}
      onFocus={() => setFocused(true)}
      onBlur={(event) => {
        setFocused(false);
        commit(event.target.value);
      }}
      InputLabelProps={{ shrink: true, ...InputLabelProps }}
      inputProps={{ inputMode: 'numeric', ...inputProps }}
      InputProps={{
        ...InputProps,
        endAdornment: (
          <InputAdornment position="end">
            <IconButton component="label" size="small" tabIndex={-1} sx={{ position: 'relative', overflow: 'hidden', p: 0.4 }}>
              <CalendarToday sx={{ fontSize: 16 }} />
              <input
                type="date"
                value={value || ''}
                tabIndex={-1}
                aria-label="Open calendar"
                onChange={(event) => {
                  const iso = event.target.value;
                  setText(formatDateDMY(iso));
                  emit(iso);
                }}
                style={{
                  position: 'absolute',
                  inset: 0,
                  opacity: 0,
                  cursor: 'pointer',
                  width: '100%',
                  height: '100%',
                }}
              />
            </IconButton>
          </InputAdornment>
        ),
      }}
    />
  );
}
