import { describe, expect, it } from 'vitest';
import { createGame, BEHIND } from './game';
import { HALF, createStreet, isSafe, spread } from './street';

const run = (g: ReturnType<typeof createGame>, seconds: number) => { const out = []; for (let t = 0; t < seconds; t += 1 / 60) out.push(...g.update(1 / 60)); return out; };
/** An empty stretch of pavement, so a test can put exactly what it needs in it. */
function quiet(mode: 'city' | 'gentle' = 'city') {
  const g = createGame(1, mode);
  for (let i = -5; i < 30; i++) Object.assign(g.street.row(i)!, { ground: 'walk', lane: undefined, rail: undefined, pads: undefined, nest: undefined, banner: undefined, items: [], props: [], blocked: new Set() });
  return g;
}
const hop = (g: ReturnType<typeof createGame>, dir: 'up' | 'left' | 'right' | 'down' = 'up') => { g.hop(dir); return run(g, 0.2); };

describe('the street', () => {
  it('can always be crossed, whatever the seed', () => {
    for (let seed = 0; seed < 300; seed++) {
      const street = createStreet(seed); let reach = new Set([0]);
      for (let i = 0; i < 220; i++) {
        const row = street.row(i)!;
        reach = isSafe(row.ground) ? spread(reach, c => !row.blocked.has(c)) : row.pads ? spread(reach, c => row.pads!.has(c)) : new Set(Array.from({ length: HALF * 2 + 1 }, (_, c) => c - HALF));
        expect(reach.size, `seed ${seed} row ${i} ${row.ground}`).toBeGreaterThan(0);
        for (const item of row.items) expect(row.blocked.has(item.col)).toBe(false);
      }
    }
  });
  it('differs between seeds, repeats for the same one, and always brings a nest', () => {
    const plan = (seed: number) => { const s = createStreet(seed); return Array.from({ length: 60 }, (_, i) => s.row(i)!); };
    const key = (rows: ReturnType<typeof plan>) => rows.map(r => r.ground + [...r.blocked]).join();
    expect(key(plan(1))).toBe(key(plan(1))); expect(new Set([1, 2, 3, 4, 5].map(s => key(plan(s)))).size).toBe(5);
    for (let s = 0; s < 50; s++) expect(plan(s).some(r => r.nest !== undefined)).toBe(true);
  });
});

describe('lily pads and trains', () => {
  const onPad = (mode: 'city' | 'gentle' = 'city') => { const g = quiet(mode); Object.assign(g.street.row(1)!, { ground: 'pads', pads: new Set([0, 1]) }); hop(g); return g; };
  it('a pad sinks under her, sooner in the city', () => {
    const g = onPad(), out = run(g, 2); expect(g.over).toBe('sunk'); expect(out.some(e => e.type === 'sinking')).toBe(true);
    const slow = onPad('gentle'); run(slow, 2.5); expect(slow.over).toBe(null);
  });
  it('floats back up once she hops off, and holds her in wellies', () => {
    const g = onPad(); run(g, 1.2); expect(g.street.row(1)!.sunk!.get(0)).toBeGreaterThan(0.5);
    hop(g, 'right'); run(g, 1.2); expect(g.over).toBe(null); expect(g.street.row(1)!.sunk!.get(0)).toBeLessThan(0.1);
    const w = onPad(); w.boots = 5; run(w, 3); expect(w.over).toBe(null);
  });
  it('the bell rings, then the horn, well before the train; it works even if the crossing appears late', () => {
    for (const late of [0, 1.2]) {
      const g = quiet(); Object.assign(g.street.row(4)!, { ground: 'rail', rail: { dir: 1, period: 5, clock: 2.6 + late } });
      const seen: string[] = [], when: Record<string, number> = {}; for (let t = 0; t < 4; t += 1 / 60) for (const e of g.update(1 / 60)) { seen.push(e.type); when[e.type] ??= t; }
      expect(seen.filter(e => e === 'bell').length).toBeGreaterThan(6); expect(when.bell).toBeLessThan(0.1); expect(when.train - when.horn).toBeGreaterThan(0.9); expect(seen.filter(e => e === 'train').length).toBe(1);
    }
  });
});

describe('the duck', () => {
  it('scores a point a row, once', () => { const g = quiet(); hop(g); hop(g); hop(g, 'down'); hop(g); expect(g.points).toBe(2); });
  it('is stopped by things in the way', () => { const g = quiet(); g.street.row(1)!.blocked.add(0); expect(hop(g).some(e => e.type === 'bump')).toBe(true); expect(g.duck.row).toBe(0); });
  it('banks her ducklings at the nest', () => {
    const g = quiet(); g.street.row(1)!.items.push({ kind: 'duckling', col: 0 });
    Object.assign(g.street.row(4)!, { ground: 'grass', nest: 3 });
    hop(g); expect(g.pot).toBe(5); hop(g); hop(g); expect(g.pot).toBe(7);
    hop(g); expect(g).toMatchObject({ home: 1, pot: 0, ducklings: [], points: 4 + 8 });
  });
  it('is hit by a car, unless she has the umbrella', () => {
    for (const umbrella of [false, true]) {
      const g = quiet(); g.umbrella = umbrella;
      Object.assign(g.street.row(1)!, { ground: 'road', lane: { dir: 1, speed: 0, phase: 0, movers: [{ kind: 'taxi', at: 0, length: 2.3, tint: 0 }] } });
      hop(g); expect(g.over).toBe(umbrella ? null : 'traffic'); expect(g.umbrella).toBe(false);
    }
  });
  it('rides a log, and falls in without one', () => {
    for (const at of [0, 9]) {
      const g = quiet(); Object.assign(g.street.row(1)!, { ground: 'river', lane: { dir: 1, speed: 1, phase: 0, movers: [{ kind: 'log_long', at, length: 3.7, tint: 0 }] } });
      hop(g); run(g, 1); expect(g.over).toBe(at ? 'water' : null); if (!at) expect(g.duck.x).toBeGreaterThan(0.8);
    }
  });
  it('walks on water in wellies, which last until she is out', () => {
    const g = quiet(); g.boots = 0.1; Object.assign(g.street.row(1)!, { ground: 'pads', pads: new Set() });
    hop(g); run(g, 1); expect(g.over).toBe(null); hop(g); expect(g.over).toBe(null); run(g, 0.1); expect(g.boots).toBe(0);
  });
  it('is taken by the hawk if she waits, with a warning first', () => {
    const g = quiet(); run(g, 20); expect(g.over).toBe(null);
    hop(g); const events = run(g, BEHIND / 0.5 + 1).map(e => e.type); expect(g.over).toBe('hawk'); expect(events.indexOf('hawk-near')).toBeLessThan(events.indexOf('over'));
  });
  it('whistles the traffic to a stop', () => {
    const g = quiet(); const row = g.street.row(6)!; Object.assign(row, { ground: 'road', lane: { dir: 1, speed: 3, phase: 0, movers: [] } });
    g.whistle = 5; run(g, 1.5); const phase = row.lane!.phase; run(g, 1); expect(row.lane!.phase - phase).toBeLessThan(0.02);
  });
});
