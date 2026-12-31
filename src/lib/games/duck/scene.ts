import * as THREE from 'three';
import { createGame, BEHIND, WHISTLE, type Dir, type DuckEvent, type Game, type Mode } from './game';
import { HALF, LOOP, RAIL_WARNING, TRAIN, createRandom, isWater, moverX, railX, type Ground, type Row } from './street';
import { createGlows, createLights, createMirror, createWeather, groundMaterial, groundPictures, loadModels, nightSky, noiseTexture, shared } from './render';

const MODELS = '/duck/models-v2.bin';
const LEVEL: Record<Ground, number> = { walk: 0, market: 0, works: -0.02, grass: 0.03, bike: -0.04, road: -0.09, rail: -0.07, river: -0.27, pads: -0.27 };
const C = (hex: string) => new THREE.Color(hex);
const WARM = C('#ffb765'), COOL = C('#cfe2ff'), HEAD = C('#ffe9bd'), RED = C('#ff2413'), AMBER = C('#ffa21c'), GOLD = C('#ffcf3a'), BLUE = C('#3a6cff'), GREEN = C('#7dffb0'), PINK = C('#ff5a4a'), PALE = C('#bfe6ff'), STEAM = C('#8fa3b0'), MURK = C('#17504a'), FOAM = C('#8fc4c8'), WINDOW = C('#ffd58a');
const PAINTS = ['#5b0f16', '#16191d', '#c9ced2', '#10243f', '#3a4147', '#0f3a33'].map(C), AWNINGS = ['#1f5c46', '#9c2a22', '#23427a', '#b0741c'].map(C), FEATHERS = ['#ffd23a', '#ffe58a', '#f7b81a'].map(C);
const WHITE = C('#ffffff');
const ITEM: Record<string, THREE.Color> = { umbrella: PINK, whistle: GOLD, bread: WARM, boots: PALE };

/** Each run is lit by one of these, picked from its seed. */
export const MOODS = {
  rain: { name: 'Rainy night', sky: '#86a5bb', earth: '#222d32', hemi: 1.35, sun: '#a9c8e6', power: 1.25, fog: '#0b1216', wet: 1, snow: 0, rain: 1, flake: 0, env: 0.75, lamp: 1, at: [-6, 13, 5] },
  snow: { name: 'Snowy night', sky: '#93aed0', earth: '#2b3440', hemi: 1.1, sun: '#b9d2f5', power: 1.15, fog: '#141d2b', wet: 0.45, snow: 1, rain: 0, flake: 1, env: 0.7, lamp: 1, at: [6, 13, 4] },
  mist: { name: 'Misty dawn', sky: '#a9bcc4', earth: '#39433f', hemi: 1.5, sun: '#ffe3c4', power: 1.1, fog: '#56656b', wet: 0.8, snow: 0, rain: 0.25, flake: 0, env: 1.1, lamp: 0.7, at: [-9, 9, 3] },
  dusk: { name: 'After the rain', sky: '#b98f9a', earth: '#3a2a2a', hemi: 1.4, sun: '#ff9a55', power: 4, fog: '#3a2630', wet: 1, snow: 0, rain: 0, flake: 0, env: 1.1, lamp: 0.85, at: [-11, 6.5, 2] }
} as const;
export type Mood = keyof typeof MOODS;

type Bit = { kind: 'feather' | 'drop' | 'spark' | 'steam' | 'ring'; x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; spin: number; color: THREE.Color };
type Chick = { x: number; y: number; z: number; turn: number; step: number; gold: boolean; delay: number; joy: number; run: number; settled?: boolean; home?: { x: number; y: number; z: number; nest: number }; lost?: { vx: number; vz: number } };
const newChick = (x: number, z: number, turn: number, gold: boolean, delay: number): Chick => ({ x, y: 0, z, turn, step: 0, gold, delay, joy: 1, run: 0 });
const hash = (a: number, b = 0) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const angle = (from: number, to: number, k: number) => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * Math.min(1, k);
const TURN: Record<Dir, number> = { up: Math.PI / 2, down: -Math.PI / 2, left: Math.PI, right: 0 };

