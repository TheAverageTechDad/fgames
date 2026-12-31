import { wake } from '#lib/audio-wake.js';
import { sound } from '#lib/sound';

// Everything is made on the spot: rain, traffic hum, quacks, peeps, the train's bell and horn, the hawk, and a slow
// late-night tune on an electric piano. Mute follows the arcade; the tune has its own switch.
const MUSIC_KEY = 'duck_music';
const readMusic = () => { try { return localStorage.getItem(MUSIC_KEY) !== 'false'; } catch { return true; } };

export function createDuckAudio() {
  let ctx: AudioContext | null = null, out: GainNode, rain: GainNode, tune: GainNode, hush: AudioBuffer, music = readMusic(), wet = 1, paused = false, beat = 0, nextBeat = 0, timer = 0, closed = false;
  function open() {
    if (closed || (sound.muted && !ctx)) return null;
    if (!ctx) {
      const Audio = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext; if (!Audio) return null;
      ctx = new Audio(); out = ctx.createGain(); out.gain.value = sound.muted ? 0 : 1; const press = ctx.createDynamicsCompressor(); out.connect(press).connect(ctx.destination);
      hush = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate); const d = hush.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      rain = ctx.createGain(); rain.gain.value = 0; rain.connect(out); loop('bandpass', 5200, 0.4, 0.5, rain); loop('lowpass', 420, 0.3, 0.9, rain);
      const hum = ctx.createGain(); hum.gain.value = 0.05; hum.connect(out); loop('lowpass', 130, 0.7, 1, hum);
      tune = ctx.createGain(); tune.gain.value = music ? 1 : 0; tune.connect(out); nextBeat = ctx.currentTime + 0.4; timer = window.setInterval(play, 200);
    }
    wake(ctx, () => { clearInterval(timer); ctx = null; }); settle(); return ctx;
  }
  function loop(type: BiquadFilterType, f: number, q: number, gain: number, to: AudioNode) { const s = ctx!.createBufferSource(), b = ctx!.createBiquadFilter(), g = ctx!.createGain(); s.buffer = hush; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = gain; s.connect(b).connect(g).connect(to); s.start(0, Math.random()); }
  function settle() { if (!ctx) return; const t = ctx.currentTime; out.gain.setTargetAtTime(sound.muted ? 0 : 1, t, 0.03); rain.gain.setTargetAtTime(wet * (paused ? 0.02 : 0.055), t, 0.4); tune.gain.setTargetAtTime(music ? (paused ? 0.35 : 1) : 0, t, 0.3); }
  const ear = () => (ctx && !sound.muted && ctx.state === 'running' ? ctx : null);
  function tone(type: OscillatorType, f0: number, f1: number, at: number, dur: number, vol: number, to: AudioNode = out, filter = 0) {
    const c = ear(); if (!c) return; const t = c.currentTime + at, o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + Math.min(0.012, dur * 0.3)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); let n: AudioNode = o; if (filter) { const b = c.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = filter; b.Q.value = 2.2; n = o.connect(b); } n.connect(g).connect(to); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(type: BiquadFilterType, f0: number, f1: number, at: number, dur: number, vol: number, q = 0.8, sweep = 0) {
    const c = ear(); if (!c) return; const t = c.currentTime + at, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = hush; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f0, t); b.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); let n: AudioNode = s.connect(b).connect(g); if (sweep) { const p = c.createStereoPanner(); p.pan.setValueAtTime(-sweep, t); p.pan.linearRampToValueAtTime(sweep, t + dur); n = n.connect(p); } n.connect(out); s.start(t, Math.random() * 2, dur + 0.05);
  }
  /** A held chord, as an air horn gives: quick to speak, steady, then gone. `bend` drops the pitch as it goes by. */
  function blast(at: number, dur: number, vol: number, bend = 1) {
    const c = ear(); if (!c) return; const t = c.currentTime + at, g = c.createGain(), b = c.createBiquadFilter(); b.type = 'lowpass'; b.frequency.value = 2100; b.Q.value = 0.9;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.05); g.gain.setValueAtTime(vol, t + dur - 0.09); g.gain.linearRampToValueAtTime(0.0001, t + dur); b.connect(g).connect(out);
    for (const f of [311, 370, 415, 494, 622]) { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * bend, t + dur); o.connect(b); o.start(t); o.stop(t + dur + 0.02); }
  }
  const far = (away: number) => 1 / (1 + Math.max(0, away - 2) * 0.16);
  const midi = (n: number) => 440 * 2 ** ((n - 69) / 12);
  // Dm9 – G13 – Cmaj9 – A7: two bars each at a walking pace
  const CHORDS = [[38, 53, 57, 60, 64], [43, 53, 57, 59, 64], [36, 52, 55, 59, 62], [45, 55, 61, 64, 66]], MELODY = [69, 72, 74, 76, 79, 81];
  function key(n: number, at: number, dur: number, vol: number) { tone('sine', midi(n), midi(n), at, dur, vol, tune); tone('sine', midi(n) * 2, midi(n) * 2, at, dur * 0.45, vol * 0.22, tune); tone('sine', midi(n) * 7, midi(n) * 7, at, 0.05, vol * 0.06, tune); }
  function play() {
    const c = ear(); if (!c) return; if (nextBeat < c.currentTime) nextBeat = c.currentTime + 0.05;
    while (nextBeat < c.currentTime + 0.45) {
      const at = nextBeat - c.currentTime, bar = beat % 8, chord = CHORDS[Math.floor(beat / 8) % 4];
      if (music) {
        if (bar === 0 || bar === 5) chord.slice(1).forEach((n, i) => key(n, at + i * 0.022, 1.7, 0.03)); if (bar % 2 === 0) tone('triangle', midi(chord[0] + (bar === 4 ? 7 : bar === 6 ? 12 : 0)), midi(chord[0] + (bar === 4 ? 7 : bar === 6 ? 12 : 0)), at, 0.5, 0.075, tune);
        if (Math.random() < 0.3) key(MELODY[Math.floor(Math.random() * 6)], at + (Math.random() < 0.4 ? 0.2 : 0), 1.1, 0.034); if (bar % 2) tone('square', 6200, 5200, at, 0.03, 0.0035, tune);
      }
      nextBeat += 0.36; beat++;
    }
  }
  const quack = (at = 0, pitch = 1, vol = 0.16) => { tone('sawtooth', 430 * pitch, 260 * pitch, at, 0.13, vol, out, 1150 * pitch); tone('sawtooth', 215 * pitch, 140 * pitch, at, 0.12, vol * 0.6, out, 700 * pitch); };
  const peep = (at = 0, pitch = 1) => { tone('sine', 2300 * pitch, 3300 * pitch, at, 0.07, 0.05); tone('sine', 3100 * pitch, 2500 * pitch, at + 0.08, 0.06, 0.035); };
  return {
    open, get music() { return music; }, setMusic(on: boolean) { music = on; try { localStorage.setItem(MUSIC_KEY, String(on)); } catch { /* private mode */ } settle(); }, refresh() { open(); settle(); },
    setPaused(v: boolean) { paused = v; settle(); }, setRain(v: number) { wet = v; settle(); },
    hop() { tone('sine', 300 + Math.random() * 40, 520, 0, 0.07, 0.07); noise('bandpass', 1800, 900, 0.1, 0.06, 0.05); if (Math.random() < 0.14) quack(0.02, 1 + Math.random() * 0.15, 0.09); },
    bump() { tone('sine', 170, 90, 0, 0.1, 0.16); }, splash(big = false) { noise('lowpass', big ? 3200 : 2400, 300, 0, big ? 0.7 : 0.22, big ? 0.4 : 0.1); if (big) tone('sine', 420, 90, 0.05, 0.35, 0.14); },
    duckling(n: number) { peep(0, 1 + Math.min(n, 10) * 0.035); [0, 1].forEach(i => tone('sine', midi(72 + Math.min(n, 9) * 2 + i * 7), midi(72 + Math.min(n, 9) * 2 + i * 7), 0.03 + i * 0.07, 0.25, 0.08)); }, peeps(n: number) { for (let i = 0; i < Math.min(n, 6); i++) peep(i * 0.09, 0.95 + Math.random() * 0.2); },
    power() { [0, 4, 7, 12].forEach((n, i) => tone('triangle', midi(67 + n), midi(67 + n), i * 0.055, 0.28, 0.09)); }, whistle() { for (const at of [0, 0.22]) { tone('sine', 2350, 2420, at, at ? 0.5 : 0.16, 0.12); tone('square', 2210, 2290, at, at ? 0.5 : 0.16, 0.02); noise('bandpass', 2300, 2300, at, at ? 0.5 : 0.16, 0.1, 6); } },
    nest(n: number) { quack(0, 0.8); [0, 4, 7, 12, 16, 19, 24].slice(0, 4 + Math.min(3, n)).forEach((k, i) => { tone('sine', midi(65 + k), midi(65 + k), 0.12 + i * 0.075, 0.5, 0.1); tone('triangle', midi(77 + k), midi(77 + k), 0.12 + i * 0.075, 0.3, 0.03); }); for (let i = 0; i < Math.min(n, 8); i++) peep(0.3 + i * 0.1, 1 + Math.random() * 0.2); },
    /** One strike of the crossing bell; it's struck again for as long as the lights flash. */
    bell(away = 0) { const v = far(away); tone('sine', 1046, 1040, 0, 0.42, 0.17 * v); tone('sine', 2110, 2100, 0, 0.3, 0.09 * v); tone('sine', 2890, 2880, 0, 0.16, 0.06 * v); tone('triangle', 5230, 5200, 0, 0.05, 0.05 * v); },
    horn(away = 0) { const v = far(away) * 0.05; blast(0, 0.28, v); blast(0.38, 0.62, v); },
    train(away = 0, dir = 1) { const v = far(away); blast(0, 0.55, 0.045 * v, 0.86); noise('lowpass', 700, 180, 0, 2, 0.75 * v, 0.9, dir * 0.8); noise('bandpass', 1900, 700, 0, 1.3, 0.3 * v, 0.7, dir * 0.8); for (let i = 0; i < 10; i++) { noise('bandpass', 420, 300, 0.1 + i * 0.135, 0.06, 0.55 * v, 2.5); noise('bandpass', 520, 380, 0.16 + i * 0.135, 0.05, 0.4 * v, 2.5); } },
    /** Bubbles, higher and quicker as the pad goes down. */
    sinking(deep: number) { for (let i = 0; i < 3; i++) { const f = 260 + deep * 320 + Math.random() * 90; tone('sine', f, f * 1.9, i * 0.055, 0.075, 0.13); } },
    screech(near = false) { tone('sawtooth', 2500, 1500, 0, near ? 0.75 : 0.55, near ? 0.13 : 0.075, out, 2400); noise('bandpass', 3000, 1700, 0, near ? 0.7 : 0.5, near ? 0.12 : 0.06, 5); }, flap() { for (let i = 0; i < 4; i++) noise('lowpass', 700, 200, 0.4 + i * 0.2, 0.16, 0.3); },
    hit() { tone('sine', 150, 45, 0, 0.25, 0.4); noise('lowpass', 1500, 200, 0, 0.22, 0.35); quack(0.03, 1.25, 0.24); for (const f of [392, 494]) tone('square', f, f, 0.16, 0.34, 0.03, out, 900); }, saved() { tone('sine', 220, 660, 0, 0.18, 0.2); noise('bandpass', 900, 2600, 0, 0.2, 0.2); quack(0.12, 1.2); }, over() { [7, 3, 0].forEach((n, i) => key(60 + n, 0.7 + i * 0.2, 0.9, 0.1)); },
    destroy() { closed = true; clearInterval(timer); void ctx?.close().catch(() => {}); ctx = null; }
  };
}
