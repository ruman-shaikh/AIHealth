const test = require('node:test');
const assert = require('node:assert/strict');
const simulate = require('./flow');
const profile = require('./benchmarks.json');
test('seeded event simulation respects capacity and queue membership', () => {
  const base = simulate(profile);
  assert.deepEqual(base, simulate(profile));
  assert.equal(base.hours.length, 720);
  assert.ok(base.admitted > 0 && base.arrivals > base.admitted);
  for (const h of base.hours) {
    assert.ok(h.icu <= 6 && h.ward <= 60 && h.waiting <= h.ed);
    assert.ok(Object.values(h).every((n) => n >= 0));
  }
  const constrained = simulate(profile, { ward: 40 });
  assert.equal(constrained.arrivals, base.arrivals);
  assert.ok(constrained.p90 > base.p90);
});
