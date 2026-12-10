// Pure logic: no DOM. Loaded by the page as a classic script and by test.js via require.
// Dates are 'YYYY-MM-DD' strings, so they compare correctly as plain strings.

const SOON_DAYS = 3;

function balance(tx, friendId) {
  return tx
    .filter(t => t.friendId === friendId)
    .reduce((sum, t) => sum + (t.type === 'lend' ? t.cents : -t.cents), 0);
}

// ponytail: earliest due date of any lend wins; no matching of repayments to specific loans.
// Fix stale ones by editing/clearing the due date. Add FIFO allocation if that gets annoying.
function status(tx, friendId, today) {
  if (balance(tx, friendId) <= 0) return null;
  const due = tx
    .filter(t => t.friendId === friendId && t.type === 'lend' && t.due)
    .map(t => t.due)
    .sort()[0];
  if (!due) return null;
  if (due < today) return { kind: 'overdue', due };
  if ((Date.parse(due) - Date.parse(today)) / 864e5 <= SOON_DAYS) return { kind: 'soon', due };
  return { kind: 'later', due };
}

// All-day calendar event on the due date with an alert at 9:00 AM that day.
function toICS({ uid, due, summary, description }) {
  const d = due.replace(/-/g, '');
  const next = new Date(Date.parse(due) + 864e5).toISOString().slice(0, 10).replace(/-/g, '');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const esc = s => String(s).replace(/[\\,;]/g, c => '\\' + c).replace(/\n/g, '\\n');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Debt Tracker//EN',
    'BEGIN:VEVENT',
    `UID:${uid}@debt-tracker`, `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${next}`,
    `SUMMARY:${esc(summary)}`, `DESCRIPTION:${esc(description)}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:PT9H', `DESCRIPTION:${esc(summary)}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}

if (typeof module === 'object') module.exports = { balance, status, toICS };
