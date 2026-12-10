// Run: node test.js
const assert = require('assert');
const { balance, status, toICS } = require('./logic.js');

const tx = [
  { friendId: 'a', type: 'lend', cents: 150000, date: '2026-12-01', due: '2026-12-12' },
  { friendId: 'a', type: 'lend', cents: 50000, date: '2026-12-02', due: '2026-12-31' },
  { friendId: 'a', type: 'repay', cents: 20000, date: '2026-12-05' },
  { friendId: 'b', type: 'lend', cents: 10000, date: '2026-12-01', due: '2026-12-01' },
  { friendId: 'b', type: 'repay', cents: 10000, date: '2026-12-02' },
  { friendId: 'c', type: 'lend', cents: 999, date: '2026-12-01' },
];

assert.strictEqual(balance(tx, 'a'), 180000);
assert.strictEqual(balance(tx, 'b'), 0);
assert.strictEqual(balance(tx, 'nobody'), 0);

assert.deepStrictEqual(status(tx, 'a', '2026-12-10'), { kind: 'soon', due: '2026-12-12' });
assert.deepStrictEqual(status(tx, 'a', '2026-12-13'), { kind: 'overdue', due: '2026-12-12' });
assert.deepStrictEqual(status(tx, 'a', '2026-12-01'), { kind: 'later', due: '2026-12-12' });
assert.strictEqual(status(tx, 'b', '2026-12-10'), null);   // paid off, so not overdue
assert.strictEqual(status(tx, 'c', '2026-12-10'), null);   // no due date

const ics = toICS({ uid: 'x', due: '2026-12-31', summary: 'Ana owes you ₱1,500', description: 'a; b' });
assert.ok(ics.includes('DTSTART;VALUE=DATE:20261231\r\n'));
assert.ok(ics.includes('DTEND;VALUE=DATE:20270101\r\n'));
assert.ok(ics.includes('SUMMARY:Ana owes you ₱1\\,500'));
assert.ok(ics.includes('TRIGGER:PT9H'));

console.log('all good');
