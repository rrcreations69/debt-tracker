// UI + storage. Logic (balance, schedule, status, toICS, EVERY) comes from logic.js.
const KEY = 'debt-tracker-v1';
const APP_VERSION = 13; // shown on Home; bump on each release so you can tell which version the phone runs
const CURRENCIES = ['PHP', 'USD', 'EUR', 'GBP', 'JPY', 'SGD', 'AUD', 'CAD', 'HKD', 'AED', 'SAR', 'KRW'];

// ponytail: one JSON blob in localStorage; fine for thousands of entries. IndexedDB if it ever gets slow.
let S = JSON.parse(localStorage.getItem(KEY) || 'null') || { currency: 'PHP', friends: [], tx: [] };
let current = null;   // friend id on the detail screen, null = home
let editing = null;   // { friendId, type, tx? } while the dialog is open
let historyOpen = false; // History stays folded unless you open it

const app = document.getElementById('app');
const dlg = document.getElementById('dlg');
const form = document.getElementById('txForm');

const today = () => new Date().toLocaleDateString('en-CA'); // local YYYY-MM-DD
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const money = c => new Intl.NumberFormat(undefined, { style: 'currency', currency: S.currency }).format(c / 100);
const fmtDate = d => new Date(d + 'T00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const friend = id => S.friends.find(f => f.id === id);
// Theme button cycles Auto -> Dark -> Light. Saved on this phone only (not part of Copy my data).
const THEMES = { auto: { icon: '🌗', label: 'Auto' }, dark: { icon: '🌙', label: 'Dark' }, light: { icon: '☀️', label: 'Light' } };
const themePref = () => (localStorage.getItem('theme') in THEMES ? localStorage.getItem('theme') : 'auto');
const loanTitle = t => t.note || `Loan · ${fmtDate(t.date)}`;
const perPayment = t => Math.floor(t.cents / (t.count || 1));

function save() {
  localStorage.setItem(KEY, JSON.stringify(S));
  render();
}

function tag(st) {
  if (!st) return '';
  const part = st.of > 1 ? ` (${st.n}/${st.of})` : '';
  if (st.kind === 'overdue') return `<span class="tag overdue">⏰ ${money(st.cents)} overdue</span>`;
  if (st.kind === 'soon') return `<span class="tag soon">${money(st.cents)} due ${fmtDate(st.due)}${part}</span>`;
  return `<span class="sub">Next ${money(st.cents)} due ${fmtDate(st.due)}${part}</span>`;
}

// Initials in a circle, colored by name so each friend keeps the same color.
function avatar(name, big) {
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  const initials = name.trim().split(/\s+/).slice(0, 2).map(w => [...w][0]).join('').toUpperCase();
  return `<span class="avatar ${big ? 'big' : ''}" style="--h:${hue}" aria-hidden="true">${esc(initials)}</span>`;
}

function friendRow({ f, bal, st }) {
  return `<li><button class="row ${bal <= 0 ? 'settled' : ''}" data-open="${f.id}">
    ${avatar(f.name)}
    <span class="main"><span class="name">${esc(f.name)}</span><br>${tag(st) || `<span class="sub">${bal <= 0 ? 'Settled ✓' : 'No due date'}</span>`}</span>
    <span class="amt">${money(bal)}</span></button></li>`;
}

function renderHome() {
  const t = today();
  const rows = S.friends
    .map(f => ({ f, bal: balance(S.tx, f.id), st: status(S.tx, f.id, t) }))
    .sort((a, b) => b.bal - a.bal || a.f.name.localeCompare(b.f.name));
  const total = rows.reduce((s, r) => s + Math.max(r.bal, 0), 0);
  const alerts = rows.filter(r => r.st && r.st.kind !== 'later').sort((a, b) => a.st.due.localeCompare(b.st.due));
  const overdue = alerts.filter(r => r.st.kind === 'overdue').length;
  const canBadge = 'setAppBadge' in navigator && window.Notification && Notification.permission === 'default';

  app.innerHTML = `
    <header><div><p class="date">${new Date().toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</p><h1>Utangs</h1></div>
      <span class="header-tools">
        <button class="pill" id="theme" aria-label="Theme: ${THEMES[themePref()].label}">${THEMES[themePref()].icon} ${THEMES[themePref()].label}</button>
        <select id="cur" aria-label="Currency">${CURRENCIES.map(c =>
          `<option ${c === S.currency ? 'selected' : ''}>${c}</option>`).join('')}</select>
      </span>
    </header>
    <section class="hero gold"><small>Owed to you</small><strong>${money(total)}</strong>
      <span class="chips">
        <span class="chip">👥 ${rows.filter(r => r.bal > 0).length} owe you</span>
        ${overdue ? `<span class="chip warn">⏰ ${overdue} overdue</span>` : '<span class="chip">✨ All on time</span>'}
      </span></section>
    <form class="add" id="addFriend">
      <input name="friend" placeholder="＋ Add a friend…" maxlength="40" autocomplete="off" required aria-label="Friend's name">
      <button class="btn">Add</button>
    </form>
    ${alerts.length ? `<h2>Heads up</h2><ul>${alerts.map(friendRow).join('')}</ul>` : ''}
    <h2>Friends</h2>
    <ul>${rows.map(friendRow).join('') || '<li class="empty">🪙<br>No utangs yet. Add a friend above to start.</li>'}</ul>
    ${canBadge ? '<p class="note"><button class="link" id="badge">Show overdue count on app icon</button></p>' : ''}
    ${canLock ? `<p class="note"><button class="link" id="lockToggle">${localStorage.getItem(LOCK_KEY) ? '🔓 Turn off Face ID lock' : '🔒 Turn on Face ID lock'}</button></p>` : ''}
    <p class="note"><button class="link" id="copyData">Copy my data</button> · <button class="link" id="pasteData">Paste my data</button></p>
    <p class="note">Version ${APP_VERSION}</p>`;
}

// One card per loan that has a due date: a checklist of its payments, like a Notes checklist.
function loanCard(loan, items, t) {
  const paid = items.filter(p => !p.left).length;
  const done = paid === items.length;
  const last = items[items.length - 1].date;
  const plan = loan.count > 1 ? `${money(perPayment(loan))} × ${loan.count} · every ${EVERY[loan.every]}` : money(loan.cents);
  const remaining = items.reduce((s, p) => s + p.left, 0);
  return `<details class="loan" ${done ? '' : 'open'}>
    <summary><span class="main"><strong>${esc(loanTitle(loan))}</strong><br>
      <span class="sub">${plan} · ${done ? 'All paid ✓' : `${paid} of ${items.length} paid`}</span>
      ${done ? '' : `<span class="remaining">Remaining <strong>${money(remaining)}</strong> of ${money(loan.cents)}</span>
      <span class="bar" aria-hidden="true"><span style="width:${100 - (remaining / loan.cents) * 100}%"></span></span>`}</span></summary>
    <ul>${items.map(p => {
      const state = !p.left ? 'paid' : p.date < t ? 'late' : '';
      return `<li><button class="row" data-tick="${loan.id}" data-paid="${!p.left ? 1 : ""}" aria-pressed="${!p.left}"
          aria-label="${fmtDate(p.date)} ${money(p.cents)} ${!p.left ? 'paid' : 'unpaid'}">
        <span class="dot ${state}" aria-hidden="true">${!p.left ? '✓' : ''}</span>
        <span class="main ${!p.left ? 'paid' : ''}">${fmtDate(p.date)}${p.left && p.left < p.cents ? `<br><span class="sub">${money(p.left)} left</span>` : ''}</span>
        <span class="amt ${!p.left ? 'paid' : ''}">${money(p.cents)}</span></button></li>`;
    }).join('')}</ul>
    <div class="loan-actions">
      <button class="cal" data-edit="${loan.id}">✏️ Edit loan</button>
      ${last >= t && !done ? `<button class="cal" data-cal="${loan.id}">📅 ${loan.count > 1 ? "Remind me every payment" : "Remind me"}</button>` : ""}
    </div>
  </details>`;
}

function renderFriend() {
  const f = friend(current);
  const t = today();
  const bal = balance(S.tx, f.id);
  const sched = schedule(S.tx, f.id);
  const loans = S.tx.filter(x => x.friendId === f.id && x.type === 'lend' && x.due)
    .map(loan => ({ loan, items: sched.filter(p => p.loanId === loan.id) }))
    .sort((a, b) => !a.items.some(p => p.left) - !b.items.some(p => p.left) || a.loan.due.localeCompare(b.loan.due));
  const history = S.tx.filter(x => x.friendId === f.id)
    .sort((a, b) => b.date.localeCompare(a.date) || b.created - a.created);

  app.innerHTML = `
    <header><button class="link" id="back">‹ Back</button><button class="link danger" id="delFriend">Delete friend</button></header>
    <div class="person">${avatar(f.name, true)}<h1>${esc(f.name)}</h1></div>
    <section class="hero gold"><small>${bal < 0 ? 'You owe them' : bal === 0 ? 'All settled 🎉' : 'Owes you'}</small>
      <strong>${money(Math.abs(bal))}</strong>${tag(status(S.tx, f.id, t))}</section>
    ${loans.length ? `<h2>Payments</h2>${loans.map(l => loanCard(l.loan, l.items, t)).join('')}` : ''}
    <details class="loan" id="history" ${historyOpen ? 'open' : ''}>
    <summary><span class="main"><strong>History</strong><br>
      <span class="sub">${history.length} ${history.length === 1 ? 'entry' : 'entries'} · tap to ${historyOpen ? 'hide' : 'show'}</span></span></summary>
    <ul>${history.map(x => `<li>
      <button class="row" data-edit="${x.id}">
        <span class="main">${x.type === 'lend' ? 'Lent' : 'Paid back'} · ${fmtDate(x.date)}
          <br><span class="sub">${[
            x.count > 1 && `${money(perPayment(x))} × ${x.count} every ${EVERY[x.every]} from ${fmtDate(x.due)}`,
            x.count > 1 || !x.due ? '' : `Due ${fmtDate(x.due)}`,
            // Ticked payments show the loan's current name, so edits to the loan never leave stale labels.
            x.loanId && S.tx.some(l => l.id === x.loanId) ? `For ${esc(loanTitle(S.tx.find(l => l.id === x.loanId)))}` : x.note && esc(x.note),
          ].filter(Boolean).join(' · ') || '&nbsp;'}</span></span>
        <span class="amt">${x.type === 'lend' ? '+' : '−'}${money(x.cents)}</span>
      </button></li>`).join('') || '<li class="empty">No entries yet.</li>'}</ul>
    </details>
    <div class="dock">
      <button class="btn" data-new="lend">+ Lent</button>
      <button class="btn alt" data-new="repay">− Paid back</button>
    </div>`;
}

// --- Face ID lock ---------------------------------------------------------------
// A passkey on this iPhone; unlocking asks for Face ID (or the phone's passcode if Face ID fails).
// It keeps the app closed to someone holding your unlocked phone. It does not encrypt the saved data.
// ponytail: no server, so the passkey's signature isn't checked; a successful Face ID prompt is the proof.
const LOCK_KEY = 'lock-credential';
const RELOCK_MS = 60 * 1000; // lock again after a minute in the background
const canLock = !!window.PublicKeyCredential;
let locked = !!localStorage.getItem(LOCK_KEY);
let hiddenAt = 0;
const toB64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const fromB64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const challenge = () => crypto.getRandomValues(new Uint8Array(32));

async function createLock() {
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: challenge(), rp: { name: 'Utangs' },
    user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'Utangs lock', displayName: 'Utangs lock' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
    timeout: 60000,
  } });
  localStorage.setItem(LOCK_KEY, toB64(cred.rawId));
}

