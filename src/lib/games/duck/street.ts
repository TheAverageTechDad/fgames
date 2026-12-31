// The endless city, one row at a time, from a seed. Every seed is a different city, and every row can be crossed:
// `reach` follows which columns a duck could be standing on, and no row of obstacles may cut them all off.
export const HALF = 6;           // columns run -6 … 6
export const LOOP = 36;          // a lane's traffic wraps round this length, out of sight at both ends
export const TRAIN = 30;         // a train's length: five cars
export const TRAIN_SPEED = 44;   // tiles a second: gone in under two

export type Ground = 'walk' | 'road' | 'rail' | 'river' | 'pads' | 'grass' | 'bike' | 'market' | 'works';
export type Place = 'Downtown' | 'Roadworks' | 'Night Market' | 'Canal Street' | 'Rush Hour';
export type Power = 'umbrella' | 'whistle' | 'bread' | 'boots';
export type ItemKind = 'duckling' | 'gold' | Power;
export type Mover = { kind: string; at: number; length: number; tint: number };
export type Prop = { kind: string; col: number; turn: number };
export type Row = {
  index: number; ground: Ground; place: Place; banner?: string; dark: boolean;
  props: Prop[]; blocked: Set<number>; items: { kind: ItemKind; col: number }[];
  lane?: { dir: 1 | -1; speed: number; phase: number; movers: Mover[] };
  rail?: { dir: 1 | -1; period: number; clock: number; ding?: number; horn?: boolean; passed?: boolean };
  pads?: Set<number>; sunk?: Map<number, number>;     // how far under each lily pad is, 0 … 1
  nest?: number; first?: boolean; last?: boolean;
};

export function createRandom(seed: number) {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1));
  const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)];
  return { next, int, pick, range: (lo: number, hi: number) => lo + next() * (hi - lo), chance: (p: number) => next() < p };
}
export type Random = ReturnType<typeof createRandom>;

const wrap = (x: number) => ((x + LOOP / 2) % LOOP + LOOP) % LOOP - LOOP / 2;
export const moverX = (row: Row, mover: Mover) => wrap(mover.at + row.lane!.phase);
export const railX = (rail: NonNullable<Row['rail']>) => { const t = rail.clock - rail.period; return t < 0 ? null : rail.dir * (t * TRAIN_SPEED - 20 - TRAIN / 2); };
export const RAIL_WARNING = 2.4;     // seconds of lights and bell before the train is even in sight
export const isWater = (row: Row) => row.ground === 'river' || row.ground === 'pads';
export const isSafe = (g: Ground) => g === 'walk' || g === 'grass' || g === 'market' || g === 'works';

/** Columns a duck can get to in a row it enters from `reach`, sidestepping what's blocked. */
export function spread(reach: Set<number>, open: (col: number) => boolean) {
  const out = new Set([...reach].filter(open)), queue = [...out];
  while (queue.length) { const c = queue.pop()!; for (const n of [c - 1, c + 1]) if (Math.abs(n) <= HALF && open(n) && !out.has(n)) { out.add(n); queue.push(n); } }
  return out;
}
const everywhere = () => new Set(Array.from({ length: HALF * 2 + 1 }, (_, i) => i - HALF));

type Hazard = 'road' | 'rail' | 'river' | 'bike' | 'burst';
const PLACES: Record<Place, { hazards: Hazard[]; safe: Ground[]; lanes: [number, number]; cars: string[] }> = {
  Downtown: { hazards: ['road', 'road', 'road', 'rail', 'burst', 'bike'], safe: ['walk'], lanes: [1, 3], cars: ['taxi', 'taxi', 'sedan', 'sedan', 'suv', 'truck_fish'] },
  Roadworks: { hazards: ['road', 'road', 'rail'], safe: ['works', 'works', 'walk'], lanes: [1, 2], cars: ['truck_move', 'truck_fish', 'taxi', 'suv', 'sedan'] },
  'Night Market': { hazards: ['bike', 'bike', 'road', 'rail'], safe: ['market', 'market', 'walk'], lanes: [1, 2], cars: ['taxi', 'sedan', 'truck_fish'] },
  'Canal Street': { hazards: ['river', 'river', 'road', 'bike'], safe: ['walk', 'grass'], lanes: [1, 2], cars: ['taxi', 'sedan', 'suv'] },
  'Rush Hour': { hazards: ['road', 'road', 'road', 'rail'], safe: ['walk'], lanes: [2, 4], cars: ['bus', 'taxi', 'taxi', 'police', 'truck_fish', 'sedan', 'suv', 'truck_move'] }
};
const LENGTHS: Record<string, number> = { taxi: 2.3, sedan: 2.35, police: 2.35, suv: 2.45, truck_fish: 3.1, truck_move: 3.1, bus: 4.85, scooter: 0.95, log_long: 3.7, log_short: 2.7, turtle: 1 };
const CLUTTER: Partial<Record<Ground, string[]>> = {
  walk: ['hydrant', 'mailbox', 'bags', 'planter', 'planter', 'bench', 'cone'], works: ['barricade', 'barricade', 'pipes', 'cone', 'barricade'],
  market: ['stall', 'crate', 'crate', 'bags'], grass: ['tree', 'planter_green', 'bench']
};

