import { describe, expect, it } from 'vitest';
import { checkLines, clockOf, dueReasons, eventsOf, fitting, forecast, forecastLines, paceOf, parsePlan, perWeight, planReasons, reviewLine, simulate, taskWeight, trueness } from './limit-forecast.mjs';

const HOUR = 3_600_000;
// Midnight by the clock of the machine, since the quarters of a day are read by it.
const start = new Date(2030, 4, 6).getTime();
const resets = start + 168 * HOUR;
const at = (hours) => start + hours * HOUR;
const time = (hours) => new Date(at(hours)).toISOString();
/** One event an hour. */
const steady = (name, weight, from, to) => Array.from({ length: to - from }, (_, i) => ({ name, at: at(from + i + 1), weight }));
const plan = (sessions, over = {}) => parsePlan(JSON.stringify({ leave: [3, 5], sessions, ...over }));
const estimate = (over) => ({ given: time(48), ...over });
// Ten weigh a per cent: Oak and Elm at 5 an hour each spend a per cent an hour together.
const both = [...steady('Oak', 5, 0, 48), ...steady('Elm', 5, 0, 48)];
const figures = [{ at: at(48), used: 48, resets }];
const told = (sessions, over = {}, more = {}) => forecast({ figures, plan: plan(sessions, over), events: { spent: both, opened: [] }, now: at(48), ...more });
const idle = { works: false };
/** How far a result of many draws is from what is reckoned by hand, as a part of it. */
const off = (value, expected) => Math.abs(value - expected) / expected;
const NEAR = 0.06;

