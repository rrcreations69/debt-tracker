// UI + storage. Logic (balance, status, toICS) comes from logic.js.
const KEY = 'debt-tracker-v1';
const CURRENCIES = ['PHP', 'USD', 'EUR', 'GBP', 'JPY', 'SGD', 'AUD', 'CAD', 'HKD', 'AED', 'SAR', 'KRW'];

// ponytail: one JSON blob in localStorage; fine for thousands of entries. IndexedDB if it ever gets slow.
let S = JSON.parse(localStorage.getItem(KEY) || 'null') || { currency: 'PHP', friends: [], tx: [] };
let current = null;   // friend id on the detail screen, null = home
let editing = null;   // { friendId, type, tx? } while the dialog is open

const app = document.getElementById('app');
const dlg = document.getElementById('dlg');
const form = document.getElementById('txForm');

const today = () => new Date().toLocaleDateString('en-CA'); // local YYYY-MM-DD
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const money = c => new Intl.NumberFormat(undefined, { style: 'currency', currency: S.currency }).format(c / 100);
const fmtDate = d => new Date(d + 'T00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const friend = id => S.friends.find(f => f.id === id);

function save() {
  localStorage.setItem(KEY, JSON.stringify(S));
  render();
}

function tag(st) {
  if (!st) return '';
  return st.kind === 'overdue'
    ? `<span class="tag overdue">Overdue · ${fmtDate(st.due)}</span>`
    : st.kind === 'later' ? `<span class="sub">Due ${fmtDate(st.due)}</span>`
    : `<span class="tag soon">Due ${fmtDate(st.due)}</span>`;
}

function friendRow({ f, bal, st }) {
  return `<li><button class="row ${bal <= 0 ? 'settled' : ''}" data-open="${f.id}">
    <span class="main">${esc(f.name)}<br>${tag(st) || `<span class="sub">${bal <= 0 ? 'Settled' : 'No due date'}</span>`}</span>
    <span class="amt">${money(bal)}</span></button></li>`;
}

function renderHome() {
  const t = today();
  const rows = S.friends
    .map(f => ({ f, bal: balance(S.tx, f.id), st: status(S.tx, f.id, t) }))
    .sort((a, b) => b.bal - a.bal || a.f.name.localeCompare(b.f.name));
  const total = rows.reduce((s, r) => s + Math.max(r.bal, 0), 0);
  const alerts = rows.filter(r => r.st && r.st.kind !== 'later').sort((a, b) => a.st.due.localeCompare(b.st.due));
  const canBadge = 'setAppBadge' in navigator && window.Notification && Notification.permission === 'default';

  app.innerHTML = `
    <header><h1>Debts</h1>
      <select id="cur" aria-label="Currency">${CURRENCIES.map(c =>
        `<option ${c === S.currency ? 'selected' : ''}>${c}</option>`).join('')}</select>
    </header>
    <section class="hero"><small>Owed to you</small><strong>${money(total)}</strong></section>
    ${alerts.length ? `<h2>Due soon / Overdue</h2><ul>${alerts.map(friendRow).join('')}</ul>` : ''}
    <h2>Friends</h2>
    <ul>${rows.map(friendRow).join('') || '<li class="empty">Add a friend to start tracking.</li>'}</ul>
    <form class="add" id="addFriend">
      <input name="friend" placeholder="Friend's name" maxlength="40" autocomplete="off" required aria-label="Friend's name">
      <button class="btn">Add</button>
    </form>
    ${canBadge ? '<p class="note"><button class="link" id="badge">Show overdue count on app icon</button></p>' : ''}`;
}

function renderFriend() {
  const f = friend(current);
  const bal = balance(S.tx, f.id);
  const items = S.tx.filter(t => t.friendId === f.id)
    .sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);

  app.innerHTML = `
    <header><button class="link" id="back">‹ Back</button><button class="link danger" id="delFriend">Delete friend</button></header>
    <h1>${esc(f.name)}</h1>
    <section class="hero"><small>${bal < 0 ? 'You owe them' : 'Owes you'}</small>
      <strong>${money(Math.abs(bal))}</strong>${tag(status(S.tx, f.id, today()))}</section>
    <div class="actions">
      <button class="btn" data-new="lend">+ Lent</button>
      <button class="btn alt" data-new="repay">− Paid back</button>
    </div>
    <h2>History</h2>
    <ul>${items.map(t => `<li class="tx">
      <button class="row" data-edit="${t.id}">
        <span class="main">${t.type === 'lend' ? 'Lent' : 'Paid back'} · ${fmtDate(t.date)}
          <br><span class="sub">${[t.due && `Due ${fmtDate(t.due)}`, t.note && esc(t.note)].filter(Boolean).join(' · ') || '&nbsp;'}</span></span>
        <span class="amt">${t.type === 'lend' ? '+' : '−'}${money(t.cents)}</span>
      </button>
      ${t.type === 'lend' && t.due && t.due >= today() ? `<button class="cal" data-cal="${t.id}">📅 Remind me</button>` : ''}
    </li>`).join('') || '<li class="empty">No entries yet.</li>'}</ul>`;
}

