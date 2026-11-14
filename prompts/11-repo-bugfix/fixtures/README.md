# tempo-curto

Tiny library to parse and format human durations. No dependencies.

```js
const { parse, format, sum } = require('./src/duration');
parse('1h30m');        // 5400000
format(5400000);       // '1h30m'
sum(['1h', '30m', 900000]); // 6300000
```

## parse(text) → milliseconds

- A duration is one or more `<number><unit>` groups, optionally separated by spaces: `"2d 4h"`, `"1h30m"`, `"90s"`.
- Units: `d` (days), `h` (hours), `m` (minutes), `s` (seconds), `ms` (milliseconds). Units are case-insensitive: `"1H30M"` is valid.
- Numbers may have a decimal part with a dot: `"1.5h"` is 5400000.
- Leading and trailing whitespace is ignored.
- Anything else (empty text, unknown units, numbers without unit, stray characters) throws an `Error` whose message starts with `invalid duration`.
- A non-string argument throws a `TypeError`.

## format(ms) → text

- Rounds to the nearest whole second first, then writes days, hours, minutes and seconds, largest first, skipping zero units: `format(90061000)` is `'1d1h1m1s'`.
- `format(0)` (and anything that rounds to 0) is `'0s'`.
- Negative values get a leading minus: `format(-5400000)` is `'-1h30m'`.

## sum(items) → milliseconds

- Adds a list of durations. Each item is either a text duration (parsed with `parse`) or a number of milliseconds.
- `sum([])` is `0`.

## Tests

`node test/run.js`