describe('limit-forecast', () => {
  it('stops a session at its share, which the plain pace does not', () => {
    const f = told({ Oak: { works: true, share: 10, before: 24 }, Elm: { works: true, share: 100, before: 24 } });
    expect(f.plain).toBeCloseTo(120);
    expect(off(f.spend.likely, 70)).toBeLessThan(NEAR);
  });

  it('counts a session the plan does not name, and says so', () => {
    const f = told({ Oak: idle });
    expect(off(f.spend.likely, 60)).toBeLessThan(NEAR);
    expect(planReasons(f, [3, 5])).toContain('Elm is not in the plan');
  });

  it('gives a session of which nothing is known anything up to its share', () => {
    const { spend } = told({ Oak: idle, Elm: idle, Ash: { works: true, share: 8 } });
    expect(off(spend.likely, 4)).toBeLessThan(NEAR);
    expect(spend.low).toBeLessThan(1.5);
    expect(spend.high).toBeGreaterThan(6.5);
  });

  it('adds what was spent since the last figure, and nothing from after its moment', () => {
    const events = { spent: [...both, ...steady('Oak', 5, 48, 52), ...steady('Oak', 500, 52, 60)], opened: [] };
    expect(forecast({ figures: [...figures, { at: at(60), used: 90, resets }], plan: plan({}), events, now: at(52) }).used).toBeCloseTo(50);
  });

  it('gives no forecast for a week without a figure, or with too small a one', () => {
    expect(forecast({ figures: [], plan: plan({}), events: { spent: [], opened: [] }, now: at(1) }).none).toMatch(/no figure/);
    expect(told({}, {}, { figures: [{ at: at(48), used: 3, resets }] }).none).toMatch(/too little/);
  });

  it('says the same twice on the same figures', () => {
    expect(told({}).spend).toEqual(told({}).spend);
  });

  describe('what the sessions say lies ahead', () => {
    const phases = (...list) => ({ works: true, estimate: estimate({ phases: list }) });

    it('is followed from phase to phase', () => {
      // A half per cent an hour is Oak's usual: 20 hours of nothing, then 100 at twice.
      expect(off(told({ Oak: phases({ from: time(48), pace: 0 }, { from: time(68), pace: 2 }), Elm: idle }).spend.likely, 100)).toBeLessThan(NEAR);
    });

    it('widens the range by a beginning nobody is sure of', () => {
      const [sure, unsure] = [time(68), [time(58), time(68), time(148)]].map((from) => told({ Oak: phases({ from: time(48), pace: 0 }, { from, pace: 1 }), Elm: idle }).spend);
      expect(unsure.high - unsure.low).toBeGreaterThan(2 * (sure.high - sure.low));
    });

    it('covers both reckonings and tells both where the queue asks for much less than the pace', () => {
      const sessions = { Oak: { works: true, taskCost: [1, 1, 1], estimate: estimate({ tasks: [10, 10, 10], size: [1, 1, 1] }) }, Elm: idle };
      const f = told(sessions);
      const [oak] = f.working;
      expect(off(oak.byPace.likely, 60)).toBeLessThan(NEAR);
      expect(off(oak.byQueue.likely, 10)).toBeLessThan(NEAR);
      expect(oak.spend.low).toBeLessThan(20);
      expect(oak.spend.high).toBeGreaterThan(50);
      expect(forecastLines(f, plan(sessions), at(48)).join('\n')).toMatch(/two reckonings differ: 60% .* by its pace, 10% .* by its queue/);
    });

    it('takes a task of half the size for half the cost', () => {
      // Ten of weight, a per cent, between two pull requests.
      const events = { spent: both, opened: [2, 4, 6, 8, 10].map((h) => ({ name: 'Oak', at: at(h) })) };
      const half = (more) => told({ Oak: { works: true, ...more, estimate: estimate({ tasks: [10, 10, 10], size: [0.5, 0.5, 0.5] }) }, Elm: idle }, {}, { events }).working[0].byQueue.likely;
      expect(off(half({}), 5)).toBeLessThan(NEAR);
      // A cost told is that of these very tasks.
      expect(off(half({ taskCost: [1, 1, 1] }), 10)).toBeLessThan(NEAR);
    });

    it('is corrected by how the older estimates came true, once there are a few', () => {
      const own = [...steady('Oak', 10, 0, 48), ...steady('Oak', 5, 48, 120)];
      const given = (hours) => ({ given: at(hours), phases: [{ from: { low: at(hours), likely: at(hours), high: at(hours) }, pace: 1 }] });
      expect(trueness([given(48), given(72)], own, at(96))).toBeNull();
      const came = trueness([given(48), given(72), given(96)], own, at(120));
      expect(came.count).toBe(3);
      expect(came.likely).toBeGreaterThan(0.45);
      expect(came.likely).toBeLessThan(0.75);
    });
  });

  describe('what a per cent is worth', () => {
    it('is measured anew when the last points clearly say otherwise', () => {
      const halved = [{ at: at(24), used: 24, resets }, { at: at(48), used: 72, resets }];
      expect(perWeight(halved, both, [], at(48)).likely).toBeCloseTo(0.2);
      const even = [{ at: at(24), used: 24, resets }, { at: at(48), used: 49, resets }];
      expect(perWeight(even, both, [], at(48)).likely).toBeCloseTo(49 / 480);
    });

    it('is turned over at a change, until the new one can be measured', () => {
      const changes = [{ at: at(49), times: 2 }];
      expect(perWeight(figures, both, changes, at(48)).likely).toBeCloseTo(0.1);
      expect(perWeight(figures, both, changes, at(50)).likely).toBeCloseTo(0.2);
    });

    it('makes the hours after a change ahead dearer', () => {
      expect(off(told({ Oak: idle }, { changes: [{ at: time(108), times: 2 }] }).spend.likely, 90)).toBeLessThan(NEAR);
    });
  });

  it('makes what a queue asks for dearer after a change, for who works and who waits', () => {
    const queue = { taskCost: [1, 1, 1], estimate: estimate({ tasks: [10, 10, 10] }) };
    const f = told({ Oak: { works: true, ...queue }, Elm: { works: false, ...queue } }, { changes: [{ at: time(108), times: 2 }] });
    expect(off(f.working[0].byQueue.likely, 15)).toBeLessThan(NEAR);
    expect(f.waiting[0].asks.likely).toBeCloseTo(15);
  });

  it('names a beginning nobody is sure of as what is least certain', () => {
    const list = [{ from: time(48), pace: 0 }, { from: [time(50), time(100), time(160)], pace: 1 }];
    expect(told({ Oak: { works: true, estimate: estimate({ phases: list }) }, Elm: idle }).widest).toBe('when phase 2 begins for Oak');
  });

  it('gives a session no more than its share for what it had spent of a week that ended', () => {
    expect(told({ Oak: { works: true, share: 10, before: 90 }, Elm: idle }).working[0].room).toBeCloseTo(10);
  });

  it('reads how a day\'s spending lies over its quarters, from a few days or not at all', () => {
    const nights = steady('Oak', 1, 0, 96).filter((e) => new Date(e.at).getHours() >= 6);
    expect(clockOf(nights, at(96))[0]).toBeLessThan(0.1);
    expect(clockOf(nights, at(96))[2]).toBeCloseTo(4 / 3, 1);
    expect(clockOf(steady('Oak', 1, 0, 24), at(24))).toEqual([1, 1, 1, 1]);
  });

  it('gives a session that swings a wider range than a steady one', () => {
    const swinging = steady('Oak', 1, 0, 48).map((e, i) => ({ ...e, weight: i % 12 < 6 ? 0 : 10 }));
    const [even, uneven] = [steady('Oak', 5, 0, 48), swinging].map((own) => paceOf(own, start, at(48), 24));
    expect(even.high).toBeCloseTo(even.likely);
    expect(uneven.high).toBeGreaterThan(1.5 * uneven.likely);
    expect(paceOf([], start, at(48), 24)).toBeNull();
  });

  it('adds the ranges up as errors apart from each other, and names the widest', () => {
    const exact = (n) => ({ low: n, likely: n, high: n });
    const one = (name, off) => ({ name, room: null, pace: { low: 10 - off, likely: 10, high: 10 + off }, phases: [{ from: exact(0), pace: 1 }], tasks: null, cost: null, came: null });
    const { points: [spend], widest } = simulate([one('Oak', 3), one('Elm', 4)], { ratio: exact(1), ahead: (moment) => moment, end: 1, points: [1] });
    expect(off(spend.likely, 20)).toBeLessThan(NEAR);
    expect(off(spend.high - spend.low, 10)).toBeLessThan(NEAR);
    expect(widest).toBe('the pace of Elm');
  });

  it('reads what a pull request cost from all that was spent between them', () => {
    const opened = [10, 20, 30, 40, 50].map((h) => ({ name: 'Oak', at: at(h) }));
    const spent = steady('Oak', 1, 0, 50).map((e) => ({ ...e, weight: e.at > at(40) ? 5 : 1 }));
    expect(taskWeight(spent, opened)).toMatchObject({ low: 10, likely: 20, count: 4 });
    expect(taskWeight(spent, opened.slice(1))).toBeNull();
  });

  it('gives a pull request to the session that linked it first', () => {
    const t = (session, name, hours) => ({ session, name, helper: false, answers: [], opened: [{ url: 'pr/1', at: at(hours) }] });
    expect(eventsOf([t('s1', 'Oak', 5), t('s2', 'Elm', 3)]).opened).toEqual([{ name: 'Elm', at: at(3) }]);
  });

  it('offers what would be left to the postponed by priority, down to the least to be left', () => {
    const asks = (tasks, priority) => ({ works: false, priority, taskCost: [1, 1, 1], estimate: estimate({ tasks: [tasks, tasks, tasks] }) });
    const f = told({ Oak: { works: true, share: 30, before: 24 }, Elm: idle, Ash: asks(5, 2), Fir: asks(16, 1) });
    // 48 used and 30 to come leave 22: Fir's 16 fit, and Ash's 5 would go below 3.
    expect(fitting(f, [3, 5]).map(({ name, fits }) => [name, fits])).toEqual([['Fir', true], ['Ash', false], ['Elm', false]]);
  });

  describe('the review of the plan', () => {
    const reviewed = (hours, over = {}) => plan({}, { review: { every: 24, notSooner: 4, last: time(hours) }, ...over });
    const due = (hours, over) => dueReasons(reviewed(hours, over), start, at(48));

    it('is due by its time, a reset and a change, and never again within a few hours', () => {
      expect(due(40)).toEqual([]);
      expect(due(20)).toEqual(['its time has come']);
      expect(due(-1)).toContain('the limit has reset');
      expect(due(40, { changes: [{ at: time(42), times: 2 }] })).toEqual(['a per cent is worth something else now']);
      expect(due(46, { changes: [{ at: time(47), times: 2 }] })).toEqual([]);
    });

    it('is due when the figure leaves the way foretold, and not for a per cent of rounding', () => {
      const foretold = { at: at(40), end: resets, left: 4, way: [{ at: at(46), low: 45, high: 50 }, { at: at(52), low: 47, high: 53 }] };
      const line = (used, hours = 40) => reviewLine({ figures: [{ at: at(48), used, resets }], plan: reviewed(hours), foretold, now: at(48) });
      expect(line(44)).toMatch(/^4\.0% would be left/);
      expect(line(43)).toMatch(/^REVIEW the plan: 43% is used, less than the 45%/);
      expect(line(55)).toMatch(/^REVIEW the plan: 55% is used, more than the 53%/);
      expect(line(55, 46)).not.toMatch(/REVIEW/);
    });

    it('is asked for by a likely figure outside the aim and by a share used up', () => {
      const f = told({ Oak: { works: true, share: 0, before: 24 }, Elm: idle });
      expect(planReasons(f, [3, 5])).toEqual(['too much would be left', 'Oak has used its share up']);
      expect(planReasons(told({}), [3, 5])).toContain('too little would be left');
    });
  });

  it('says a past forecast beside what came and what the plain pace said', () => {
    const lines = checkLines({ figures: [...figures, { at: at(58), used: 53, resets }], plan: plan({ Oak: idle }), events: { spent: both, opened: [] }, older: [], at: at(48) });
    expect(lines[0]).toMatch(/told then: (4\.9|5\.0|5\.1)%/);
    expect(lines[1]).toMatch(/really spent: 5\.0%; the plain pace of the day before said 10%/);
  });

  it('refuses a plan it could only misread', () => {
    expect(() => parsePlan('{"sessions":{}}')).toThrow(/"leave"/);
    expect(() => plan({ Oak: {} })).toThrow(/"works" of Oak/);
    expect(() => plan({ Oak: { works: true, tasks: [1, 2, 3] } })).toThrow(/"tasks" of Oak is not known/);
    expect(() => plan({ Oak: { works: true, estimate: estimate({ tasks: [3, 2, 1] }) } })).toThrow(/"tasks" of Oak/);
    expect(() => plan({ Oak: { works: true, estimate: estimate({ phases: [{ from: 'soon', pace: 1 }] }) } })).toThrow(/no time/);
  });
});
