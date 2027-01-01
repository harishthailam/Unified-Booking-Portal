import axios from 'axios';

export const API_BASE_URL =
  process.env.REACT_APP_API_URL || 'http://localhost:6001';

const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

export function getErrorMessage(err, fallback = 'Something went wrong. Please try again.') {
  if (err?.response?.data?.message) {
    return err.response.data.message;
  }
  if (err?.code === 'ECONNABORTED') {
    return 'Request timed out. Please check if the server is running.';
  }
  if (err?.message === 'Network Error') {
    return 'Cannot reach the server. Please make sure the backend is running on port 6001.';
  }
  return err?.message || fallback;
}

export const TRAIN_CLASSES = [
  { key: 's2', label: 'Seater (2S)', short: '2S', multiplier: 1, desc: 'Reserved sitting' },
  { key: 'sleeper', label: 'Sleeper (SL)', short: 'SL', multiplier: 2, desc: 'Non-AC berth' },
  { key: '3ac', label: '3 Tier AC', short: '3A', multiplier: 3, desc: 'AC 3-berth bay' },
  { key: '2ac', label: '2 Tier AC', short: '2A', multiplier: 4, desc: 'AC 2-berth bay' },
  { key: '1ac', label: 'First AC', short: '1A', multiplier: 5, desc: 'Private AC cabin' },
];

export const METRO_CLASSES = [
  { key: 'standard', label: 'Standard Token', short: 'STD', multiplier: 1, desc: 'Regular metro coach' },
  { key: 'ac_express', label: 'AC Comfort', short: 'AC', multiplier: 1.5, desc: 'Priority AC seating' },
  { key: 'first_class', label: 'First Class', short: 'FC', multiplier: 2, desc: 'Executive front coach' },
];

export function getClassLabel(code, mode = 'train') {
  const all = [...TRAIN_CLASSES, ...METRO_CLASSES];
  const found = all.find((c) => c.key === code);
  if (found) return found.label;
  if (code === 's2' && mode === 'metro') return 'Standard Token';
  return code ? code.toUpperCase() : 'Standard';
}

export function formatCurrency(amount) {
  const num = Number(amount) || 0;
  return `₹${num.toLocaleString('en-IN')}`;
}

export function formatDate(dateVal) {
  if (!dateVal) return '—';
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return String(dateVal).slice(0, 10);
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function getTodayInputValue() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTomorrowInputValue() {
  const now = new Date(Date.now() + 86400000);
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function calcDuration(dep, arr) {
  if (!dep || !arr) return null;
  const [dh, dm] = dep.split(':').map(Number);
  const [ah, am] = arr.split(':').map(Number);
  if ([dh, dm, ah, am].some((n) => Number.isNaN(n))) return null;
  let diff = ah * 60 + am - (dh * 60 + dm);
  if (diff <= 0) diff += 24 * 60;
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export default api;