export function createDuckScene(host: HTMLElement, callbacks: { event(e: DuckEvent, game: Game): void; frame(game: Game): void }) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.25;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false; renderer.info.autoReset = false;
  const canvas = renderer.domElement; canvas.tabIndex = 0; canvas.setAttribute('aria-label', 'A duck at the kerb of a busy city street. Tap or press up to hop forward; swipe or use the arrow keys to turn.'); host.append(canvas);

  const scene = new THREE.Scene(), fog = new THREE.Fog('#000', 20, 50); scene.background = new THREE.Color(); scene.fog = fog;
  const hemi = new THREE.HemisphereLight(), sun = new THREE.DirectionalLight(); sun.castShadow = true; sun.shadow.mapSize.set(1536, 2048);
  Object.assign(sun.shadow.camera, { left: -13, right: 13, top: 17, bottom: -17, near: 1, far: 50 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.025; sun.shadow.radius = 3; scene.add(hemi, sun, sun.target);
  const sky = nightSky(renderer); scene.environment = sky.texture;
  const camera = new THREE.PerspectiveCamera(30, 1, 1, 90), look = new THREE.Vector3(), aim = new THREE.Vector3();

  // ground: one instanced slab per surface
  const pictures = groundPictures(); shared.uNoise.value = noiseTexture();
  const slab = new THREE.BoxGeometry(64, 0.5, 1).translate(0, -0.25, 0), ground = new THREE.Group(); scene.add(ground);
  const looks: Record<Exclude<Ground, 'pads'>, Parameters<typeof groundMaterial>[1]> = {
    walk: { wet: 0.9, rough: 0.72, snow: 0.8, curb: '#83888b' }, road: { wet: 1, rough: 0.7, snow: 0.22 }, works: { wet: 0.75, rough: 0.9, snow: 0.7 }, rail: { wet: 0.12, rough: 0.9, snow: 0.55 }, grass: { wet: 0.06, rough: 0.95, snow: 0.9, curb: '#6d6a5c' }, bike: { wet: 0.8, rough: 0.7, snow: 0.35, curb: '#7a7060' }, market: { wet: 0.85, rough: 0.7, snow: 0.6, curb: '#7a7060' }, river: { wet: 1, rough: 0.1, water: true }
  };
  const slabs = Object.fromEntries(Object.entries(looks).map(([name, l]) => { const mesh = new THREE.InstancedMesh(slab, groundMaterial(pictures[name as keyof typeof pictures], l), 48); mesh.frustumCulled = false; mesh.receiveShadow = true; ground.add(mesh); return [name, mesh]; })) as unknown as Record<string, THREE.InstancedMesh>;
  const lights = createLights(renderer), glows = createGlows(scene), weather = createWeather(scene), mirror = createMirror(renderer), pin = new THREE.Matrix4();

  let models: Awaited<ReturnType<typeof loadModels>>, game: Game, mood: (typeof MOODS)[Mood] = MOODS.rain, moodName: Mood = 'rain';
  let clock = 0, paused = false, dead = 0, dark = 0, shake = 0, playing = false, destroyed = false;
  const duck = { turn: Math.PI / 2, y: 0, squash: 0, idle: 0, flap: 0, x: 0, z: 0, gone: false, look: 0, nod: 0, happy: 0 }, hawk = { on: false, t: 0, x: 0, z: 0, turn: 0 };
  let chicks: Chick[] = [], homers: Chick[] = [], trail: { x: number; z: number }[] = [], bits: Bit[] = [];
  const hens = new Map<number, { turn: number; up: number; look: number; nod: number }>(), tint = new THREE.Color(); let beat = 0;     // beat: this frame's length
  const ring = (x: number, y: number, z: number, size: number, life = 0.8, color = FOAM) => bits.push({ kind: 'ring', x, y, z, vx: 0, vy: 0, vz: 0, age: 0, life, size, spin: 0, color });
  const settings = { quality: 2 };     // 2 everything, 1 fewer pixels, 0 no reflections either

  const levelAt = (row: Row) => LEVEL[row.ground];
  const levelZ = (z: number) => { const row = game.street.rows.get(Math.round(-z)); return row ? levelAt(row) : 0; };
  function burst(kind: Bit['kind'], n: number, x: number, y: number, z: number, speed: number, up: number, life: number, size: number, colors: THREE.Color[]) {
    for (let i = 0; i < n; i++) { const a = Math.random() * 7, s = speed * (0.3 + Math.random()); bits.push({ kind, x, y, z, vx: Math.cos(a) * s, vz: Math.sin(a) * s, vy: up * (0.4 + Math.random() * 0.8), age: 0, life: life * (0.6 + Math.random() * 0.7), size: size * (0.6 + Math.random() * 0.8), spin: Math.random() * 9, color: colors[i % colors.length] }); }
  }

  // ---------------------------------------------------------------- the street
  function vehicle(kind: string, x: number, y: number, z: number, dir: 1 | -1, length: number, tint: number, near: number) {
    const bike = kind === 'scooter', half = length / 2, wobble = Math.sin(clock * 21 + x) * 0.0035, stop = 1 - game.traffic;
    models.put(kind, x, y + wobble, z, dir < 0 ? Math.PI : 0, 1, bike ? AWNINGS[tint % 4] : PAINTS[tint], stop > 0.1 && stop < 0.9 ? -0.02 : 0);
    if (near > 12) return;
    lights.shade(x, z, half * 1.06, bike ? 0.16 : 0.5, bike ? 0.5 : 1);
    const headY = y + (kind === 'bus' ? 0.4 : kind.startsWith('truck') ? 0.44 : bike ? 0.5 : kind === 'suv' ? 0.4 : 0.32), power = 1 - stop * 0.35;
    for (const s of bike ? [0] : [-1, 1]) {
      const side = z + s * (bike ? 0 : 0.29);
      glows.add(x + dir * half, headY, side, bike ? 0.2 : 0.27, HEAD, power); glows.add(x - dir * half, headY + 0.04, side, (bike ? 0.13 : 0.2) + stop * 0.2, RED, 0.55 + stop * 0.9);
    }
    lights.beam(x + dir * (half - 0.05), z, dir, bike ? 2.2 : 4, bike ? 0.6 : 1.05, HEAD, (bike ? 0.9 : 2.1) * power); lights.pool(x - dir * (half + 0.25), z, 0.9 + stop * 0.5, RED, 0.35 + stop * 0.9);
    if (kind === 'police') { const f = Math.floor(clock * 7) % 2; glows.add(x - dir * 0.1, y + 0.85, z + (f ? 0.15 : -0.15), 0.75, f ? RED : BLUE, 1.2); lights.pool(x, z, 3, f ? RED : BLUE, 1.1); }
    if (kind === 'taxi') glows.add(x - dir * 0.12, y + 0.82, z, 0.3, GOLD, 0.35);
    if (!paused && Math.random() < 0.012 && !bike) bits.push({ kind: 'steam', x: x - dir * half, y: y + 0.18, z: z + 0.25, vx: -dir * 0.3, vy: 0.35, vz: 0, age: 0, life: 1.2, size: 0.3, spin: 0, color: STEAM });
  }

  function lamp(x: number, z: number, y: number, on: number, cool: boolean, flip: boolean) {
    const s = flip ? -1 : 1, color = cool ? COOL : WARM; models.put('lamp', x, y, z, flip ? Math.PI : 0);
    if (on < 0.02) return;
    glows.add(x + s * 0.85, y + 2.66, z, 0.75, color, 1.15 * on); lights.pool(x + s * 0.95, z + 0.1, 3.6, color, 1.75 * on);
  }

  function drawRow(row: Row, center: number) {
    const i = row.index, z = -i, y = levelAt(row), near = Math.abs(i - center), key = row.ground === 'pads' ? 'river' : row.ground, h = (n: number) => hash(i + game.seed % 997, n);
    const mesh = slabs[key]; if (mesh.count < 48) mesh.setMatrixAt(mesh.count++, pin.makeTranslation(0, y, z));
    const power = (row.dark ? 1 - dark : 1) * mood.lamp;
    if (row.lane) for (const m of row.lane.movers) {
      const x = moverX(row, m), out = Math.min(1, (LOOP / 2 - Math.abs(x)) * 2);
      if (Math.abs(x) > 15) continue;
      if (row.ground !== 'river') { vehicle(m.kind, x, y, z, row.lane.dir, m.length, m.tint, near); continue; }
      const mine = game.duck.ride?.mover === m && game.duck.hop > 0.8, bob = Math.sin(clock * 1.7 + m.at) * 0.018 - (mine ? 0.035 : 0);
      models.put(m.kind, x, y + (m.kind === 'turtle' ? 0.02 : 0.03) + bob, z, m.kind === 'turtle' && row.lane.dir < 0 ? Math.PI : 0, out, undefined, 0, Math.sin(clock + m.at) * 0.03);
    }
    if (row.ground === 'road') {
      if (!row.last) for (let x = -14; x < 15; x += 2.2) models.put('dash', x + (i % 2) * 0.6, y + 0.004, z - 0.5);
      if (h(1) < 0.4) { const x = Math.round((h(2) - 0.5) * 11); models.put('manhole', x, y, z); if (h(3) < 0.6 && near < 10 && !paused && Math.random() < 0.09) bits.push({ kind: 'steam', x, y: y + 0.05, z, vx: 0.12, vy: 0.55, vz: 0, age: 0, life: 2.4, size: 0.5, spin: 0, color: STEAM }); }
    }
    if (row.ground === 'bike') { for (const e of [-0.44, 0.44]) for (let x = -14; x < 15; x += 1) models.put('dash', x, y + 0.004, z + e, 0, 1, GOLD); }
    if (row.pads) for (const c of row.pads) { const a = hash(i, c), v = row.sunk?.get(c) ?? 0, b = Math.sin(clock * 1.3 + c) * 0.012 - v * 0.012 - v ** 4 * 0.1, rock = Math.sin(clock * 11 + c) * 0.07 * v * (1 - v * 0.6);
      // it rocks, darkens and slips under
      models.put('lily', c, y + 0.015 + b, z, a * 6.3, 1 - v * v * 0.1, tint.copy(WHITE).lerp(MURK, Math.min(1, v * 1.05) ** 1.6), rock, rock * 0.8); if (a > 0.72) models.put('lotus', c + 0.24, y + 0.05 + b * 1.6, z - 0.22);
      if (v > 0.12) { const k = (clock * (0.9 + v)) % 1; glows.ripple(c, y + 0.012, z, 0.5 + k * 0.3, FOAM, (1 - k) * 0.38 * v); }
    }
    if (isWater(row)) for (const s of [-1, 1]) if (h(s) < 0.7) models.put('reeds', s * (HALF + 1.6 + h(s + 5)), y, z + 0.25, h(s) * 6);
    if (row.rail) {
      for (let x = -14; x <= 14; x += 4) models.put('rails', x, y, z);
      const r = row.rail, t = railX(r), rows = game.street.rows, warns = (o?: Row) => !!o?.rail && o.rail.clock > o.rail.period - RAIL_WARNING;
      // a sign each side, so one is always in view; a pair of tracks shares them, and they flash for either train
      if (!rows.get(i - 1)?.rail) for (const sx of [-2.5 - Math.floor(h(4) * 2), 1.5 + Math.floor(h(5) * 2)]) {
        const sz = z + 0.58; models.put('crossing', sx, 0, sz);
        if (warns(row) || warns(rows.get(i + 1))) { const f = Math.floor(clock * 3.4) % 2 ? 0.17 : -0.17; glows.add(sx + f, 0.86, sz + 0.1, 0.8, RED, 2.6); glows.add(sx + f, 0.86, sz + 0.1, 0.3, PINK, 2); lights.pool(sx + f * 2, sz + 0.5, 2.7, RED, 2.3); }
      }
      // its headlight reaches down the track before it does
      const due = r.clock - r.period; if (due > -1.1 && due < 0.1) { const k = Math.min(1, (due + 1.1) / 1.1); lights.beam(-r.dir * 15, z, r.dir, 10 + 14 * k, 1.1, HEAD, 3.4 * k * k); }
      if (t !== null && Math.abs(t) < TRAIN / 2 + 16) {
        for (let k = -2; k <= 2; k++) { models.put(k === 2 ? 'train_front' : 'train_car', t + r.dir * k * 6, y + 0.1, z, r.dir < 0 ? Math.PI : 0); lights.shade(t + r.dir * k * 6, z, 3.1, 0.55, 1); for (const s of [-1, 1]) lights.beam(t + r.dir * k * 6 - 3, z + s * 0.75, 1, 6, 0.8, WINDOW, 1.1); }
        const nose = t + r.dir * (TRAIN / 2); for (const s of [-0.26, 0.26]) glows.add(nose, y + 0.6, z + s, 0.55, HEAD, 1.8); lights.beam(nose, z, r.dir, 9, 1.3, HEAD, 3);
        if (!paused && near < 8) for (let k = 0; k < 3; k++) bits.push({ kind: 'spark', x: t + (Math.random() - 0.5) * TRAIN, y: y + 0.14, z: z + 0.3, vx: r.dir * 6, vy: 1.4, vz: Math.random(), age: 0, life: 0.3, size: 0.07, spin: 0, color: WARM });
      }
    }
    for (const p of row.props) {
      models.put(p.kind, p.col, y, z, p.kind === 'stall' || p.kind === 'bench' ? 0 : p.kind === 'barricade' ? p.turn * 0.4 : p.kind === 'mailbox' ? -Math.PI / 2 + p.turn : p.kind === 'pipes' ? p.turn * 0.3 : p.turn * 9);
      lights.shade(p.col, z, 0.42, 0.38, 0.55);
      if (p.kind === 'barricade' && near < 13) { const on = (clock * 1.2 + hash(i, p.col)) % 1 < 0.55 ? 1 : 0.1; glows.add(p.col + 0.36, y + 0.58, z, 0.36, AMBER, 1.3 * on); lights.pool(p.col + 0.3, z + 0.2, 1.3, AMBER, 0.8 * on); }
      if (p.kind === 'stall') { lights.pool(p.col, z + 0.5, 1.9, WARM, 1.5 * power); for (let k = 0; k < 4; k++) glows.add(p.col - 0.36 + k * 0.24, y + 1, z + 0.45, 0.12, WARM, 0.8 * power); if (!paused && near < 10 && Math.random() < 0.04) bits.push({ kind: 'steam', x: p.col, y: 1.2, z, vx: 0.1, vy: 0.5, vz: 0, age: 0, life: 2, size: 0.45, spin: 0, color: STEAM }); }
    }
    if (row.nest !== undefined) {
      models.put('nest', row.nest, y, z, 0, 1.35); drawHen(row, y, z); lamp(row.nest - 1.45, z - 0.35, y, mood.lamp, false, false);
      lights.pool(row.nest, z, 2.4, GOLD, 0.35 + 0.12 * Math.sin(clock * 3)); if (!homers.some(c => c.home!.nest === i)) glows.add(row.nest, y + 1.45 + Math.sin(clock * 2.5) * 0.06, z, 0.24, GOLD, 0.9);
    }
    // street furniture the duck can't bump into: lamps between the columns, shops and clutter past the edge
    if (row.ground === 'walk' || row.ground === 'works' || row.ground === 'market') {
      const below = game.street.rows.get(i - 1);
      if (i % 3 === 0 || h(7) < 0.25) { const s = h(8) < 0.5 ? -1 : 1; lamp(s * (2.5 + Math.floor(h(9) * 3)), z - 0.44, y, (row.dark ? 1 - dark : 1) * mood.lamp, h(10) < 0.35, s > 0); }
      const roomy = below && (below.ground === 'walk' || below.ground === 'market' || below.ground === 'works');
      for (const s of [-1, 1]) {
        if (roomy && h(20 + s) < 0.75) { const x = s * (9.1 + h(s) * 0.5); models.put('shop', x, y, z + 0.42, 0, 0.94, AWNINGS[Math.floor(h(30 + s) * 4)]); lights.pool(x - s * 0.2, z + 1, 2.8, WARM, 1.7 * power); }
        else { const x = s * (HALF + 1.3 + h(s + 3) * 1.4), kind = ['bags', 'planter', 'mailbox', 'barricade', 'hydrant'][Math.floor(h(40 + s) * 5)]; models.put(kind, x, y, z, kind === 'barricade' ? 0.2 : kind === 'mailbox' ? -Math.PI / 2 : h(s) * 6); if (kind === 'barricade') glows.add(x + 0.36, y + 0.58, z, 0.34, AMBER, (clock + h(1)) % 1 < 0.5 ? 1.2 : 0.1); }
      }
    }
    if (row.ground === 'grass') for (const s of [-1, 1]) models.put('tree', s * (HALF + 1.4 + h(s + 3)), y, z, h(s) * 6, 0.9 + h(s + 1) * 0.35);
    if (row.ground === 'market' && i % 2 === 0) for (let k = -9; k <= 9; k++) {
      const x = k * 1.25, drop = 0.16 * (Math.abs(k * 3 % 5) / 5), ly = 2.05 - drop + Math.sin(clock * 1.4 + k) * 0.015;
      models.put('rope', x, 2.24, z - 0.45, 0, 1.25); models.put('lantern', x, ly, z - 0.45, k); glows.add(x, ly, z - 0.45, 0.42, RED, 0.6 * power); if (k % 2 === 0) lights.pool(x, z - 0.2, 2.1, PINK, 0.8 * power);
    }
    if (row.banner === 'Burst hydrant!' && !paused && near < 10) for (let k = 0; k < 2; k++) bits.push({ kind: 'drop', x: -HALF - 1, y: 0.4, z: z + 0.3, vx: 1 + Math.random() * 2, vy: 4 + Math.random() * 2, vz: (Math.random() - 0.5) * 1.5, age: 0, life: 1, size: 0.09, spin: 0, color: PALE });
    for (const item of row.items) {
      const base = (row.pads ? LEVEL.pads + 0.07 : y), bounce = Math.abs(Math.sin(clock * 3.2 + i)), gold = item.kind === 'gold';
      if (gold || item.kind === 'duckling') {
        // it sits and looks about, then jumps and flaps when its mother comes near
        const dx = duck.x - item.col, dz = duck.z - z, close = Math.hypot(dx, dz) < 3.4 && !game.over ? 1 : 0, leap = Math.abs(Math.sin(clock * 7.5 + i));
        drawChick(gold, item.col, base + bounce * 0.03 + close * leap * 0.14, z, close ? Math.atan2(-dz, dx) : -Math.PI / 2 + Math.sin(clock * 1.1 + i) * 0.9, close * leap, 0, close ? 0 : Math.sin(clock * 3.2 + i) * 0.05); glows.add(item.col, base + 0.62 + bounce * 0.07, z, gold ? 0.34 : 0.2, GOLD, gold ? 1.6 : 1.1); lights.pool(item.col, z, gold ? 1.7 : 1.1, GOLD, gold ? 1.5 : 0.85); }
      else { const color = ITEM[item.kind]; models.put(item.kind, item.col, base + 0.1 + bounce * 0.07, z, clock * 1.3, item.kind === 'umbrella' ? 0.72 : 1.25, undefined, item.kind === 'whistle' ? 0.2 : 0); glows.add(item.col, base + 0.3, z, 0.7, color, 0.32); lights.pool(item.col, z, 1.7, color, 1.35); }
    }
  }

  // ---------------------------------------------------------------- the family
  const bodyM = new THREE.Matrix4(), partM = new THREE.Matrix4(), quat = new THREE.Quaternion(), euler = new THREE.Euler(0, 0, 0, 'YXZ'), pos = new THREE.Vector3(), size = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  /** A part on its own pivot (a head, a wing) of the bird bodyM was last set for. */
  function part(name: string, x: number, y: number, z: number, roll: number, turn: number, tilt: number) { models.putMatrix(name, partM.compose(pos.set(x, y, z), quat.setFromEuler(euler.set(roll, turn, tilt)), size.setScalar(1)).premultiply(bodyM)); }
  function drawChick(gold: boolean, x: number, y: number, z: number, turn: number, flap = 0, tilt = 0, roll = 0) {
    if (Math.abs(x - models.view.x) > models.view.reach) return;
    bodyM.compose(pos.set(x, y, z), quat.setFromEuler(euler.set(roll, turn, tilt)), size.setScalar(1.06)); models.putMatrix(gold ? 'duckling_gold' : 'duckling', bodyM);
    for (const s of [-1, 1]) part('chick_wing', 0.012, 0.13, -s * 0.092, s * (0.12 + flap * 1.5), -s * flap * 0.35, flap * 0.25);
  }
  /** The mother on her nest. She watches the street, and gets up with her wings open when her ducklings come running. */
  function drawHen(row: Row, y: number, z: number) {
    const x = row.nest!, i = row.index, hen = hens.get(i) ?? { turn: -0.75, up: 0, look: 0, nod: 0 }; hens.set(i, hen);
    const mine = homers.filter(c => c.home!.nest === i), coming = mine.filter(c => !c.settled), first = coming[0] ?? (Math.hypot(duck.x - x, duck.z - z) < 6 && !duck.gone ? duck : null);
    const to = first ? Math.atan2(-(first.z - z), first.x - x) : -0.75, soft = Math.min(1, beat * 5);
    hen.up += ((coming.length ? 1 : 0) - hen.up) * soft; if (coming.length) hen.turn = angle(hen.turn, to, beat * 4); else hen.turn = angle(hen.turn, -0.75, beat * 1.2);
    const want = Math.atan2(Math.sin(to - hen.turn), Math.cos(to - hen.turn)); hen.look += (THREE.MathUtils.clamp(first ? want : Math.sin(clock * 0.6 + i) * 0.7, -1.2, 1.2) - hen.look) * soft;
    hen.nod += ((coming.length ? -0.35 + Math.sin(clock * 11) * 0.22 : mine.length ? -0.3 + Math.sin(clock * 1.7) * 0.12 : Math.sin(clock * 1.1 + i) * 0.06) - hen.nod) * soft;
    const flap = hen.up * (0.75 + 0.35 * Math.sin(clock * 15)) + (mine.length && !coming.length ? 0.22 : 0), breath = Math.sin(clock * 2) * 0.008;
    bodyM.compose(pos.set(x, y - 0.09 + hen.up * 0.13 + breath, z), quat.setFromEuler(euler.set(Math.sin(clock * 9) * 0.05 * hen.up, hen.turn, hen.up * 0.1)), size.set(1.35, 1.35 * (1 + breath * 2), 1.35)); models.putMatrix('hen', bodyM);
    part('hen_head', 0.22, 0.42, 0, 0, hen.look, hen.nod); for (const s of [-1, 1]) part(s > 0 ? 'hen_wing_l' : 'hen_wing_r', 0.12, 0.33, -s * 0.185, s * flap, -s * flap * 0.3, flap * 0.15);
    lights.shade(x, z, 0.62, 0.5, 0.55);
  }
  function drawDuck(x: number, y: number, z: number, turn: number, squash: number, flap: number, tilt = 0, look = 0, nod = 0, roll = 0) {
    bodyM.compose(pos.set(x, y, z), quat.setFromEuler(euler.set(roll, turn, tilt)), size.set(1.22 * (1 - squash * 0.5), 1.22 * (1 + squash), 1.22 * (1 - squash * 0.5)));
    models.putMatrix('duck', bodyM);
    part('duck_head', 0.1, 0.34, 0, 0, look, nod); for (const s of [-1, 1]) part(s > 0 ? 'duck_wing_l' : 'duck_wing_r', 0.05, 0.255, -s * 0.172, s * flap * 1.5, -s * flap * 0.3, flap * 0.3);
  }
  function drawHawk(x: number, y: number, z: number, turn: number, flap: number, s = 1.5, tilt = 0) {
    bodyM.compose(pos.set(x, y, z), quat.setFromEuler(euler.set(0, turn, tilt)), size.setScalar(s)); models.putMatrix('hawk', bodyM);
    for (const w of [-1, 1]) { partM.compose(pos.set(0.04, 0.03, -w * 0.06), quat.setFromEuler(euler.set(w * flap, 0, 0)), size.setScalar(1)).premultiply(bodyM); models.putMatrix(w > 0 ? 'hawk_wing_l' : 'hawk_wing_r', partM); }
  }
  /** Where the k-th duckling belongs: strung out along the path she took, or tucked in round her when she stops. */
  function place(k: number, out: { x: number; z: number }) {
    const wet = game.duck.ride || isWater(game.street.row(game.duck.row)!);
    if (wet || duck.idle > 0.75 || !trail.length) { const a = k * 2.4 + 2.6, r = wet ? 0.2 + 0.05 * Math.floor(k / 4) : 0.4 + 0.12 * Math.floor(k / 6); out.x = duck.x + Math.cos(a) * r * (wet ? 1.5 : 1); out.z = duck.z + Math.sin(a) * r * 0.8; return; }
    let want = 0.5 + k * 0.42, x = duck.x, z = duck.z;
    for (const p of trail) { const d = Math.hypot(p.x - x, p.z - z); if (d >= want) { out.x = x + (p.x - x) * want / d; out.z = z + (p.z - z) * want / d; return; } want -= d; x = p.x; z = p.z; }
    out.x = x; out.z = z;
  }
  const spot = { x: 0, z: 0 };
  function moveChick(c: Chick, x: number, z: number, dt: number, speed: number) {
    c.joy = Math.max(0, c.joy - dt * 2.8);
    const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz), go = c.delay > 0 ? 0 : Math.min(d, Math.max(speed, c.home ? 0 : d * 7) * dt); c.delay -= dt;
    c.run += (Math.min(1, go / Math.max(dt, 0.001) / 2.5) - c.run) * Math.min(1, dt * 14); c.step += go * 6.5;
    if (d > 0.02 && go) { c.x += dx / d * go; c.z += dz / d * go; if (d > 0.07) c.turn = angle(c.turn, Math.atan2(-dz, dx), dt * 12); }
    else if (c.home && !c.settled && c.delay <= 0) { c.settled = true; c.joy = 1; burst('spark', 5, c.x, 0.35, c.z, 0.8, 1.6, 0.6, 0.06, [GOLD]); }
    else {
      // at rest it looks to its mother: the one on the nest once it's home
      const mx = c.home ? game.street.rows.get(c.home.nest)?.nest ?? c.x : duck.x, mz = c.home ? -c.home.nest : duck.z;
      c.turn = angle(c.turn, Math.atan2(-(mz - c.z), mx - c.x) + Math.sin(c.x * 9 + clock * 0.9) * 0.7, dt * 4); if (c.joy === 0 && Math.random() < dt * 0.22) c.joy = 0.6;
    }
    const wet = game.duck.ride || isWater(game.street.row(game.duck.row)!), base = !c.home && wet && Math.hypot(c.x - duck.x, c.z - duck.z) < 0.9 ? duck.y : levelZ(c.z) + (c.home && d < 0.3 ? c.home.y : 0);
    c.y += (base + Math.abs(Math.sin(c.step)) * 0.1 * c.run + Math.sin(Math.PI * c.joy) * 0.24 - c.y) * Math.min(1, dt * 26);
  }
  /** Runs leaning forward, wings out, rocking from foot to foot. */
  const showChick = (c: Chick) => { drawChick(c.gold, c.x, c.y, c.z, c.turn, Math.max(c.run * (0.45 + 0.35 * Math.sin(c.step * 1.9)), Math.sin(Math.PI * c.joy)), -0.2 * c.run, Math.sin(c.step) * 0.16 * c.run); lights.shade(c.x, c.z, 0.16, 0.14, 0.5); };

  function heard(e: DuckEvent) {
    const d = game.duck;
    if (e.type === 'hop') { duck.idle = 0; duck.flap = 1; }
    if (e.type === 'bump') duck.squash = -0.18;
    if (e.type === 'land') { duck.squash = -0.2; trail.unshift({ x: d.x, z: -d.row }); trail.length = Math.min(trail.length, 60); if (isWater(e.row)) { burst('drop', 8, d.x, -0.15, -d.row, 1.2, 1.6, 0.5, 0.05, [PALE]); ring(d.x, LEVEL.river + 0.012, -d.row, 0.95); } else if (mood.wet > 0.6) { burst('drop', 5, d.x, 0.02, -d.row, 1, 1, 0.35, 0.03, [PALE]); ring(d.x, levelAt(e.row) + 0.012, -d.row, 0.42, 0.45); } }
    if (e.type === 'sinking') { burst('drop', 3, d.x, -0.2, -d.row, 0.5, 0.9, 0.5, 0.05, [PALE]); duck.flap = e.deep; }
    if (e.type === 'train' && e.away < 6) { shake = Math.max(shake, 0.75 - e.away * 0.08); if (e.away < 3) burst('feather', 5, d.x, 0.4, -d.row, 1.4, 1.6, 1.6, 0.8, FEATHERS); }
    if (e.type === 'pick') {
      const z = -e.row; burst('spark', 14, e.x, 0.4, z, 1.4, 2.4, 0.7, 0.08, [ITEM[e.kind] ?? GOLD, GOLD]);
      // it tumbles out beside her, jumps for joy, then falls in behind
      if (e.kind === 'duckling' || e.kind === 'gold') { chicks.push(newChick(e.x + (Math.random() < 0.5 ? -0.42 : 0.42), z + 0.16, Math.PI / 2, e.kind === 'gold', 0.34)); duck.happy = 1; }
    }
    if (e.type === 'join') e.from.forEach((f, k) => chicks.push(newChick(f.x, -f.row, 0, game.ducklings[chicks.length] === 'gold', 0.25 + k * 0.12)));
    if (e.type === 'nest') { chicks.forEach((c, k) => { // the first three tuck in against her on the nest, the rest crowd round it
        const near = k < 3, a = near ? Math.PI / 2 - 0.35 + (k - 1) * 0.8 : (k - 3) * 0.9 + 0.35, r = near ? 0.5 : 0.98 + 0.27 * Math.floor((k - 3) / 7);
        c.home = { x: e.x + Math.cos(a) * r, y: near ? 0.09 : 0, z: -e.row + Math.sin(a) * r * 0.85, nest: e.row }; c.delay = k * 0.17; c.joy = 1; }); duck.happy = 1.6; homers = [...homers, ...chicks].slice(-40); chicks = []; burst('spark', 50, e.x, 0.7, -e.row, 2.2, 3.6, 1.3, 0.1, [GOLD, WARM, PINK]); }
    if (e.type === 'saved') { burst('feather', 14, d.x, 0.5, -d.row, 1.6, 2.4, 1.6, 1, [C('#ff4a38'), C('#ffffff')]); shake = 0.5; }
    if (e.type === 'over') {
      dead = 0.0001;
      if (e.how === 'traffic' || e.how === 'train') { duck.gone = true; shake = 1; burst('feather', 90, duck.x, 0.35, duck.z, 2, 3.2, 3, 1, FEATHERS); chicks.forEach(c => { const a = Math.random() * 7; c.lost = { vx: Math.cos(a) * 2.6, vz: Math.sin(a) * 2.6 }; }); }
      if (e.how === 'water' || e.how === 'sunk') { duck.gone = true; for (let k = 0; k < 3; k++) ring(duck.x, LEVEL.river + 0.012, duck.z, 0.8 + k * 0.5, 0.9 + k * 0.4); burst('drop', 60, duck.x, -0.1, duck.z, 1.6, 3.6, 0.9, 0.09, [PALE]); }
      if (e.how === 'hawk') Object.assign(hawk, { on: true, t: 0, x: duck.x, z: duck.z });
    }
  }

  function drawFamily(dt: number) {
    const d = game.duck, h = d.hop, x = h < 1 ? d.fromX + (d.x - d.fromX) * h : d.x, row = -(d.fromRow + (d.row - d.fromRow) * h);
    const standing = (r: Row) => d.ride && r === d.ride.row ? LEVEL.river + (d.ride.mover.kind === 'turtle' ? 0.21 : 0.2) - 0.035 : r.pads ? (r.pads.has(Math.round(d.x)) ? LEVEL.pads + 0.05 - 0.14 * (r.sunk?.get(Math.round(d.x)) ?? 0) ** 1.5 : LEVEL.pads + 0.02) : isWater(r) ? LEVEL.river + 0.02 : levelAt(r);
    const ground = standing(game.street.row(h < 0.5 ? d.fromRow : d.row)!);
    if (!game.over) { duck.x = x; duck.z = row; duck.y += (ground - duck.y) * Math.min(1, dt * 24); }
    duck.idle += dt; duck.turn = angle(duck.turn, TURN[d.facing], dt * 22); duck.squash += (0 - duck.squash) * Math.min(1, dt * 12); duck.flap = Math.max(0, duck.flap - dt * 4.5);
    const lift = Math.sin(Math.PI * Math.min(1, h)) * 0.42, blink = game.safe > 0 && Math.floor(clock * 14) % 2 === 0;
    // her head: to a duckling running up, else to the hawk, else wherever she's going (or idly about)
    duck.happy = Math.max(0, duck.happy - dt * 1.5); const late = chicks.find((c, k) => { place(k, spot); return !c.lost && (c.delay > 0 || Math.hypot(c.x - spot.x, c.z - spot.z) > 0.55); }) ?? (duck.happy ? homers.find(c => !c.settled) : undefined);
    const toward = late ? Math.atan2(-(late.z - duck.z), late.x - duck.x) - duck.turn : game.hawk > 0.2 ? -hawk.turn - duck.turn : 0;
    const look = late || game.hawk > 0.2 ? THREE.MathUtils.clamp(Math.atan2(Math.sin(toward), Math.cos(toward)), -1.35, 1.35) : duck.idle > 0.9 ? Math.sin(clock * 0.9) * Math.sin(clock * 0.37) * 1.3 : 0;
    duck.look += (look - duck.look) * Math.min(1, dt * 11); duck.nod += ((late ? -0.32 : game.hawk > 0.2 ? 0.55 : h < 1 ? 0.12 : Math.sin(clock * 1.9) * 0.05) - duck.nod) * Math.min(1, dt * 11);
    let y = duck.y + (game.over ? 0 : lift), dx = duck.x, dz = duck.z, tilt = h < 1 ? (0.5 - h) * 0.35 : 0, flap = Math.max(duck.flap, Math.min(1, duck.happy) * 0.7) * (0.5 + 0.5 * Math.sin(clock * (duck.happy ? 24 : 38)));

    // the hawk circles in as she runs out of time, then drops
    if (game.hawk > 0 && !game.over) { hawk.turn += dt * 2.2; const r = 2.4 - game.hawk * 1.1; drawHawk(dx + Math.cos(hawk.turn) * r, 4.4 - game.hawk * 1.6, dz + Math.sin(hawk.turn) * r, -hawk.turn - Math.PI / 2, Math.sin(clock * 5) * 0.18, 1.35); lights.shade(dx, dz, 0.5 + game.hawk * 0.7, 0.35 + game.hawk * 0.35, game.hawk * 0.9); }
    if (hawk.on) {
      hawk.t += dt; const t = hawk.t, grab = 0.42, k = Math.min(1, t / grab), away = Math.max(0, t - grab);
      const hx = dx - (1 - k) * 5 + away * 5.5, hy = y + 0.62 + (1 - k) ** 1.4 * 5.5 + away * away * 3.4, hz = dz - (1 - k) * 1.5 + away * 0.8;
      drawHawk(hx, hy, hz, 0.1, away ? Math.sin(clock * 17) * 0.75 : 0.55, 1.7, k < 1 ? -0.7 : 0.35);
      if (away) { dx = hx; y = hy - 0.85; dz = hz; flap = 0.5 + 0.5 * Math.sin(clock * 45); if (away - dt <= 0) { burst('feather', 26, dx, y + 0.4, dz, 1.5, 1.8, 2, 1, FEATHERS); shake = 0.5; } }
    }
    if (!duck.gone && !blink) {
      drawDuck(dx, y, dz, duck.turn, duck.squash + Math.sin(clock * 3.4) * 0.012, flap, tilt, duck.look, duck.nod - tilt * 0.6, Math.sin(clock * 24) * 0.07 * Math.min(1, duck.happy)); if (!hawk.on) lights.shade(dx, dz, 0.3, 0.26, 0.75 - lift);
      if (game.umbrella) { models.put('umbrella', dx, y + 0.3, dz, clock * 0.4, 1.08, undefined, Math.sin(clock * 2) * 0.04); }
      if (game.boots > 0) for (const s of [-1, 1]) lights.pool(dx + s * 0.1, dz, 1.1, PALE, 0.5);
    }
    lights.pool(dx, dz, 1.5, WARM, 0.55); if (game.whistle > 0) lights.pool(dx, dz, 1 + (1 - game.whistle / WHISTLE) * 6, GOLD, game.whistle / WHISTLE * 0.7);

    chicks.forEach((c, k) => {
      if (c.lost) { c.x += c.lost.vx * dt; c.z += c.lost.vz * dt; c.step += dt * 22; c.turn = Math.atan2(-c.lost.vz, c.lost.vx); c.run = 1; c.y = levelZ(c.z) + Math.abs(Math.sin(c.step)) * 0.12; }
      else { place(k, spot); if (dead) c.joy ||= 1; moveChick(c, spot.x + Math.sin(c.step * 0.5 + k) * 0.05 * c.run, spot.z, dt, 4.5); }
      showChick(c);
    });
    homers = homers.filter(c => c.z < -(game.camera - BEHIND - 6));
    for (const c of homers) { moveChick(c, c.home!.x, c.home!.z, dt, 3); showChick(c); }
  }

  function drawBits(dt: number) {
    bits = bits.filter(b => (b.age += dt) < b.life); if (bits.length > 500) bits.splice(0, bits.length - 500);
    for (const b of bits) {
      if (b.kind === 'ring') { const k = b.age / b.life; glows.ripple(b.x, b.y, b.z, b.size * (0.25 + 0.75 * Math.sqrt(k)), b.color, (1 - k) ** 1.5 * 0.22); continue; }
      const k = b.age / b.life, floor = b.kind === 'feather' ? 0.03 : -0.2;
      if (b.kind === 'feather') { b.vx *= 1 - dt * 1.6; b.vz *= 1 - dt * 1.6; b.vy = Math.max(-0.55, b.vy - 6 * dt); } else if (b.kind === 'steam') b.vy *= 1 - dt * 0.5; else b.vy -= (b.kind === 'drop' ? 9 : 4) * dt;
      b.x += b.vx * dt; b.y = Math.max(floor, b.y + b.vy * dt); b.z += b.vz * dt;
      if (b.kind === 'feather') { const sway = b.y > 0.04 ? Math.sin(clock * 5 + b.spin) * 0.8 : 0; models.put('feather', b.x + sway * 0.06, b.y, b.z, b.spin + (b.y > 0.04 ? clock * 2 : 0), b.size * Math.min(1, (1 - k) * 4), b.color, sway, sway * 0.6); }
      else if (b.kind === 'steam') glows.add(b.x, b.y, b.z, b.size * (0.6 + k * 1.8), b.color, 0.16 * Math.sin(Math.PI * Math.min(1, k * 1.05)));
      else glows.add(b.x, b.y, b.z, b.size * (1.2 - k), b.color, (1 - k) * 1.3);
    }
  }

  // ---------------------------------------------------------------- the frame
  let width = 1, height = 1, distance = 16, ahead = 0.6, yaw = 0.24, across = 9, along = 8;
  const PITCH = 0.93;
  function resize() {
    const box = host.getBoundingClientRect(); if (!box.width || !box.height) return;
    width = box.width; height = box.height; renderer.setPixelRatio(Math.min(devicePixelRatio, settings.quality === 2 ? 1.75 : 1.2)); renderer.setSize(width, height);
    camera.aspect = width / height; const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    // at least 7 tiles across on a phone held upright, about 15 on a wide screen
    distance = Math.max(16.5, 3.7 / (tan * camera.aspect)); yaw = THREE.MathUtils.clamp((camera.aspect - 0.4) * 0.17, 0.08, 0.24);
    // the back edge of the view is where the hawk waits
    along = tan * distance / Math.sin(PITCH); across = tan * distance * camera.aspect; ahead = along * 0.86 - BEHIND; camera.updateProjectionMatrix();
    const k = settings.quality === 2 ? 0.7 : 0.45; mirror.size(width * k, height * k); shared.uMirrorOn.value = settings.quality ? 1 : 0; fog.near = distance + 5; fog.far = distance + 25;
  }
  const observer = new ResizeObserver(() => { resize(); if (paused && models) draw(0); }); observer.observe(host);

  function setMood(name: Mood) {
    moodName = name; mood = MOODS[name]; shared.uWet.value = mood.wet; shared.uSnow.value = mood.snow; shared.uRain.value = mood.rain; scene.environmentIntensity = mood.env;
    weather.mesh.visible = mood.rain > 0 || mood.flake > 0; weather.uniforms.uFlake.value = mood.flake; weather.uniforms.uAmount.value = mood.flake || mood.rain; weather.uniforms.uTint.value.set(mood.flake ? '#e6eefc' : '#a9c4d6'); sun.color.set(mood.sun);
  }
  function light() {
    const dim = 1 - dark * 0.62; hemi.color.set(mood.sky); hemi.groundColor.set(mood.earth); hemi.intensity = mood.hemi * dim; sun.intensity = mood.power * dim; (scene.background as THREE.Color).set(mood.fog); fog.color.set(mood.fog);
  }
  function render(hideInMirror = true) {
    for (const m of Object.values(slabs)) m.instanceMatrix.needsUpdate = true;
    models.flush(); glows.flush(); lights.render(); renderer.shadowMap.needsUpdate = true; renderer.info.reset();
    if (shared.uMirrorOn.value) { mirror.render(scene, camera, look, hideInMirror ? [ground, weather.mesh] : [ground]); renderer.shadowMap.needsUpdate = false; }
    renderer.render(scene, camera);
  }
  function clear() { models.clear(); glows.clear(); lights.clear(); for (const m of Object.values(slabs)) m.count = 0; }
  function draw(dt: number) {
    beat = dt; clock += dt; shared.uTime.value = clock; clear();
    const inDark = game.street.rows.get(Math.round(game.camera))?.dark || game.street.rows.get(game.duck.row)?.dark; dark += ((inDark ? 1 : 0) * (0.92 + 0.08 * Math.sin(clock * 30) * (dark < 0.9 ? 1 : 0)) - dark) * Math.min(1, dt * 4); light();
    if (dead) dead += dt;
    const sway = camera.aspect < 0.8 ? 0.82 : 0.4, tx = THREE.MathUtils.clamp(game.duck.x, -HALF, HALF) * sway, tz = hawk.on ? duck.z - 0.8 : -(game.camera + ahead);     // pull back to see the hawk take her
   
    aim.set(tx, 0, tz); if (dt === 0 || look.distanceTo(aim) > 14) look.copy(aim); else { look.x += (aim.x - look.x) * Math.min(1, dt * 4); look.z += (aim.z - look.z) * Math.min(1, dt * 9); }
    shake = Math.max(0, shake - dt * 1.8); const s = shake * shake * 0.16;
    camera.position.set(look.x + Math.sin(yaw) * Math.cos(PITCH) * distance + Math.sin(clock * 71) * s, Math.sin(PITCH) * distance, look.z + Math.cos(yaw) * Math.cos(PITCH) * distance + Math.cos(clock * 63) * s); camera.lookAt(look); camera.updateMatrixWorld();
    shared.uLightAt.value.set(look.x, look.z); weather.uniforms.uAt.value.set(look.x, 0, look.z - 2);
    // the shadow's view moves in whole steps so its edges don't crawl
    const gx = Math.round(look.x * 4) / 4, gz = Math.round(look.z * 4) / 4; sun.target.position.set(gx, 0, gz); sun.position.set(gx + mood.at[0], mood.at[1], gz + mood.at[2]);
    models.view.x = look.x; models.view.reach = across * 1.3 + 2.4;
    const center = game.camera + ahead; for (const row of game.street.rows.values()) if (row.index > center - along * 1.1 - 2 && row.index < center + along * 1.4 + 2) drawRow(row, center);
    drawFamily(dt); drawBits(dt); render();
  }

  // if the frames come slowly, first draw fewer pixels, then drop the reflections
  let last = 0, slow = 0, counted = 0;
  function frame(now: number) {
    if (destroyed) return; const raw = (now - last) / 1000; last = now; if (paused || !models) return;
    const dt = Math.min(0.05, Math.max(0, raw));
    if (raw < 0.25 && playing) { counted++; if (raw > 0.024) slow++; if (counted >= 150) { if (slow > 75 && settings.quality > 0) { settings.quality--; resize(); } counted = slow = 0; } }
    tick(dt);
  }
  function tick(dt: number) { for (const e of game.update(dt)) { heard(e); callbacks.event(e, game); } draw(dt); callbacks.frame(game); }

  function start(seed: number, mode: Mode, want?: Mood) {
    game = createGame(seed, mode); const names = Object.keys(MOODS) as Mood[]; setMood(want ?? createRandom(seed ^ 0x5bd1e995).pick(['rain', 'rain', ...names]));
    Object.assign(duck, { turn: Math.PI / 2, y: 0, squash: 0, idle: 0, flap: 0, x: 0, z: 0, gone: false, look: 0, nod: 0, happy: 0 }); hens.clear(); hawk.on = false; dead = dark = shake = 0; chicks = []; homers = []; bits = []; trail = [{ x: 0, z: 0 }]; playing = true;
    look.set(0, 0, 1e6); draw(0); return game;
  }

  /** A keepsake picture of the family for the result card: the duck and everyone she brought home. */
  function portrait(family: number, points: number, lines: string[]) {
    const w = 720, h = 1080, old = camera.clone(), Z = 500, n = Math.min(family, 14); clear(); const beforeDark = dark; dark = 0; light(); dark = beforeDark;
    for (let k = -8; k < 3; k++) slabs[k < -5 ? 'grass' : 'walk'].setMatrixAt(slabs[k < -5 ? 'grass' : 'walk'].count++, pin.makeTranslation(0, 0, Z + k));
    models.view.x = 0; models.view.reach = 20; drawDuck(0, 0, Z, -Math.PI / 2 + 0.28, 0, 0, 0, -0.12, 0.03);
    const SPOTS = [[-0.4, 0.3], [0.42, 0.26], [-0.64, -0.1], [0.66, -0.16], [-0.19, 0.62], [0.2, 0.66], [-0.58, 0.68], [0.58, 0.7], [-0.32, -0.42], [0.36, -0.5], [-0.72, -0.62], [0.74, -0.7], [-0.05, -0.75], [0.14, -1.1]];
    for (let k = 0; k < n; k++) drawChick(false, SPOTS[k][0], 0, Z + SPOTS[k][1], -Math.PI / 2 + SPOTS[k][0] * 0.6 + (k % 3 - 1) * 0.2, k % 4 === 1 ? 0.8 : 0);
    models.put('lamp', -1.9, 0, Z - 1.6); models.put('planter', 1.5, 0, Z - 1.3); models.put('hydrant', -1.25, 0, Z - 0.9, 1); models.put('taxi', 0.9, 0, Z - 3.1, 0); models.put('shop', -2.4, 0, Z - 4.4); models.put('shop', 0.6, 0, Z - 4.4, 0, 1, AWNINGS[1]);
    for (const [x, y, z, s] of [[-1.05, 2.7, -1.6, 0.8], [1.65, 0.32, -2.8, 0.4], [1.65, 0.32, -3.4, 0.4]]) glows.add(x, y, Z + z, s, WARM, 1.2);
    lights.pool(-0.5, Z - 0.2, 3.4, WARM, 2.3); lights.pool(1.2, Z + 0.8, 2.6, COOL, 1); lights.pool(-1, Z - 3.4, 4, WARM, 1.6); lights.beam(1.6, Z - 3.1, 1, 4, 1, HEAD, 2); lights.shade(0, Z, 0.32, 0.28, 0.8); shared.uLightAt.value.set(0, Z);
    look.set(0, 0.36, Z); camera.fov = 26; camera.aspect = w / h; camera.position.set(0.5, 1.1, Z + 4.7); camera.lookAt(look); camera.updateProjectionMatrix(); camera.updateMatrixWorld(); sun.target.position.set(0, 0, Z); sun.position.set(-4, 9, Z + 6); weather.uniforms.uAt.value.set(0, 0, Z - 9);
    fog.near = 12; fog.far = 34; renderer.setPixelRatio(1); renderer.setSize(w, h, false); render();
    const out = document.createElement('canvas'); out.width = w; out.height = h; const c = out.getContext('2d')!; c.drawImage(canvas, 0, 0, w, h);
    const shade = c.createLinearGradient(0, 0, 0, h); shade.addColorStop(0, '#050a0d'); shade.addColorStop(0.2, '#050a0de6'); shade.addColorStop(0.38, '#050a0d00'); shade.addColorStop(0.68, '#050a0d00'); shade.addColorStop(1, '#050a0df0'); c.fillStyle = shade; c.fillRect(0, 0, w, h);
    c.fillStyle = '#fff6e6'; c.font = "104px 'Lilita One', sans-serif"; c.fillText('DUCK', 44, 130); c.fillText('CROSSING', 44, 226);
    c.fillStyle = '#ffcf3a'; c.font = "150px 'Lilita One', sans-serif"; c.fillText(String(points), 44, h - 128); const across = c.measureText(String(points)).width; c.font = "44px 'Lilita One', sans-serif"; c.fillText(points === 1 ? 'point' : 'points', 60 + across, h - 128);
    c.fillStyle = '#fff6e6'; c.font = "36px 'Lilita One', sans-serif"; lines.forEach((line, k) => c.fillText(line, 46, h - 74 + k * 44));
    camera.copy(old); look.set(0, 0, 1e6); resize(); draw(0); return out;
  }

  const ready = (async () => { models = await loadModels(MODELS, scene); if (destroyed) { models.dispose(); return; } resize(); start(crypto.getRandomValues(new Uint32Array(1))[0], 'city'); playing = false; renderer.setAnimationLoop(frame); })();
  return {
    ready, start, portrait, tick, get game() { return game; }, get mood() { return moodName; }, settings, renderer,
    hop(dir: Dir) { if (!paused && playing) game.hop(dir); },
    set playing(v: boolean) { playing = v; },
    setPaused(v: boolean) { paused = v; last = performance.now(); },
    destroy() {
      destroyed = true; renderer.setAnimationLoop(null); observer.disconnect(); models?.dispose(); lights.dispose(); glows.dispose(); weather.dispose(); mirror.dispose(); sky.dispose(); slab.dispose();
      for (const m of Object.values(slabs)) { (m.material as THREE.Material).dispose(); m.dispose(); } for (const t of Object.values(pictures)) t.dispose(); shared.uNoise.value?.dispose(); sun.shadow.dispose(); renderer.dispose(); canvas.remove();
    }
  };
}
