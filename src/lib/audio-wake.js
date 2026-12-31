// iOS, and home-screen apps above all: when the app goes to the background its AudioContext becomes 'interrupted'
// (not 'suspended'), and only a resume() inside a tap brings it back. Sometimes even that leaves it 'running' with its
// clock stopped and no sound until the app is quit. So each game calls wake() from its taps: the first tap after the
// app returns (or while the context isn't running) resumes it and checks its clock a moment later. A context whose
// clock is stuck, or that still hasn't started after a few taps, is closed and `onDead` builds the owner a new one.
let returns = 0;
/** @type {WeakMap<AudioContext, number>} */
const checked = new WeakMap(), misses = new WeakMap();
/** @type {WeakSet<AudioContext>} */
const pending = new WeakSet();
// Every context that has been woken, so none of them plays on while its page is in the background: behind another tab
// or app, or left for another page. They pick up again when the page comes back.
/** @type {Set<AudioContext>} */
const live = new Set();
/** @param {boolean} away */
function rest(away) {
  for (const ctx of live) {
    if (ctx.state === 'closed') live.delete(ctx);
    else void (away ? ctx.suspend() : ctx.resume()).catch(() => {});
  }
}
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (!document.hidden) returns++; rest(document.hidden); });
if (typeof window !== 'undefined') { window.addEventListener('pagehide', () => rest(true)); window.addEventListener('pageshow', () => rest(document.hidden)); }

// iOS can also ignore close() on a context it has given up on, and bring it back to life later: its rain then played
// over every other game. So games play through speakers(), and quit() unplugs that before closing.
/** @type {WeakMap<AudioContext, GainNode>} */
const outs = new WeakMap();
/** @type {WeakSet<AudioContext>} */
const ended = new WeakSet();
/** What a game connects to instead of ctx.destination. @param {AudioContext} ctx */
export function speakers(ctx) {
  let out = outs.get(ctx);
  if (!out) { out = ctx.createGain(); out.connect(ctx.destination); outs.set(ctx, out); }
  return out;
}
/** Silences a context for good. @param {AudioContext | null | undefined} ctx */
export function quit(ctx) {
  if (!ctx) return;
  live.delete(ctx); ended.add(ctx); outs.get(ctx)?.disconnect();
  void ctx.close().catch(() => {});
}

/** Plain JS so Catcha's Node tests can load it. @param {AudioContext} ctx @param {() => void} onDead */
export function wake(ctx, onDead) {
  if (ended.has(ctx)) return;
  live.add(ctx);
  if (typeof document !== 'undefined' && document.hidden) return void ctx.suspend().catch(() => {});
  // A running context is checked once per return to the app (never on its first run, when nothing has happened yet).
  if (ctx.state === 'running' && (checked.get(ctx) ?? 0) === returns) return;
  // Every event of a tap tries (Safari may only allow it as the finger lifts); one check covers them all.
  void ctx.resume().catch(() => {});
  if (pending.has(ctx)) return;
  pending.add(ctx); checked.set(ctx, returns);
  const before = ctx.currentTime;
  setTimeout(() => {
    pending.delete(ctx);
    if (ended.has(ctx)) return;
    if (ctx.state === 'running' && ctx.currentTime > before) return misses.delete(ctx);
    const miss = (misses.get(ctx) ?? 0) + 1;
    misses.set(ctx, miss); checked.delete(ctx);
    // Running with a stopped clock is the dead state; a context that won't start gets three taps' grace.
    if (ctx.state === 'running' || ctx.state === 'closed' || miss >= 3) { quit(ctx); onDead(); }
  }, 400);
}
