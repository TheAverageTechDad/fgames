// The rules of Duck Crossing, with no graphics: hops, traffic, floating logs, ducklings, power-ups and the hawk.
import { HALF, TRAIN, TRAIN_SPEED, createStreet, isWater, moverX, railX, RAIL_WARNING, type ItemKind, type Mover, type Power, type Row } from './street';

export type Mode = 'gentle' | 'city';
export type Dir = 'up' | 'down' | 'left' | 'right';
export type End = 'traffic' | 'train' | 'water' | 'sunk' | 'hawk';
export type DuckEvent =
  | { type: 'hop' } | { type: 'bump' } | { type: 'land'; row: Row } | { type: 'step'; points: number }
  | { type: 'pick'; kind: ItemKind; x: number; row: number } | { type: 'join'; from: { x: number; row: number }[] }
  | { type: 'nest'; count: number; points: number; x: number; row: number } | { type: 'saved' } | { type: 'banner'; text: string }
  | { type: 'sinking'; deep: number } | { type: 'bell' | 'horn'; away: number } | { type: 'train'; away: number; dir: 1 | -1 } | { type: 'hawk-near' } | { type: 'over'; how: End };

export const HOP = 0.15, BEHIND = 4.4, WHISTLE = 5.5, BOOTS = 9, SINK = { city: 1.9, gentle: 3.8 };     // seconds a lily pad holds her
const DUCK = 0.2, DIRS: Record<Dir, [number, number]> = { up: [0, 1], down: [0, -1], left: [-1, 0], right: [1, 0] };
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function createGame(seed: number, mode: Mode = 'city') {
  const pace = mode === 'gentle' ? 0.15 : 1, street = createStreet(seed, pace), events: DuckEvent[] = [], banners = new Set<number>();
  const duck = { x: 0, row: 0, fromX: 0, fromRow: 0, hop: 1, facing: 'up' as Dir, ride: null as null | { row: Row; mover: Mover; offset: number }, swept: false };
  const state = {
    seed, mode, street, duck, camera: 0, started: false, over: null as End | null, time: 0,
    points: 0, steps: 0, home: 0, ducklings: [] as ('duckling' | 'gold')[], pot: 0,
    umbrella: mode === 'gentle', whistle: 0, boots: 0, safe: 0, traffic: 1, hawk: 0
  };
  let queued: Dir | null = null, hawkCried = false, gurgle = 0;
  const emit = (e: DuckEvent) => events.push(e);
  const at = (i: number) => street.row(i)!;

  function hop(dir: Dir) {
    if (state.over) return;
    if (duck.hop < 1) { if (duck.hop > 0.35) queued = dir; return; }
    const [dx, dz] = DIRS[dir]; duck.facing = dir;
    const target = at(duck.row + dz); let x = duck.x + dx, ride: typeof duck.ride = null;
    if (duck.row + dz < state.camera - BEHIND - 1 || !target) return emit({ type: 'bump' });
    if (target.ground === 'river') {
      // step onto whatever is floating there, snapped to a whole place along it
      const mover = target.lane!.movers.find(m => Math.abs(x - moverX(target, m)) < m.length / 2 + 0.3);
      if (mover) { const places = Math.max(1, Math.floor(mover.length)), raw = x - moverX(target, mover); ride = { row: target, mover, offset: clamp(Math.round(raw + (places - 1) / 2), 0, places - 1) - (places - 1) / 2 }; }
      else if (state.boots) x = Math.round(x);
    } else {
      const open = (c: number) => Math.abs(c) <= HALF && !target.blocked.has(c), near = Math.round(x);
      // coming off a log you're between columns: take the nearer one, or its neighbour if that's blocked
      const col = [near, near + (x > near ? 1 : -1)].find(c => open(c) && Math.abs(c - x) < 0.8 && (dz !== 0 || Math.sign(c - duck.x) === dx));
      if (col === undefined) return emit({ type: 'bump' });
      x = col;
    }
    if (Math.abs(x) > HALF + 0.6 && !ride) return emit({ type: 'bump' });
    Object.assign(duck, { fromX: duck.x, fromRow: duck.row, row: duck.row + dz, x, ride, hop: 0 });
    state.started = true; emit({ type: 'hop' });
  }

  function join(kind: 'duckling' | 'gold') { state.ducklings.push(kind); state.pot += kind === 'gold' ? 20 : 5; }
  function pick(row: Row, kind: ItemKind) {
    emit({ type: 'pick', kind, x: duck.x, row: row.index });
    if (kind === 'duckling' || kind === 'gold') join(kind); else power(kind);
  }
  function power(kind: Power) {
    if (kind === 'umbrella') state.umbrella = true;
    if (kind === 'whistle') state.whistle = WHISTLE;
    if (kind === 'boots') state.boots = BOOTS;
    if (kind === 'bread') {
      const from: { x: number; row: number }[] = [];
      for (let i = duck.row - 4; i <= duck.row + 9; i++) {
        const row = street.rows.get(i); if (!row) continue;
        row.items = row.items.filter(item => { if (item.kind !== 'duckling' && item.kind !== 'gold') return true; from.push({ x: item.col, row: i }); join(item.kind); return false; });
      }
      emit({ type: 'join', from });
    }
    emit({ type: 'banner', text: { umbrella: 'Umbrella! Takes one hit', whistle: 'Whistle! Traffic stops', bread: 'Bread! Here they come', boots: 'Wellies! Walk on water' }[kind] });
  }

  function land() {
    const row = at(duck.row);
    if (duck.row > state.steps) {
      const n = duck.row - state.steps; state.steps = duck.row; state.points += n; state.pot += state.ducklings.length * n; emit({ type: 'step', points: state.points });
    }
    const pad = row.ground === 'pads' && row.pads!.has(Math.round(duck.x));
    if (isWater(row) && !duck.ride && !pad && !state.boots) return end('water');
    emit({ type: 'land', row });
    const got = row.items.findIndex(item => Math.abs(item.col - duck.x) < 0.5);
    if (got >= 0) pick(row, row.items.splice(got, 1)[0].kind);
    if (row.ground === 'grass' && state.ducklings.length) {
      const nest = [0, 1, -1, 2, -2].map(d => street.row(duck.row + d)).find(r => r?.nest !== undefined);
      if (nest) { emit({ type: 'nest', count: state.ducklings.length, points: state.pot, x: nest.nest!, row: nest.index }); state.points += state.pot; state.home += state.ducklings.length; state.ducklings = []; state.pot = 0; }
    }
    for (let i = duck.row; i <= duck.row + 2; i++) { const text = at(i).banner; if (text && !banners.has(i)) { banners.add(i); emit({ type: 'banner', text }); } }
  }

  function end(how: End) { if (!state.over) { state.over = how; queued = null; emit({ type: 'over', how }); } }
  function hit(how: 'traffic' | 'train') {
    if (state.safe > 0) { state.safe = Math.max(state.safe, 0.3); return; }     // a long bus can't get her twice
    if (!state.umbrella) return end(how);
    state.umbrella = false; state.safe = 1.6; emit({ type: 'saved' });
  }

  function step(dt: number) {
    state.time += dt;
    for (let i = Math.floor(state.camera) - 8; i <= duck.row + 24; i++) at(i);
    street.forget(Math.floor(state.camera) - 18);
    state.traffic += ((state.whistle > 0 ? 0 : 1) - state.traffic) * Math.min(1, dt * 5);
    for (const row of street.rows.values()) {
      if (row.lane) row.lane.phase += row.lane.dir * row.lane.speed * dt * (row.ground === 'river' ? 1 : state.traffic);
      if (row.rail) {
        const r = row.rail, away = Math.abs(row.index - duck.row); r.clock += dt;
        // the bell rings for as long as the lights flash, however late the crossing comes into view
        if (row.index > state.camera - 5 && row.index < state.camera + 13 && r.clock >= r.period - RAIL_WARNING) {
          if (r.clock >= (r.ding ?? 0)) { r.ding = r.clock + 0.3; emit({ type: 'bell', away }); }
          if (!r.horn && r.clock >= r.period - 1.1 && r.clock < r.period + 0.3) { r.horn = true; emit({ type: 'horn', away }); }
          if (!r.passed && r.clock >= r.period && r.clock < r.period + 0.4) { r.passed = true; emit({ type: 'train', away, dir: r.dir }); }
        }
        if (r.clock > r.period + (40 + TRAIN) / TRAIN_SPEED) { r.clock = 0; r.ding = undefined; r.horn = r.passed = false; }
      }
      // a lily pad goes under while she stands on it, and floats back up once she's gone
      if (row.pads) for (const c of row.pads) {
        const on = duck.row === row.index && duck.hop === 1 && Math.round(duck.x) === c && !state.boots && !state.over, was = row.sunk?.get(c) ?? 0;
        if (!on && !was) continue;
        const now = clamp(was + (on ? dt / SINK[mode] : state.over === 'sunk' ? 0 : -dt / 1.4), 0, 1); (row.sunk ??= new Map()).set(c, now);
        if (on && now > 0.3 && state.time > gurgle) { gurgle = state.time + 0.42 - now * 0.2; emit({ type: 'sinking', deep: now }); }
        if (on && now === 1) end('sunk');
      }
    }
    if (state.over) return;
    for (const key of ['whistle', 'safe'] as const) state[key] = Math.max(0, state[key] - dt);
    // the wellies never run out while you're standing in the water
    if (state.boots) state.boots = Math.max(isWater(at(duck.row)) ? 0.01 : 0, state.boots - dt);

    if (duck.ride) duck.x = moverX(duck.ride.row, duck.ride.mover) + duck.ride.offset;
    if (duck.hop < 1) { duck.hop = Math.min(1, duck.hop + dt / HOP); if (duck.hop === 1) land(); }
    if (state.over) return;
    if (duck.hop === 1 && Math.abs(duck.x) > HALF + 1.4) { duck.swept = true; return end('water'); }

    // which row is she over right now? halfway through a hop she changes rows
    const over = at(duck.hop < 0.5 ? duck.fromRow : duck.row), x = duck.hop < 1 ? duck.fromX + (duck.x - duck.fromX) * duck.hop : duck.x;
    if ((over.ground === 'road' || over.ground === 'bike') && over.lane!.movers.some(m => Math.abs(moverX(over, m) - x) < m.length / 2 + DUCK - 0.08)) hit('traffic');
    if (over.rail) { const t = railX(over.rail); if (t !== null && Math.abs(t - x) < TRAIN / 2 + DUCK) hit('train'); }
    if (state.over) return;

    // the view keeps drifting on; fall off the back of it and the hawk has you
    if (state.started) {
      const creep = mode === 'gentle' ? 0.24 : 0.5 + 0.4 * Math.min(1, state.steps / 220);
      state.camera += Math.max(creep, (duck.row - state.camera) * 3.2) * dt;
      const room = duck.row - (state.camera - BEHIND); state.hawk = clamp(1 - room / 1.6, 0, 1);
      if (state.hawk > 0 && !hawkCried) { hawkCried = true; emit({ type: 'hawk-near' }); }
      if (state.hawk === 0) hawkCried = false;
      if (room <= 0) return end('hawk');
    }
    if (queued && duck.hop === 1) { const dir = queued; queued = null; hop(dir); }
  }

  // small fixed steps, so a slow frame can't let a car jump over her
  let left = 0;
  function update(dt: number) { left += Math.min(dt, 0.1); while (left >= 1 / 120) { step(1 / 120); left -= 1 / 120; } return events.splice(0); }
  step(0);
  return Object.assign(state, { hop, update });
}
export type Game = ReturnType<typeof createGame>;
