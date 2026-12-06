/**
 * Pure formatting and DOM-safe utility helpers for Suhbat.
 */

/**
 * Format timestamp (ms) into HH:MM.
 */
export function formatTime(ts) {
  if (!ts) return '';
  const date = new Date(ts);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Return calendar day key YYYY-MM-DD for grouping messages by date.
 */
export function getDayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Format a date divider label in Uzbek ("Bugun", "Kecha", or DD.MM.YYYY).
 */
export function formatDateLabel(ts) {
  const date = new Date(ts);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  const key = getDayKey(ts);
  if (key === getDayKey(today.getTime())) return 'Bugun';
  if (key === getDayKey(yesterday.getTime())) return 'Kecha';

  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${dd}.${mm}.${date.getFullYear()}`;
}

/**
 * Format audio duration in seconds to M:SS.
 */
export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(seconds || 0));
  const mins = Math.floor(total / 60);
  const secs = String(total % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

/**
 * Derive 1–2 uppercase initials from a display name.
 */
export function getInitials(name) {
  const clean = String(name || '').trim();
  if (!clean) return '?';
  const parts = clean.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
