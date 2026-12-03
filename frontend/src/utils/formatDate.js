/**
 * Format ISO date (YYYY-MM-DD) or datetime string as DD/MM/YYYY for display.
 * Avoids timezone shifts by parsing the date portion directly.
 */
export function formatDateDMY(value) {
  if (value == null || value === '') return '';
  const str = String(value).trim();
  const iso = str.split('T')[0];
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    return `${match[3]}/${match[2]}/${match[1]}`;
  }
  const dt = new Date(str);
  if (!Number.isNaN(dt.getTime())) {
    const d = String(dt.getDate()).padStart(2, '0');
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const y = dt.getFullYear();
    return `${d}/${m}/${y}`;
  }
  return str;
}

/** Parse DD/MM/YYYY (or ISO) into YYYY-MM-DD. Returns '' when blank, null when invalid. */
export function parseToIso(value) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const dmyMatch = raw.match(/^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4})$/);
  const year = isoMatch ? isoMatch[1] : dmyMatch?.[3];
  const month = isoMatch ? isoMatch[2] : dmyMatch?.[2]?.padStart(2, '0');
  const day = isoMatch ? isoMatch[3] : dmyMatch?.[1]?.padStart(2, '0');
  if (!year || !month || !day) return null;
  const iso = `${year}-${month}-${day}`;
  const dt = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(dt.getTime())) return null;
  if (dt.getFullYear() !== Number(year) || dt.getMonth() + 1 !== Number(month) || dt.getDate() !== Number(day)) {
    return null;
  }
  return iso;
}

/** Calendar date in local time when the value includes a time, otherwise DD/MM/YYYY. */
export function formatLocalDate(value) {
  if (value == null || value === '') return '';
  const str = String(value).trim();
  if (!str.includes('T')) return formatDateDMY(str);
  const dt = new Date(str);
  if (Number.isNaN(dt.getTime())) return formatDateDMY(str);
  const day = String(dt.getDate()).padStart(2, '0');
  const month = String(dt.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${dt.getFullYear()}`;
}

/** formatDateDMY with em-dash fallback for empty values. */
export function formatDateDisplay(value) {
  return formatDateDMY(value) || '—';
}
