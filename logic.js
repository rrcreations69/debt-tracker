// Pure logic: no DOM. Loaded by the page as a classic script and by test.js via require.
// Dates are 'YYYY-MM-DD' strings, so they compare correctly as plain strings.
// A lend may be split into installments: { due: first due date, count: number of payments, every: 'week'|'2weeks'|'month' }.

const SOON_DAYS = 3;
const EVERY = { week: 'week', '2weeks': '2 weeks', month: 'month' };

function balance(tx, friendId) {
  return tx
    .filter(t => t.friendId === friendId)
    .reduce((sum, t) => sum + (t.type === 'lend' ? t.cents : -t.cents), 0);
}

// Date of the k-th payment after `iso`. Monthly clamps to the month's last day (Jan 31 -> Feb 28 -> Mar 31).
function addStep(iso, every, k) {
  const [y, m, d] = iso.split('-').map(Number);
  if (every === 'month') {
    const last = new Date(Date.UTC(y, m + k, 0)).getUTCDate();
    return new Date(Date.UTC(y, m - 1 + k, Math.min(d, last))).toISOString().slice(0, 10);
  }
  return new Date(Date.UTC(y, m - 1, d + (every === 'week' ? 7 : 14) * k)).toISOString().slice(0, 10);
}

// One lend -> its payments. The last payment absorbs the rounding remainder.
function installments(t) {
  const n = t.count > 1 ? t.count : 1;
  const base = Math.floor(t.cents / n);
  return Array.from({ length: n }, (_, i) => ({
    loanId: t.id, n: i + 1, of: n,
    date: i ? addStep(t.due, t.every, i) : t.due,
    cents: i === n - 1 ? t.cents - base * (n - 1) : base,
  }));
}

// Every scheduled payment for a friend, oldest first, with `left` = unpaid cents.
// A repayment with loanId (a ticked checkbox) pays that loan's payments in order; anything over,
// plus plain "Paid back" entries, pays the earliest due payments across all loans.
// ponytail: loans without a due date are left out, so plain repayments of those also count toward dated ones.
function schedule(tx, friendId) {
  const mine = tx.filter(t => t.friendId === friendId);
  const items = mine.filter(t => t.type === 'lend' && t.due).flatMap(installments)
    .sort((a, b) => a.date.localeCompare(b.date) || a.n - b.n)
    .map(p => ({ ...p, left: p.cents }));
  const pay = (list, amt) => {
    for (const p of list) { const used = Math.min(amt, p.left); p.left -= used; amt -= used; }
    return amt;
  };
  let spare = 0;
  for (const r of mine.filter(t => t.type === 'repay')) {
    spare += pay(r.loanId ? items.filter(p => p.loanId === r.loanId) : [], r.cents);
  }
  pay(items, spare);
  return items;
}

// null | { kind: 'overdue'|'soon'|'later', due, cents, n, of }
// overdue: cents = total unpaid of all late payments, due = oldest late date.
function status(tx, friendId, today) {
  if (balance(tx, friendId) <= 0) return null;
  const open = schedule(tx, friendId).filter(p => p.left > 0);
  if (!open.length) return null;
  const late = open.filter(p => p.date < today);
  if (late.length) {
    return { kind: 'overdue', due: late[0].date, cents: late.reduce((s, p) => s + p.left, 0), n: late[0].n, of: late[0].of };
  }
  const p = open[0];
  const kind = (Date.parse(p.date) - Date.parse(today)) / 864e5 <= SOON_DAYS ? 'soon' : 'later';
  const same = open.filter(q => q.date === p.date); // several loans due the same day: add them up
  return { kind, due: p.date, cents: same.reduce((s, q) => s + q.left, 0), ...(same.length === 1 && { n: p.n, of: p.of }) };
}

// All-day calendar event on the due date with an alert at 9:00 AM that day; repeats for installments.
// ponytail: monthly repeats on day 29-31 skip short months in Calendar, while the app clamps to month end.
function toICS({ uid, due, summary, description, count, every }) {
  const d = due.replace(/-/g, '');
  const next = new Date(Date.parse(due) + 864e5).toISOString().slice(0, 10).replace(/-/g, '');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const esc = s => String(s).replace(/[\\,;]/g, c => '\\' + c).replace(/\n/g, '\\n');
  const rule = count > 1 && `RRULE:FREQ=${every === 'month' ? 'MONTHLY' : 'WEEKLY'}${every === '2weeks' ? ';INTERVAL=2' : ''};COUNT=${count}`;
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Debt Tracker//EN',
    'BEGIN:VEVENT',
    `UID:${uid}@debt-tracker`, `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${next}`,
    rule,
    `SUMMARY:${esc(summary)}`, `DESCRIPTION:${esc(description)}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'TRIGGER:PT9H', `DESCRIPTION:${esc(summary)}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].filter(l => l !== false).join('\r\n');
}

if (typeof module === 'object') module.exports = { balance, addStep, installments, schedule, status, toICS };