function render() {
  if (current && !friend(current)) current = null;
  current ? renderFriend() : renderHome();
  // Icon badge = overdue friends. Only updates while the app is open (iOS has no background refresh for PWAs).
  if ('setAppBadge' in navigator) {
    const n = S.friends.filter(f => status(S.tx, f.id, today())?.kind === 'overdue').length;
    navigator.setAppBadge(n).catch(() => {});
  }
}

function openDialog(friendId, type, tx) {
  editing = { friendId, type, tx };
  form.reset();
  document.getElementById('dlgTitle').textContent =
    `${tx ? 'Edit' : type === 'lend' ? 'Lent to' : 'Paid back by'} ${friend(friendId).name}`;
  document.getElementById('dueRow').hidden = type !== 'lend';
  document.getElementById('delTx').hidden = !tx;
  form.amount.value = tx ? (tx.cents / 100).toFixed(2) : '';
  form.date.value = tx ? tx.date : today();
  form.due.value = tx?.due || '';
  form.note.value = tx?.note || '';
  dlg.showModal();
}

// Handle submit (not the dialog's close event, which some browsers don't fire reliably).
form.addEventListener('submit', e => {
  e.preventDefault();
  const action = e.submitter?.value;
  const { friendId, type, tx } = editing;
  if (action === 'delete') {
    if (confirm('Delete this entry?')) { S.tx = S.tx.filter(t => t !== tx); dlg.close(); save(); }
    return;
  }
  if (action !== 'save') return dlg.close();
  const cents = Math.round(parseFloat(form.amount.value.replace(/,/g, '')) * 100);
  if (!(cents > 0)) return alert('Enter an amount greater than zero.');
  dlg.close();
  const entry = tx || { id: crypto.randomUUID(), friendId, type, created: Date.now() };
  Object.assign(entry, {
    cents, date: form.date.value,
    due: type === 'lend' ? form.due.value || null : null,
    note: form.note.value.trim(),
  });
  if (!tx) S.tx.push(entry);
  save();
});

function addToCalendar(tx) {
  const name = friend(tx.friendId).name;
  const ics = toICS({
    uid: tx.id, due: tx.due,
    summary: `${name} owes you ${money(balance(S.tx, tx.friendId))}`,
    description: `Lent ${money(tx.cents)} on ${fmtDate(tx.date)}${tx.note ? ` (${tx.note})` : ''}`,
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = `${name}-due-${tx.due}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

app.addEventListener('click', e => {
  const el = e.target.closest('button');
  if (!el) return;
  const d = el.dataset;
  if (d.open) { current = d.open; render(); scrollTo(0, 0); }
  else if (el.id === 'back') { current = null; render(); }
  else if (d.new) openDialog(current, d.new);
  else if (d.edit) { const tx = S.tx.find(t => t.id === d.edit); openDialog(tx.friendId, tx.type, tx); }
  else if (d.cal) addToCalendar(S.tx.find(t => t.id === d.cal));
  else if (el.id === 'delFriend') {
    const f = friend(current);
    if (confirm(`Delete ${f.name} and all their entries? This can't be undone.`)) {
      S.friends = S.friends.filter(x => x !== f);
      S.tx = S.tx.filter(t => t.friendId !== f.id);
      save();
    }
  }
  else if (el.id === 'badge') Notification.requestPermission().then(render);
});

app.addEventListener('submit', e => {
  if (e.target.id !== 'addFriend') return;
  e.preventDefault();
  const name = e.target.friend.value.trim();
  if (name) { S.friends.push({ id: crypto.randomUUID(), name }); save(); }
});

app.addEventListener('change', e => {
  if (e.target.id === 'cur') { S.currency = e.target.value; save(); }
});

// Re-check due dates when the app comes back to the foreground (it may have sat open overnight).
document.addEventListener('visibilitychange', () => { if (!document.hidden && !dlg.open) render(); });

navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
render();
