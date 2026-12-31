import { wake } from '#lib/audio-wake.js';
import { sound } from '#lib/sound';

// Everything is made on the spot: rain, traffic hum, quacks, peeps, the train's bell and horn, the hawk, and a slow
// late-night tune on an electric piano. Mute follows the arcade; the tune has its own switch.
const MUSIC_KEY = 'duck_music';
const readMusic = () => { try { return localStorage.getItem(MUSIC_KEY) !== 'false'; } catch { return true; } };

export function createDuckAudio() {
  let ctx: AudioContext | null = null, out: GainNode, rain: GainNode, tune: GainNode, hush: AudioBuffer, music = readMusic(), wet = 1, paused = false, beat = 0, nextBeat = 0, timer = 0;
  function open() {
    if (sound.muted && !ctx) return null;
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
  function noise(type: BiquadFilterType, f0: number, f1: number, at: number, dur: number, vol: number, q = 0.8) {
    const c = ear(); if (!c) return; const t = c.currentTime + at, s = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(); s.buffer = hush; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(f0, t); b.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(b).connect(g).connect(out); s.start(t, Math.random() * 2, dur + 0.05);
  }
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
    bell() { for (let i = 0; i < 6; i++) { tone('sine', i % 2 ? 940 : 1120, i % 2 ? 930 : 1110, i * 0.24, 0.3, 0.06); tone('sine', i % 2 ? 2540 : 3020, 2500, i * 0.24, 0.12, 0.02); } }, train() { for (const f of [311, 370, 466]) tone('sawtooth', f, f * 0.98, 0, 0.7, 0.05, out, 800); noise('lowpass', 900, 260, 0, 1.7, 0.4); },
    screech(near = false) { tone('sawtooth', 2500, 1500, 0, near ? 0.75 : 0.55, near ? 0.13 : 0.075, out, 2400); noise('bandpass', 3000, 1700, 0, near ? 0.7 : 0.5, near ? 0.12 : 0.06, 5); }, flap() { for (let i = 0; i < 4; i++) noise('lowpass', 700, 200, 0.4 + i * 0.2, 0.16, 0.3); },
    hit() { tone('sine', 150, 45, 0, 0.25, 0.4); noise('lowpass', 1500, 200, 0, 0.22, 0.35); quack(0.03, 1.25, 0.24); for (const f of [392, 494]) tone('square', f, f, 0.16, 0.34, 0.03, out, 900); }, saved() { tone('sine', 220, 660, 0, 0.18, 0.2); noise('bandpass', 900, 2600, 0, 0.2, 0.2); quack(0.12, 1.2); }, over() { [7, 3, 0].forEach((n, i) => key(60 + n, 0.7 + i * 0.2, 0.9, 0.1)); },
    destroy() { clearInterval(timer); void ctx?.close().catch(() => {}); ctx = null; }
  };
}
