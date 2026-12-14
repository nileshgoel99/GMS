import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Box, Paper, Stack, Typography, alpha } from '@mui/material';
import { CurrencyExchange } from '@mui/icons-material';
import { useTheme } from '@mui/material/styles';

const USD = '#0f766e';

const srOnly = {
  position: 'absolute',
  width: 1,
  height: 1,
  padding: 0,
  margin: '-1px',
  overflow: 'hidden',
  clip: 'rect(0, 0, 0, 0)',
  whiteSpace: 'nowrap',
  border: 0,
};

const formatUsd = (amount) => {
  const num = Number(amount) || 0;
  return `USD ${num.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const formatInr = (amount) => {
  const num = Number(amount) || 0;
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const formatRateDate = (value) => {
  const [year, month, day] = String(value || '').split('-');
  if (!year || !month || !day) return '';
  return `${day}/${month}/${year}`;
};

const compactUsd = (amount) => {
  const num = Number(amount) || 0;
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  const trim = (value) => (value >= 10 ? value.toFixed(0) : value.toFixed(1)).replace(/\.0$/, '');
  if (abs >= 1e6) return `${sign}$${trim(abs / 1e6)}m`;
  if (abs >= 1e3) return `${sign}$${trim(abs / 1e3)}k`;
  return `${sign}$${Math.round(abs)}`;
};

export const UsdInrRate = ({ rate }) => {
  const theme = useTheme();
  const known = Boolean(rate?.rate);
  const shownDate = formatRateDate(rate?.date);
  return (
    <Paper
      elevation={0}
      sx={{
        borderRadius: '12px',
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: 'background.paper',
        boxShadow: theme.shadows[1],
        px: { xs: 2, sm: 2.5 },
        py: 1.5,
      }}
    >
      <Stack direction="row" spacing={1.5} alignItems="center" justifyContent="space-between">
        <Stack direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 0 }}>
          <Box
            sx={{
              width: 40,
              height: 40,
              borderRadius: '10px',
              display: 'grid',
              placeItems: 'center',
              flexShrink: 0,
              bgcolor: alpha(USD, 0.1),
              color: USD,
              border: `1px solid ${alpha(USD, 0.22)}`,
            }}
          >
            <CurrencyExchange sx={{ fontSize: 22 }} />
          </Box>
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, letterSpacing: '0.04em' }}>
              USD / INR
            </Typography>
            <Typography className="font-numeric" sx={{ fontWeight: 700, fontSize: '1.2rem', letterSpacing: '-0.03em', lineHeight: 1.2 }}>
              {known ? `1 USD = ${formatInr(rate.rate)}` : 'Rate unavailable'}
            </Typography>
          </Box>
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'right', flexShrink: 0 }}>
          {known ? shownDate : ''}
        </Typography>
      </Stack>
    </Paper>
  );
};

const niceCeiling = (max) => {
  if (!(max > 0)) return 1;
  const exponent = Math.floor(Math.log10(max));
  const magnitude = 10 ** exponent;
  const fraction = max / magnitude;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * magnitude;
};

const orderWord = (count) => (count === 1 ? 'order' : 'orders');

const OrderReceiptsChart = ({ months = [], rate = null }) => {
  const theme = useTheme();
  const plotRef = useRef(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState(null);

  useEffect(() => {
    const node = plotRef.current;
    if (!node) return undefined;
    const observer = new ResizeObserver((entries) => {
      const next = Math.floor(entries[0].contentRect.width);
      if (next > 0) setWidth(next);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const series = useMemo(() => months.map((month) => ({
    ...month,
    value: Number(month.value) || 0,
    inr: Number(month.inr) || 0,
    count: Number(month.count) || 0,
  })), [months]);

  const total = series.reduce((sum, month) => sum + month.value, 0);
  const orderCount = series.reduce((sum, month) => sum + month.count, 0);
  const ceiling = niceCeiling(Math.max(...series.map((month) => month.value), 0));
  const color = USD;
  const height = 248;
  const pad = { top: 18, right: 8, bottom: 42, left: 58 };
  const plotW = Math.max(width - pad.left - pad.right, 0);
  const plotH = height - pad.top - pad.bottom;
  const slot = series.length ? plotW / series.length : 0;
  const barWidth = Math.max(6, Math.min(28, slot * 0.46));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((step) => ceiling * step);
  const active = hover != null ? series[hover] : null;

  const barX = (index) => pad.left + slot * index + (slot - barWidth) / 2;
  const barH = (value) => (value > 0 ? Math.max(3, (value / ceiling) * plotH) : 0);

  return (
    <Paper
      elevation={0}
      sx={{
        position: 'relative',
        borderRadius: '12px',
        overflow: 'hidden',
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: 'background.paper',
        boxShadow: theme.shadows[1],
        '&::before': {
          content: '""',
          position: 'absolute',
          left: 0,
          top: 0,
          bottom: 0,
          width: 3,
          bgcolor: color,
        },
      }}
    >
      <Box sx={{ p: { xs: 2.25, sm: 2.75 }, pl: { xs: 2.5, sm: 2.75 } }}>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={2}
          justifyContent="space-between"
          alignItems={{ xs: 'flex-start', sm: 'flex-end' }}
        >
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 600, letterSpacing: '-0.01em' }}>
              Orders received
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, maxWidth: 520 }}>
              {rate?.rate
                ? `Buyer purchase orders in US dollars. Rupee orders use 1 USD = ${formatInr(rate.rate)}. Cancelled orders are left out.`
                : 'Buyer purchase orders in US dollars. Cancelled orders are left out.'}
            </Typography>
          </Box>
          <Box sx={{ textAlign: { xs: 'left', sm: 'right' }, flexShrink: 0 }}>
            <Typography className="font-numeric" sx={{ fontWeight: 700, fontSize: '1.45rem', letterSpacing: '-0.03em', color, lineHeight: 1.1 }}>
              {formatUsd(total)}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ whiteSpace: 'nowrap' }}>
              {orderCount} {orderWord(orderCount)} in 12 months
            </Typography>
          </Box>
        </Stack>

        <Box ref={plotRef} sx={{ mt: 2.5, position: 'relative', minHeight: height }}>
          {width > 0 && series.length ? (
            <svg
              width={width}
              height={height}
              role="img"
              aria-label={`Orders received by month in US dollars. Total ${formatUsd(total)}.`}
            >
              <defs>
                <linearGradient id="receipt-bar-usd" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={color} stopOpacity="0.95" />
                  <stop offset="100%" stopColor={color} stopOpacity="0.55" />
                </linearGradient>
              </defs>
              {ticks.map((tick) => {
                const y = pad.top + plotH - (tick / ceiling) * plotH;
                return (
                  <g key={tick}>
                    <line
                      x1={pad.left}
                      x2={width - pad.right}
                      y1={y}
                      y2={y}
                      stroke={alpha(theme.palette.text.primary, tick === 0 ? 0.18 : 0.08)}
                    />
                    <text
                      x={pad.left - 8}
                      y={y + 4}
                      textAnchor="end"
                      fill={theme.palette.text.secondary}
                      fontSize="11"
                      fontFamily={theme.typography.fontFamily}
                    >
                      {compactUsd(tick)}
                    </text>
                  </g>
                );
              })}
              {series.map((month, index) => {
                const x = barX(index);
                const h = barH(month.value);
                const y = pad.top + plotH - h;
                const selected = hover === index;
                const showYear = index === 0 || month.year !== series[index - 1].year;
                return (
                  <g key={month.key}>
                    <rect
                      x={pad.left + slot * index}
                      y={pad.top}
                      width={slot}
                      height={plotH}
                      fill="transparent"
                      style={{ cursor: 'pointer' }}
                      onMouseEnter={() => setHover(index)}
                      onMouseLeave={() => setHover(null)}
                      onFocus={() => setHover(index)}
                      onBlur={() => setHover(null)}
                      tabIndex={0}
                      role="button"
                      aria-label={`${month.label} ${month.year}, ${formatUsd(month.value)}, ${month.count} ${orderWord(month.count)}`}
                    />
                    {h > 0 ? (
                      <rect
                        x={x}
                        y={y}
                        width={barWidth}
                        height={h}
                        rx={5}
                        fill={selected ? color : 'url(#receipt-bar-usd)'}
                        pointerEvents="none"
                      />
                    ) : null}
                    <text
                      x={pad.left + slot * index + slot / 2}
                      y={height - (showYear ? 16 : 10)}
                      textAnchor="middle"
                      fill={selected ? theme.palette.text.primary : theme.palette.text.secondary}
                      fontSize="11"
                      fontWeight={selected ? 700 : 500}
                      fontFamily={theme.typography.fontFamily}
                    >
                      {month.label}
                    </text>
                    {showYear ? (
                      <text
                        x={pad.left + slot * index + slot / 2}
                        y={height - 3}
                        textAnchor="middle"
                        fill={theme.palette.text.disabled}
                        fontSize="10"
                        fontFamily={theme.typography.fontFamily}
                      >
                        {month.year}
                      </text>
                    ) : null}
                  </g>
                );
              })}
            </svg>
          ) : null}

          {active ? (
            <Paper
              elevation={3}
              sx={{
                position: 'absolute',
                top: 8,
                left: Math.min(Math.max(barX(hover) + barWidth / 2 - 78, 8), Math.max(width - 172, 8)),
                px: 1.25,
                py: 0.85,
                borderRadius: '8px',
                pointerEvents: 'none',
                minWidth: 148,
                border: `1px solid ${alpha(color, 0.28)}`,
              }}
            >
              <Typography variant="caption" sx={{ fontWeight: 700, display: 'block' }}>
                {active.label} {active.year}
              </Typography>
              <Typography className="font-numeric" sx={{ fontWeight: 700, color, fontSize: '0.95rem' }}>
                {formatUsd(active.value)}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                {active.count} {orderWord(active.count)}
              </Typography>
              {active.inr > 0 ? (
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                  includes {formatInr(active.inr)}
                </Typography>
              ) : null}
            </Paper>
          ) : null}
        </Box>

        {series.length ? (
          <Box component="table" sx={srOnly}>
            <caption>Buyer purchase order value received each month</caption>
            <thead>
              <tr>
                <th>Month</th>
                <th>Value</th>
                <th>Orders</th>
              </tr>
            </thead>
            <tbody>
              {series.map((month) => (
                <tr key={month.key}>
                  <td>{month.label} {month.year}</td>
                  <td>{formatUsd(month.value)}</td>
                  <td>{month.count}</td>
                </tr>
              ))}
            </tbody>
          </Box>
        ) : (
          <Typography variant="body2" color="text.secondary">
            No buyer orders in the last 12 months.
          </Typography>
        )}
      </Box>
    </Paper>
  );
};

export default OrderReceiptsChart;
