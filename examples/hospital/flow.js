// Times in hours. The bed queue is FIFO within each unit, in decision-time order.
function simulate(profile, { rate = 90, ward = 60, icu = 6, seed = 4217 } = {}) {
  if (![rate, ward, icu].every((n) => Number.isInteger(n) && n > 0 && n <= 500))
    throw Error('Invalid capacity');
  const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) + 0.5) / 4294967296;
  const normal = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
  const lognormal = (median, sigma) => median * Math.exp(sigma * normal());
  const spread = (q) => Math.log(q.p75 / q.p25) / 1.349;
  const horizon = 720;
  const events = [];
  const cases = [];
  // 14 days to fill beds, then 30 days of observations.
  for (let arrival = -336; (arrival += (-Math.log(random()) * 24) / rate) < horizon;) {
    const u = random();
    const unit = u < 0.02 ? 'icu' : u < 0.115 ? 'ward' : 'home';
    const edHours = lognormal(3, 0.72);
    const decision = arrival + edHours;
    const stay =
      unit === 'icu'
        ? lognormal(profile.icu_hours.median, spread(profile.icu_hours))
        : lognormal(profile.mimic_days.median * 24, spread(profile.mimic_days));
    cases.push({ arrival, decision, unit, stay });
  }
  const beds = { ward: Array(ward).fill(-Infinity), icu: Array(icu).fill(-Infinity) };
  let arrivals = 0,
    admitted = 0;
  const waits = [];
  for (const { arrival, decision, unit, stay } of cases.sort((a, b) => a.decision - b.decision)) {
    events.push([arrival, 'ed', 1]);
    if (arrival >= 0) arrivals++;
    if (unit === 'home') {
      events.push([decision, 'ed', -1]);
      continue;
    }
    const available = beds[unit];
    const earliest = Math.min(...available);
    const start = Math.max(earliest, decision);
    available[available.indexOf(earliest)] = start + stay;
    if (decision >= 0 && decision < horizon) {
      admitted++;
      waits.push(start - decision);
    }
    events.push(
      [decision, 'waiting', 1],
      [start, 'waiting', -1],
      [start, 'ed', -1],
      [start, unit, 1],
      [start + stay, unit, -1],
    );
  }
  const census = { ed: 0, waiting: 0, icu: 0, ward: 0 };
  const hours = [];
  events.sort((a, b) => a[0] - b[0]);
  let i = 0;
  for (let hour = 0; hour < horizon; hour++) {
    while (i < events.length && events[i][0] <= hour) {
      const [, key, change] = events[i++];
      census[key] += change;
    }
    hours.push({ ...census });
  }
  waits.sort((a, b) => a - b);
  return { hours, arrivals, admitted, p90: waits[Math.floor(waits.length * 0.9)] || 0 };
}
if (typeof module !== 'undefined') module.exports = simulate;
