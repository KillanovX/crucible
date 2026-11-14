'use strict';
// Minimal test runner: node test/run.js
const assert = require('assert');
const { parse, format, sum } = require('../src/duration');

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('parses single units', () => {
  assert.strictEqual(parse('90s'), 90000);
  assert.strictEqual(parse('2h'), 7200000);
  assert.strictEqual(parse('250ms'), 250);
});
test('parses combined units with spaces', () => {
  assert.strictEqual(parse('1h30m'), 5400000);
  assert.strictEqual(parse(' 2d 4h '), 187200000);
});
test('units are case-insensitive', () => {
  assert.strictEqual(parse('1H30M'), 5400000);
});
test('accepts decimals', () => {
  assert.strictEqual(parse('1.5h'), 5400000);
});
test('rejects invalid input', () => {
  for (const bad of ['', 'abc', '10', '5x', 'h1']) assert.throws(() => parse(bad), /invalid duration/);
  assert.throws(() => parse(42), TypeError);
});
test('formats durations', () => {
  assert.strictEqual(format(5400000), '1h30m');
  assert.strictEqual(format(90061000), '1d1h1m1s');
  assert.strictEqual(format(0), '0s');
  assert.strictEqual(format(-5400000), '-1h30m');
});
test('sums mixed items', () => {
  assert.strictEqual(sum(['1h', '30m', 900000]), 6300000);
  assert.strictEqual(sum([]), 0);
});

let failed = 0;
for (const t of tests) {
  try { t.fn(); console.log(`ok   ${t.name}`); }
  catch (e) { failed++; console.log(`FAIL ${t.name}\n     ${e.message.split('\n')[0]}`); }
}
console.log(`\n${tests.length - failed}/${tests.length} passed`);
process.exit(failed ? 1 : 0);