function verifyLock() {
  return navigator.credentials.get({ publicKey: {
    challenge: challenge(), userVerification: 'required', timeout: 60000,
    allowCredentials: [{ type: 'public-key', id: fromB64(localStorage.getItem(LOCK_KEY)), transports: ['internal'] }],
  } });
}

function renderLock(failed) {
  app.innerHTML = `<section class="lock">
    <img src="apple-touch-icon.png" alt="" width="88" height="88">
    <h1>Utangs is locked</h1>
    <button class="btn" id="unlock">🔒 Unlock with Face ID</button>
    ${failed ? `<p class="note">That didn't work. Tap to try again.</p>
      <button class="link" id="resetLock">Can't unlock? Set up Face ID again</button>` : ''}
  </section>`;
}

// auto = tried by the app on open; iOS may refuse without a tap, so failures then stay quiet.
async function unlock(auto) {
  try { await verifyLock(); locked = false; render(); }
  catch { if (!auto) renderLock(true); }
}

async function toggleLock() {
  try {
    if (localStorage.getItem(LOCK_KEY)) {
      if (!confirm('Turn off the Face ID lock?')) return;
      await verifyLock(); // only the owner can turn it off
      localStorage.removeItem(LOCK_KEY);
      alert('Face ID lock is off.');
    } else {
      await createLock();
      alert('Face ID lock is on. Utangs will ask for Face ID when you open it.');
    }
  } catch {
    alert("Face ID didn't go through. Nothing was changed.");
  }
  render();
}

// Creating a new passkey also needs Face ID or the passcode, so this is as safe as unlocking.
async function resetLock() {
  try { await createLock(); locked = false; render(); }
  catch { renderLock(true); }
}

function render() {
  if (locked) return renderLock();
  if (current && !friend(current)) current = null;
  current ? renderFriend() : renderHome();
  // Icon badge = overdue friends. Only updates while the app is open (iOS has no background refresh for PWAs).
  if ('setAppBadge' in navigator) {
    const n = S.friends.filter(f => status(S.tx, f.id, today())?.kind === 'overdue').length;
    navigator.setAppBadge(n).catch(() => {});
  }
}

// Ticking a checkbox records a repayment for the loan's next unpaid payment.
// Unticking removes the loan's latest ticked repayment. ponytail: ticks go in order, like the Notes checklist.
function tick(loanId, untick) {
  const loan = S.tx.find(x => x.id === loanId);
  const next = schedule(S.tx, loan.friendId).find(p => p.loanId === loanId && p.left);
  if (!untick && next) {
    S.tx.push({
      id: crypto.randomUUID(), friendId: loan.friendId, type: 'repay', loanId, created: Date.now(),
      cents: next.left, date: today(), due: null, note: '',
    });
    return save();
  }
  const lastTick = S.tx.filter(x => x.loanId === loanId).sort((a, b) => b.created - a.created)[0];
  if (!lastTick) return alert('This was paid by a "Paid back" entry. Edit it in History.');
  if (confirm(`Untick the last payment (${money(lastTick.cents)} on ${fmtDate(lastTick.date)})?`)) {
    S.tx = S.tx.filter(x => x !== lastTick);
    save();
  }
}

function syncForm() {
  const many = +form.count.value > 1;
  document.getElementById('everyRow').hidden = !many;
  document.getElementById('amountLabel').textContent = many ? 'Amount per payment' : 'Amount';
  document.getElementById('dueLabel').textContent = many ? 'First payment due' : 'Due date (optional)';
  form.due.required = many;
}
form.count.addEventListener('input', syncForm);

function openDialog(friendId, type, tx) {
  editing = { friendId, type, tx };
  form.reset();
  document.getElementById('dlgTitle').textContent =
    `${tx ? 'Edit' : type === 'lend' ? 'Lent to' : 'Paid back by'} ${friend(friendId).name}`;
  document.getElementById('lendOnly').hidden = type !== 'lend';
  document.getElementById('delTx').hidden = !tx;
  form.count.value = tx?.count || 1;
  form.every.value = tx?.every || 'month';
  form.amount.value = tx ? (perPayment(tx) / 100).toFixed(2) : '';
  form.date.value = tx ? tx.date : today();
  form.due.value = tx?.due || '';
  form.note.value = tx?.note || '';
  if (type === 'lend') syncForm(); else form.due.required = false;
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
  const per = Math.round(parseFloat(form.amount.value.replace(/,/g, '')) * 100);
  const count = type === 'lend' ? Math.round(+form.count.value) : 1;
  if (!(per > 0)) return alert('Enter an amount greater than zero.');
  if (!(count >= 1 && count <= 120)) return alert('Number of payments must be between 1 and 120.');
  dlg.close();
  const entry = tx || { id: crypto.randomUUID(), friendId, type, created: Date.now() };
  Object.assign(entry, {
    cents: per * count, date: form.date.value, note: form.note.value.trim(),
    due: type === 'lend' ? form.due.value || null : null,
    count: count > 1 ? count : undefined,
    every: count > 1 ? form.every.value : undefined,
  });
  if (!tx) S.tx.push(entry);
  save();
});

function addToCalendar(loan) {
  const name = friend(loan.friendId).name;
  const ics = toICS({
    uid: loan.id, due: loan.due, count: loan.count, every: loan.every,
    summary: `${name} pays you ${money(perPayment(loan))}${loan.note ? ` (${loan.note})` : ''}`,
    description: `Lent ${money(loan.cents)} on ${fmtDate(loan.date)}`,
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
  a.download = `${name}-due-${loan.due}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

// Move data between installs (e.g. re-adding the app for a new icon): copy everything as text, paste it back.
async function copyData() {
  const text = JSON.stringify(S);
  try {
    await navigator.clipboard.writeText(text);
    alert(`Copied ${S.friends.length} friends and ${S.tx.length} entries.\n\nTo be safe, paste it into a note in the Notes app before removing this app.`);
  } catch {
    prompt('Copy all of this text and keep it in Notes:', text);
  }
}

// Pasted text is untrusted: check its shape before it replaces anything.
function validData(d) {
  const date = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
  return d && CURRENCIES.includes(d.currency) && Array.isArray(d.friends) && Array.isArray(d.tx)
    && d.friends.every(f => f && typeof f.id === 'string' && typeof f.name === 'string')
    && d.tx.every(t => t && typeof t.id === 'string' && typeof t.friendId === 'string'
      && (t.type === 'lend' || t.type === 'repay') && Number.isInteger(t.cents) && t.cents > 0 && date(t.date)
      && (!t.due || date(t.due)) && (!t.count || (Number.isInteger(t.count) && t.count >= 1 && t.count <= 120))
      && (!t.every || t.every in EVERY));
}

async function pasteData() {
  let text;
  try { text = await navigator.clipboard.readText(); } catch {}
  if (!text?.trim().startsWith('{')) text = prompt('Paste your copied data here:');
  if (!text) return;
  let d;
  try { d = JSON.parse(text); } catch {}
  if (!validData(d)) return alert("That doesn't look like your copied data. Nothing was changed.");
  const what = `${d.friends.length} friends and ${d.tx.length} entries`;
  if (!confirm(S.friends.length ? `Replace everything in this app with ${what}?` : `Restore ${what}?`)) return;
  S = d;
  current = null;
  save();
  alert(`Restored ${what}.`);
}

app.addEventListener('click', e => {
  const el = e.target.closest('button');
  if (!el) return;
  const d = el.dataset;
  if (d.open) { current = d.open; render(); scrollTo(0, 0); }
  else if (el.id === 'back') { current = null; render(); }
  else if (d.new) openDialog(current, d.new);
  else if (d.edit) { const tx = S.tx.find(t => t.id === d.edit); openDialog(tx.friendId, tx.type, tx); }
  else if (d.tick) tick(d.tick, !!d.paid);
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
  else if (el.id === 'theme') {
    const order = Object.keys(THEMES);
    localStorage.setItem('theme', order[(order.indexOf(themePref()) + 1) % order.length]);
    applyTheme(); // defined in index.html
    render();
  }
  else if (el.id === 'unlock') unlock();
  else if (el.id === 'resetLock') resetLock();
  else if (el.id === 'lockToggle') toggleLock();
  else if (el.id === 'copyData') copyData();
  else if (el.id === 'pasteData') pasteData();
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
// Leaving the app: cover it (keeps balances out of the app switcher) and note the time.
// Coming back after more than a minute with the lock on: lock again and ask for Face ID.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { hiddenAt = Date.now(); document.body.classList.add('veil'); return; }
  document.body.classList.remove('veil');
  if (localStorage.getItem(LOCK_KEY) && !locked && Date.now() - hiddenAt > RELOCK_MS) {
    locked = true;
    if (dlg.open) dlg.close();
    render();
    unlock(true);
  } else if (!dlg.open) render();
});

// Remember whether History is open across re-renders (toggle doesn't bubble, so listen in capture).
app.addEventListener('toggle', e => {
  if (e.target.id !== 'history') return;
  historyOpen = e.target.open;
  e.target.querySelector('.sub').textContent =
    e.target.querySelector('.sub').textContent.replace(/show|hide/, historyOpen ? 'hide' : 'show');
}, true);

navigator.storage?.persist?.();
if ('serviceWorker' in navigator) {
  // New version: the new service worker takes over and the page reloads once, so updates show on first launch.
  // Skipped while the form is open so nothing you're typing is lost; it applies on the next open instead.
  const hadVersion = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadVersion && !dlg.open) location.reload(); });
  navigator.serviceWorker.register('sw.js').then(reg => {
    // iOS keeps home-screen apps suspended, so also check for updates whenever the app comes back to the front.
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  });
}
render();
if (locked) unlock(true);
