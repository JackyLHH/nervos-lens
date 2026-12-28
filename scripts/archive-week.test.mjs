import { lastCompleteWeek, auditWeek } from './archive-week.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

test('Monday in Beijing at 11:00 selects the seven completed UTC dates and is stable on a delayed run', () => {
  const week = lastCompleteWeek(Date.parse('2026-12-21T11:00:00+08:00'));
  assert.deepEqual(week, [14, 15, 16, 17, 18, 19, 20].map(n => '2026-12-' + n));
  assert.deepEqual(lastCompleteWeek(Date.parse('2026-12-24T02:00:00Z')), week);
  assert.equal(lastCompleteWeek(Date.parse('2027-01-04T02:00:00Z'))[0], '2026-12-28');
  assert.ok(lastCompleteWeek(Date.parse('2028-03-06T02:00:00Z')).includes('2028-02-29'));
});

test('earlier gaps stay visible, late issues clear them, and future dates are never counted', () => {
  const files = day => ['analysis.json', ...['md','json','pdf'].map(ext => 'Nervos-Today-2026-12-' + day + '.' + ext)]
    .map(name => '2026/12/2026-12-' + day + '/' + name);
  const first = Array.from({ length: 15 }, (_, i) => i + 14).filter(d => d !== 18).flatMap(files);
  const result = auditWeek(first.slice(0, -5), '2026-12-27');
  assert.equal(result.archivedThisWeek, 6);
  assert.deepEqual(result.missing, ['2026-12-18', '2026-12-27']);
  assert.deepEqual(auditWeek(first.concat(files(18)), '2026-12-27').missing, []);
  assert.deepEqual(result.missingWeeks, ['2026-12-27']);
  const weekly = files(27).map(path => 'weekly/' + path.replace('Nervos-Today', 'Nervos-Weekly'));
  assert.deepEqual(auditWeek(first.concat(weekly), '2027-01-03').missingWeeks, ['2027-01-03']);
});