/** `pace` 1 is the real city; the gentle one is slower with wider gaps. */
export function createStreet(seed: number, pace = 1) {
  const random = createRandom(seed), rows = new Map<number, Row>(), queue: Partial<Row>[] = [];
  let next = -20, reach = everywhere(), place: Place = 'Downtown', nestAt = random.int(22, 27), wasSafe = true, sincePower = 0, sinceDuckling = 0, firstBanner = false, darkFor = 0;

  const hard = (i: number) => Math.min(1, Math.max(0, i) / 220);
  function lane(i: number, ground: 'road' | 'bike' | 'river', dir: 1 | -1, speedLike?: number): Row['lane'] {
    const movers: Mover[] = [], kinds = ground === 'road' ? PLACES[place].cars : ground === 'bike' ? ['scooter'] : random.chance(0.3) ? ['turtle'] : ['log_long', 'log_short'];
    const speed = (speedLike ?? (ground === 'road' ? random.range(1.9, 3.3) : ground === 'bike' ? random.range(2.2, 3.4) : random.range(0.8, 1.5))) * (ground === 'river' ? 1 : 1 + 0.6 * hard(i)) * (0.55 + 0.45 * pace);
    let at = 0; const end = LOOP;
    for (;;) {
      const kind = random.pick(kinds), n = kind === 'turtle' ? random.int(2, 3) : 1, length = LENGTHS[kind];
      const gap = ground === 'river' ? random.range(1.2, 2.4) : ground === 'bike' ? random.range(3, 6.5) : random.range(2.6 + speed * 0.35, 7.5 - 2.4 * hard(i)) + (1 - pace) * 3;
      if (at + length * n + gap > end) break;
      for (let k = 0; k < n; k++) movers.push({ kind, at: at + length * (k + 0.5), length, tint: random.int(0, 5) });
      at += length * n + gap;
    }
    // what's left over is shared between the gaps, so the lane's loop has no hole in it
    const slack = (end - at) / Math.max(1, movers.length); movers.forEach((m, k) => { if (m.kind !== 'turtle') m.at += slack * k; });
    return { dir, speed, phase: random.range(0, LOOP), movers };
  }

  function plan(i: number) {
    if (i >= nestAt) {
      const nest = random.int(-2, 2), before = place;
      queue.push({ ground: 'grass' }, { ground: 'grass', nest }, { ground: 'grass' });
      nestAt = i + random.int(25, 34); wasSafe = true;
      place = random.pick((Object.keys(PLACES) as Place[]).filter(p => p !== before)); firstBanner = true;
      return;
    }
    const here = PLACES[place];
    if (wasSafe) {
      let kind = i < 6 ? 'road' : random.pick(here.hazards); wasSafe = false;
      if (kind === 'burst' && i < 12) kind = 'road';
      let dir: 1 | -1 = random.chance(0.5) ? 1 : -1;
      if (kind === 'road') {
        const lanes = i < 6 ? 1 : random.int(here.lanes[0], Math.min(here.lanes[1], 2 + Math.floor(i / 25)));
        for (let k = 0; k < lanes; k++) { queue.push({ ground: 'road', lane: lane(i, 'road', dir), first: k === 0, last: k === lanes - 1 }); if (random.chance(0.7)) dir = -dir as 1 | -1; }
      } else if (kind === 'bike') queue.push({ ground: 'bike', lane: lane(i, 'bike', dir) });
      else if (kind === 'rail') for (let k = 0; k < (i > 60 && random.chance(0.4) ? 2 : 1); k++) queue.push({ ground: 'rail', rail: { dir: k ? -dir as 1 | -1 : dir, period: random.range(6, 10) / (0.6 + 0.4 * pace), clock: random.range(0, 6) } });
      else {
        const n = kind === 'burst' ? 2 : random.int(2, 4);
        for (let k = 0; k < n; k++) {
          const first = k === 0, last = k === n - 1, banner = first && kind === 'burst' ? 'Burst hydrant!' : undefined;
          // pads never follow pads: two sparse rows in a row could leave no way across
          if (!queue.some(r => r.ground === 'pads' && r === queue.at(-1)) && random.chance(0.35)) queue.push({ ground: 'pads', first, last, banner });
          else { queue.push({ ground: 'river', lane: lane(i, 'river', dir), first, last, banner }); dir = -dir as 1 | -1; }
        }
      }
    } else {
      wasSafe = true;
      const ground = random.pick(here.safe), n = ground === 'works' || ground === 'market' ? random.int(2, 3) : random.int(1, 2);
      for (let k = 0; k < n; k++) queue.push({ ground });
      if (!darkFor && i > 14 && random.chance(0.07)) { darkFor = 9; queue[0].banner = 'Blackout!'; }
    }
  }

  function add() {
    const i = next++;
    if (i < 3) queue.length = 0;
    else if (!queue.length) plan(i);
    const row: Row = { index: i, place, dark: false, props: [], blocked: new Set(), items: [], ground: 'walk', ...queue.shift() };
    if (row.banner === 'Blackout!') darkFor = 9;
    if (darkFor && row.ground !== 'grass') { row.dark = true; darkFor--; }
    if (firstBanner && row.ground !== 'grass') { row.banner ??= row.place; firstBanner = false; }

    if (row.ground === 'pads') {
      const entry = random.pick([...reach]); row.pads = new Set([entry]);
      for (const c of [entry - 1, entry + 1]) if (Math.abs(c) <= HALF && random.chance(0.6)) row.pads.add(c);
      for (let k = 0; k < 4; k++) row.pads.add(random.int(-HALF, HALF));
      reach = spread(reach, c => row.pads!.has(c));
    } else if (isSafe(row.ground)) {
      const kinds = CLUTTER[row.ground]!, near = i > 2 || i < -1;
      const count = !near ? 0 : row.nest !== undefined ? 1 : row.ground === 'works' ? random.int(3, 5) : row.ground === 'grass' ? random.int(1, 2) : random.int(2, 4);
      for (let k = 0; k < count; k++) {
        const col = random.int(-HALF, HALF);
        if (row.blocked.has(col) || (row.nest !== undefined && Math.abs(col - row.nest) < 2) || (i < 3 && Math.abs(col) < 2)) continue;
        row.blocked.add(col);
        const left = spread(reach, c => !row.blocked.has(c));
        if (left.size < 3) { row.blocked.delete(col); continue; }
        row.props.push({ kind: random.pick(kinds), col, turn: random.range(-0.35, 0.35) });
      }
      if (row.nest !== undefined) row.blocked.add(row.nest);
      reach = spread(reach, c => !row.blocked.has(c));
      if (!reach.size) { row.blocked.clear(); row.props = []; if (row.nest !== undefined) row.blocked.add(row.nest = row.nest > 0 ? -HALF : HALF); reach = everywhere(); reach.delete(row.nest ?? 99); }
    } else reach = everywhere();

    // things to find, always somewhere a duck can get to
    sincePower++; sinceDuckling++;
    if (i > 3 && row.nest === undefined && (isSafe(row.ground) || row.ground === 'pads')) {
      const spots = [...reach].filter(c => Math.abs(c) < HALF), take = () => spots.splice(Math.floor(random.next() * spots.length), 1)[0];
      if (spots.length && (sinceDuckling > 4 || random.chance(0.45))) { row.items.push({ kind: random.chance(0.05) && i > 20 ? 'gold' : 'duckling', col: take() }); sinceDuckling = 0; }
      if (spots.length && sincePower > 8 && random.chance(0.35)) { row.items.push({ kind: random.pick(['umbrella', 'umbrella', 'whistle', 'bread', 'boots'] as const), col: take() }); sincePower = 0; }
    }
    rows.set(i, row);
  }

  return {
    rows, place: () => place,
    row(i: number) { while (next <= i) add(); return rows.get(i); },
    forget(before: number) { for (const i of rows.keys()) if (i < before) rows.delete(i); }
  };
}
