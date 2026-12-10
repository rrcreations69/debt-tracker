// Run: node test.js
const assert = require('assert');
const { balance, addStep, installments, schedule, status, toICS } = require('./logic.js');

// One-time loans
const tx = [
  { id: '1', friendId: 'a', type: 'lend', cents: 150000, date: '2026-12-01', due: '2026-12-12' },
  { id: '2', friendId: 'a', type: 'lend', cents: 50000, date: '2026-12-02', due: '2026-12-31' },
  { id: '3', friendId: 'a', type: 'repay', cents: 20000, date: '2026-12-05' },
  { id: '4', friendId: 'b', type: 'lend', cents: 10000, date: '2026-12-01', due: '2026-12-01' },
  { id: '5', friendId: 'b', type: 'repay', cents: 10000, date: '2026-12-02' },
  { id: '6', friendId: 'c', type: 'lend', cents: 999, date: '2026-12-01' },
];
assert.strictEqual(balance(tx, 'a'), 180000);
assert.strictEqual(balance(tx, 'b'), 0);
assert.strictEqual(balance(tx, 'nobody'), 0);
assert.deepStrictEqual(status(tx, 'a', '2026-12-10'), { kind: 'soon', due: '2026-12-12', cents: 130000, n: 1, of: 1 });
assert.deepStrictEqual(status(tx, 'a', '2026-12-13'), { kind: 'overdue', due: '2026-12-12', cents: 130000, n: 1, of: 1 });
assert.strictEqual(status(tx, 'a', '2026-12-01').kind, 'later');
assert.strictEqual(status(tx, 'b', '2026-12-10'), null);   // paid off
assert.strictEqual(status(tx, 'c', '2026-12-10'), null);   // no due date
// Paying off the first loan moves the next due date to the second one
const paidFirst = [...tx, { id: '7', friendId: 'a', type: 'repay', cents: 130000, date: '2026-12-11' }];
assert.deepStrictEqual(status(paidFirst, 'a', '2026-12-20'), { kind: 'later', due: '2026-12-31', cents: 50000, n: 1, of: 1 });

// Date steps
assert.deepStrictEqual([1, 2, 3].map(k => addStep('2027-01-31', 'month', k)), ['2027-02-28', '2027-03-31', '2027-04-30']);
assert.strictEqual(addStep('2026-12-28', 'week', 1), '2027-01-04');
assert.strictEqual(addStep('2026-12-28', '2weeks', 2), '2027-01-25');

// Installments: 100.00 in 3 monthly payments, remainder on the last one
const loan = { id: 'L', friendId: 'd', type: 'lend', cents: 10000, date: '2027-01-01', due: '2027-01-31', count: 3, every: 'month' };
assert.deepStrictEqual(installments(loan).map(p => [p.date, p.cents]),
  [['2027-01-31', 3333], ['2027-02-28', 3333], ['2027-03-31', 3334]]);
const inst = [loan, { id: 'R', friendId: 'd', type: 'repay', cents: 5000, date: '2027-01-30' }];
assert.deepStrictEqual(schedule(inst, 'd').map(p => p.left), [0, 1666, 3334]);
assert.deepStrictEqual(status(inst, 'd', '2027-02-26'), { kind: 'soon', due: '2027-02-28', cents: 1666, n: 2, of: 3 });
assert.deepStrictEqual(status(inst, 'd', '2027-04-01'), { kind: 'overdue', due: '2027-02-28', cents: 5000, n: 2, of: 3 });

// Two loans for one friend: a ticked payment (loanId) pays its own loan, not the earlier one.
// Matches the notes: 6,667 x 12 monthly from Sep 30, plus 8,333 x 12 from Dec 30.
const dk = { id: 'DK', friendId: 'e', type: 'lend', cents: 666700 * 12, date: '2026-09-01', due: '2026-09-30', count: 12, every: 'month' };
const ip = { id: 'IP', friendId: 'e', type: 'lend', cents: 833300 * 12, date: '2026-12-01', due: '2026-12-30', count: 12, every: 'month' };
const ticks = ['DK', 'DK', 'DK', 'IP'].map((loanId, i) => ({ id: 't' + i, friendId: 'e', type: 'repay', cents: loanId === 'DK' ? 666700 : 833300, loanId }));
const s = schedule([dk, ip, ...ticks], 'e');
assert.deepStrictEqual(s.filter(p => p.loanId === 'DK' && !p.left).map(p => p.date), ['2026-09-30', '2026-10-30', '2026-11-30']);
assert.deepStrictEqual(s.filter(p => p.loanId === 'IP' && !p.left).map(p => p.date), ['2026-12-30']);
assert.strictEqual(s.find(p => p.loanId === 'DK' && p.n === 6).date, '2027-02-28'); // "every 30th" clamps in Feb
assert.deepStrictEqual(status([dk, ip, ...ticks], 'e', '2026-12-28'), { kind: 'soon', due: '2026-12-30', cents: 666700, n: 4, of: 12 });
// Both loans due Dec 30 and neither ticked: amounts add up
assert.deepStrictEqual(status([dk, ip, ...ticks.slice(0, 3)], 'e', '2026-12-28'), { kind: 'soon', due: '2026-12-30', cents: 1500000 });

// Calendar file
const ics = toICS({ uid: 'x', due: '2026-12-31', summary: 'Ana owes you ₱1,500', description: 'a; b' });
assert.ok(ics.includes('DTSTART;VALUE=DATE:20261231\r\n'));
assert.ok(ics.includes('DTEND;VALUE=DATE:20270101\r\n'));
assert.ok(ics.includes('SUMMARY:Ana owes you ₱1\\,500'));
assert.ok(ics.includes('TRIGGER:PT9H'));
assert.ok(!ics.includes('RRULE'));
assert.ok(toICS({ uid: 'x', due: '2026-12-31', summary: 's', description: 'd', count: 6, every: '2weeks' })
  .includes('RRULE:FREQ=WEEKLY;INTERVAL=2;COUNT=6\r\n'));
assert.ok(toICS({ uid: 'x', due: '2026-12-31', summary: 's', description: 'd', count: 3, every: 'month' })
  .includes('RRULE:FREQ=MONTHLY;COUNT=3\r\n'));

console.log('all good');
