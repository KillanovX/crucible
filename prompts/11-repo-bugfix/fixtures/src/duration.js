'use strict';

const UNITS = { d: 86400000, h: 3600000, m: 60000, s: 1000, ms: 1 };
const ORDER = [['d', UNITS.d], ['h', UNITS.h], ['m', UNITS.m]];

function invalid(input) {
  return new Error(`invalid duration: ${JSON.stringify(input)}`);
}

function parse(input) {
  if (typeof input !== 'string') throw new TypeError('duration must be a string');
  const text = input.trim();
  const re = /(\d+)\s*(ms|d|h|m|s)/g;
  let total = 0;
  let consumed = '';
  let match;
  while ((match = re.exec(text)) !== null) {
    total += Number(match[1]) * UNITS[match[2]];
    consumed += match[0].replace(/\s+/g, '');
  }
  if (!consumed || consumed !== text.replace(/\s+/g, '')) throw invalid(input);
  return total;
}

function format(ms) {
  if (ms < 0) return '-' + format(-ms);
  let rest = ms;
  const parts = [];
  for (const [unit, size] of ORDER) {
    const n = Math.floor(rest / size);
    if (n) parts.push(n + unit);
    rest -= n * size;
  }
  const seconds = Math.round(rest / 1000);
  if (seconds) parts.push(seconds + 's');
  return parts.join('') || '0s';
}

function sum(items) {
  return items.reduce((acc, item) => acc + (typeof item === 'number' ? item : parse(item)));
}

module.exports = { parse, format, sum, UNITS };
