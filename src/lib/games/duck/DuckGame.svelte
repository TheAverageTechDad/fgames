<script lang="ts">
  import { onMount } from 'svelte';
  import { goto } from '$app/navigation';
  import Icon from '#lib/components/Icon.svelte';
  import { haptic, hapticsEnabled, installHaptics, setHapticsEnabled } from '#lib/haptics';
  import { sound } from '#lib/sound';
  import { createDuckAudio } from './audio';
  import type { Dir, DuckEvent, End, Game, Mode } from './game';
  import { bestScore, saveBest, savedMode, saveMode } from './storage';
  import type { Mood, createDuckScene } from './scene';

  let host: HTMLDivElement, pauseDialog: HTMLDialogElement, overDialog: HTMLDialogElement;
  let engine: ReturnType<typeof createDuckScene> | undefined;
  const audio = createDuckAudio();
  let screen = $state<'loading' | 'title' | 'play' | 'over'>('loading'), error = $state(''), mode = $state<Mode>('city'), best = $state(0);
  let points = $state(0), ducklings = $state(0), pot = $state(0), umbrella = $state(false), whistle = $state(0), boots = $state(0), hawk = $state(0);
  let banner = $state(''), bannerId = $state(0), hint = $state(false), muted = $state(sound.muted), music = $state(true), buzz = $state(hapticsEnabled());
  let result = $state({ points: 0, steps: 0, home: 0, lost: 0, line: '', record: false, picture: '' }), picture: HTMLCanvasElement | undefined, saved = $state('');
  let bannerTimer: ReturnType<typeof setTimeout>, overTimer: ReturnType<typeof setTimeout>, lastNear = 0, warned = false;

  const LINES: Record<End, string[]> = {
    traffic: ['The city never slows down.', 'Look both ways. Then look again.', 'Wait for the gap, then go.'],
    train: ['When the red lights flash and the bell rings, wait.', 'Trains don’t stop for ducks.'],
    water: ['Even ducks need something to stand on in that current.', 'Aim for the middle of the log.'],
    sunk: ['Lily pads only hold a duck for a moment.', 'When the pad starts to bubble, hop!'],
    hawk: ['Never keep a hawk waiting.', 'Stand still too long and you’re dinner.']
  };
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

  function say(text: string) { banner = text; bannerId++; clearTimeout(bannerTimer); bannerTimer = setTimeout(() => { banner = ''; }, 1900); }
  function event(e: DuckEvent, game: Game) {
    if (e.type === 'hop') { audio.hop(); hint = false; }
    if (e.type === 'bump') { audio.bump(); haptic('bump'); }
    if (e.type === 'land' && (e.row.ground === 'river' || e.row.ground === 'pads')) audio.splash();
    if (e.type === 'pick') { if (e.kind === 'duckling' || e.kind === 'gold') { audio.duckling(game.ducklings.length); if (e.kind === 'gold') say('A golden duckling!'); } else if (e.kind === 'whistle') audio.whistle(); else audio.power(); haptic('land'); }
    if (e.type === 'join') audio.peeps(e.from.length);
    if (e.type === 'nest') { audio.nest(e.count); say(`${plural(e.count, 'duckling')} home, +${e.points}`); haptic('celebrate'); }
    if (e.type === 'saved') { audio.saved(); say('Phew! The umbrella took it'); haptic('sad'); }
    if (e.type === 'banner') { say(e.text); if (e.text === 'Burst hydrant!') audio.splash(true); }
    if (e.type === 'bell') audio.bell(e.away);
    if (e.type === 'horn') audio.horn(e.away);
    if (e.type === 'train') { audio.train(e.away, e.dir); if (e.away < 4) haptic('bump'); }
    if (e.type === 'sinking') { audio.sinking(e.deep); if (!warned) { warned = true; say('It’s sinking! Hop off!'); } }
    if (e.type === 'hawk-near' && game.time - lastNear > 2.5) { lastNear = game.time; audio.screech(); haptic('bump'); }
    if (e.type === 'over') {
      if (e.how === 'water' || e.how === 'sunk') audio.splash(true); else if (e.how === 'hawk') { audio.screech(true); audio.flap(); } else audio.hit();
      audio.over(); haptic('sad'); const how = e.how; overTimer = setTimeout(() => finish(how, game), how === 'hawk' ? 1900 : 1500);
    }
  }
  function frame(g: Game) {
    if (screen !== 'play') return;
    points = g.points; ducklings = g.ducklings.length; pot = g.pot; umbrella = g.umbrella; whistle = Math.ceil(g.whistle); boots = Math.ceil(g.boots); hawk = g.over ? 0 : Math.round(g.hawk * 10) / 10;
  }
  function finish(how: End, g: Game) {
    if (!engine || screen !== 'play') return;
    const record = saveBest(mode, g.points); best = bestScore(mode); const lines = LINES[how];
    picture = engine.portrait(g.home, g.points, [`${plural(g.steps, 'step')} · ${g.home} brought home`]);
    result = { points: g.points, steps: g.steps, home: g.home, lost: g.pot, line: lines[Math.floor(Math.random() * lines.length)], record, picture: picture.toDataURL('image/jpeg', 0.85) };
    saved = ''; screen = 'over'; overDialog.showModal();
  }
  function play() {
    if (!engine) return; if (overDialog.open) overDialog.close(); if (pauseDialog.open) pauseDialog.close(); clearTimeout(overTimer);
    // a fresh city every time; the very first is always the rainy night
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]; let want: Mood | undefined = best ? undefined : 'rain';
    if (import.meta.env.DEV) { const q = new URLSearchParams(location.search); want = (q.get('mood') as Mood) ?? want; engine.start(Number(q.get('seed')) || seed, mode, want); } else engine.start(seed, mode, want);
    lastNear = 0; banner = ''; points = ducklings = pot = 0; screen = 'play'; hint = true; engine.playing = true; engine.setPaused(false); audio.open(); audio.setPaused(false); audio.setRain({ rain: 1, mist: 0.35, snow: 0, dusk: 0 }[engine.mood]); host.querySelector('canvas')?.focus();
  }
  function toggleSound() { muted = sound.toggleMute(); if (screen !== 'title') audio.refresh(); }
  function choose(m: Mode) { mode = m; saveMode(m); best = bestScore(m); }
  function pause() { if (screen !== 'play' || !engine || engine.game.over || pauseDialog.open) return; engine.setPaused(true); audio.setPaused(true); pauseDialog.showModal(); }
  function resume() { if (screen !== 'play') return; engine?.setPaused(false); audio.open(); audio.setPaused(false); }
  async function savePicture() {
    const blob = await new Promise<Blob | null>(done => picture?.toBlob(done, 'image/png')); if (!blob) { saved = 'That didn’t work. Try again.'; return; }
    const file = new File([blob], `duck-crossing-${result.points}.png`, { type: 'image/png' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file] }); } catch { /* closed the share sheet */ } return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); saved = 'Picture saved';
  }

  // tap to hop on, swipe to go any way; a swipe counts as soon as it's clear, without waiting for the finger to lift
  let touch: { id: number; x: number; y: number; used: boolean } | null = null;
  function down(e: PointerEvent) { if (screen !== 'play') return; audio.open(); touch = { id: e.pointerId, x: e.clientX, y: e.clientY, used: false }; }
  function move(e: PointerEvent) {
    if (!touch || touch.id !== e.pointerId || touch.used) return; const dx = e.clientX - touch.x, dy = e.clientY - touch.y; if (Math.max(Math.abs(dx), Math.abs(dy)) < 26) return;
    touch.used = true; engine?.hop(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up');
  }
  function lift(e: PointerEvent) { if (touch?.id === e.pointerId) { if (!touch.used) engine?.hop('up'); touch = null; } }
  const KEYS: Record<string, Dir> = { ArrowUp: 'up', KeyW: 'up', Space: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
  function keydown(e: KeyboardEvent) {
    if (screen !== 'play' || pauseDialog.open || (e.target instanceof HTMLButtonElement && e.code === 'Space')) return;
    if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); pause(); return; }
    const dir = KEYS[e.code]; if (!dir) return; e.preventDefault(); if (!e.repeat) { audio.open(); engine?.hop(dir); }
  }

  onMount(() => {
    let cancelled = false; const oldBg = document.documentElement.style.getPropertyValue('--screen-bg');
    document.documentElement.style.setProperty('--screen-bg', '#0b1216'); const removeHaptics = installHaptics(); const hidden = () => { if (document.hidden) pause(); }; document.addEventListener('visibilitychange', hidden);
    mode = savedMode(); best = bestScore(mode); music = audio.music;
    void (async () => {
      try {
        await document.fonts.ready; const { createDuckScene } = await import('./scene'); if (cancelled) return;
        engine = createDuckScene(host, { event, frame }); await engine.ready; if (cancelled) return;
        screen = 'title'; host.dataset.ready = 'true'; if (import.meta.env.DEV) (window as unknown as { duck: unknown }).duck = engine;
      } catch (err) { console.error('Duck Crossing failed to load', err); engine?.destroy(); engine = undefined; if (!cancelled) error = 'The city couldn’t load. Try opening it again.'; }
    })();
    return () => { cancelled = true; clearTimeout(bannerTimer); clearTimeout(overTimer); document.removeEventListener('visibilitychange', hidden); audio.destroy(); engine?.destroy(); removeHaptics(); document.documentElement.style.setProperty('--screen-bg', oldBg); };
  });
</script>

<svelte:window onkeydown={keydown} />

{#snippet speaker()}<button class="round" aria-label={muted ? 'Turn sound on' : 'Mute sound'} onclick={toggleSound}><Icon name={muted ? 'speaker-slash' : 'speaker-high'} size={24} /></button>{/snippet}

<main class="duck" aria-label="Duck Crossing">
  <!-- svelte-ignore a11y_no_static_element_interactions (keys do the same, on the window) -->
  <div class="world" bind:this={host} onpointerdown={down} onpointermove={move} onpointerup={lift} onpointercancel={() => (touch = null)}></div>
  <div class="vignette" aria-hidden="true"></div>
  <div class="danger" style:opacity={hawk} aria-hidden="true"></div>

  {#if screen === 'play'}
    <header>
      <div class="score"><strong>{points}</strong>{#if best}<span>Best {best}</span>{/if}</div>
      <div class="side">
        <div class="brood" class:some={ducklings > 0} aria-label={`${plural(ducklings, 'duckling')} following`}>
          <svg viewBox="0 0 32 28" width="30" height="26" aria-hidden="true"><path fill="#ffcf3a" d="M4 15c2 1 5 1 7-1 1-1 1-2 0-4a7 7 0 1 1 12 1c2 1 4 3 4 6 0 5-5 9-12 9C8 26 4 21 4 15Z"/><path fill="#ff8a1f" d="M23 7l7 1c0 3-3 4-7 3Z"/><circle cx="19" cy="7" r="1.4" fill="#1b130a"/></svg>
          <b>{ducklings}</b>
        </div>
        {@render speaker()}
        <button class="round" aria-label="Pause" onclick={pause}><i></i></button>
      </div>
    </header>
    {#if pot}<div class="pot">+{pot} at the nest</div>{/if}
    <div class="powers">
      {#if umbrella}<span class="chip">Umbrella</span>{/if}
      {#if whistle}<span class="chip gold">Whistle {whistle}</span>{/if}
      {#if boots}<span class="chip blue">Wellies {boots}</span>{/if}
    </div>
    {#if hawk > 0.15}<div class="banner alarm" role="status">Hawk! Hop!</div>{:else if banner}{#key bannerId}<div class="banner" role="status">{banner}</div>{/key}{/if}
    {#if hint}<div class="hint" role="status"><span class="touch">Tap to hop. Swipe to turn.</span><span class="keys">Arrow keys or WASD to hop</span></div>{/if}
  {/if}

  {#if screen === 'title'}
    <button class="round back" aria-label="Back to arcade" onclick={() => goto('/')}><Icon name="arrow-left" size={24} /></button>
    <div class="corner">{@render speaker()}</div>
    <section class="title">
      <h1>Duck<br />Crossing</h1>
      <p>Lead your ducklings across the city and home to the nest.</p>
      <div class="modes" role="radiogroup" aria-label="How fast is the city?">
        <button role="radio" aria-checked={mode === 'gentle'} onclick={() => choose('gentle')}><b>Quiet streets</b><small>Slower, with an umbrella</small></button>
        <button role="radio" aria-checked={mode === 'city'} onclick={() => choose('city')}><b>Big city</b><small>Full traffic</small></button>
      </div>
      <button class="go" onclick={play}>Play</button>
      {#if best}<p class="best">Your best: {best}</p>{/if}
    </section>
  {/if}

  {#if screen === 'loading'}
    <div class="loading" role="status"><h1>Duck<br />Crossing</h1><p>{error || 'Filling the puddles…'}</p>{#if error}<button class="go" onclick={() => location.reload()}>Try again</button>{/if}</div>
  {/if}

  <dialog class="over" bind:this={overDialog} aria-label="Result" oncancel={e => { e.preventDefault(); play(); }}>
    {#if result.picture}<img src={result.picture} alt="Your duck on a rainy street with the ducklings you brought home" width="720" height="1080" />{/if}
    <div class="tally">
      <h2>{result.points}<small>{result.points === 1 ? 'point' : 'points'}</small></h2>
      {#if result.record}<p class="record">New best!</p>{/if}
      <p>{plural(result.steps, 'step')}, {result.home} brought home</p>
      <p>{result.line}</p>
      {#if result.lost}<p class="lost">{plural(result.lost, 'point')} never made it to the nest.</p>{/if}
      <div class="actions"><!-- svelte-ignore a11y_autofocus --><button class="go" autofocus onclick={play}>Try again</button><button class="plain" onclick={savePicture}>Save picture</button><button class="plain" onclick={() => goto('/')}>Home</button></div>
      <p class="best" role="status">{saved || (result.record ? '' : `Your best: ${best}`)}</p>
    </div>
  </dialog>

  <dialog class="pause" bind:this={pauseDialog} onclose={resume}>
    <h2>Paused</h2>
    <p>Find ducklings and lead them to the nest in the park: the longer they follow you, the more they’re worth. Don’t stand still, or the hawk comes.</p>
    <ul><li><b>Umbrella</b> takes one hit</li><li><b>Whistle</b> stops the traffic</li><li><b>Bread</b> calls every duckling nearby</li><li><b>Wellies</b> walk on water</li></ul>
    <div class="switches">
      <button role="switch" aria-checked={!muted} onclick={toggleSound}>Sound <b>{muted ? 'Off' : 'On'}</b></button>
      <button role="switch" aria-checked={music} onclick={() => { music = !music; audio.setMusic(music); }}>Music <b>{music ? 'On' : 'Off'}</b></button>
      <button role="switch" aria-checked={buzz} onclick={() => { buzz = !buzz; setHapticsEnabled(buzz); if (buzz) haptic('tick'); }}>Buzz <b>{buzz ? 'On' : 'Off'}</b></button>
    </div>
    <button class="go" onclick={() => pauseDialog.close()}>Keep going</button>
    <button class="plain" onclick={() => goto('/')}>Home</button>
  </dialog>
</main>

<style>
  .duck{position:fixed;inset:0;overflow:hidden;background:#0b1216;color:#fff6e6;touch-action:none;-webkit-user-select:none;user-select:none;--l:max(18px,env(safe-area-inset-left));--r:max(18px,env(safe-area-inset-right));--t:max(14px,env(safe-area-inset-top));--b:max(18px,env(safe-area-inset-bottom))}
  .world{position:absolute;inset:0}.world :global(canvas){display:block;width:100%;height:100%;outline:none;touch-action:none}
  .vignette,.danger{position:absolute;inset:0;pointer-events:none}.vignette{background:radial-gradient(ellipse at 50% 50%,transparent 52%,#04080ba8 115%)}.danger{background:radial-gradient(ellipse at center,transparent 45%,#c4170f99 120%);transition:opacity .15s}
  h1,h2{font-family:inherit}
  header{position:absolute;top:var(--t);left:var(--l);right:var(--r);display:flex;justify-content:space-between;align-items:flex-start;pointer-events:none;font-variant-numeric:tabular-nums}
  .score strong{display:block;font-weight:400;font-size:clamp(56px,9vmin,84px);line-height:.9;text-shadow:0 3px 14px #000a}.score span{font-size:16px;text-shadow:0 1px 6px #000}
  .side{display:flex;align-items:center;gap:14px}.brood{display:flex;align-items:center;gap:7px;filter:drop-shadow(0 2px 5px #000a)}.brood b{font-weight:400;font-size:32px;line-height:1}.brood.some b{color:#ffcf3a}
  .round{pointer-events:auto;width:46px;height:46px;border:0;border-radius:50%;background:#0d171ccc;color:#fff6e6;display:grid;place-items:center}.round:active{background:#22333d}.round i{width:14px;height:16px;border:solid currentColor;border-width:0 5px}
  .round.back,.corner{position:absolute;z-index:3;top:var(--t);left:var(--l)}.corner{left:auto;right:var(--r)}.round :global(.sticker-icon){filter:none}
  .pot{position:absolute;top:calc(var(--t) + 50px);right:var(--r);font-size:17px;color:#ffe08a;text-shadow:0 1px 6px #000;pointer-events:none}
  .powers{position:absolute;left:var(--l);bottom:var(--b);display:flex;gap:8px;pointer-events:none}.chip{padding:8px 14px;border-radius:18px;background:#c4231b;font-size:16px;font-variant-numeric:tabular-nums}.chip.gold{background:#ffcf3a;color:#2b1d04}.chip.blue{background:#bfe6ff;color:#0c2636}
  .banner{position:absolute;top:21%;left:50%;width:max-content;max-width:90vw;text-align:center;translate:-50% 0;font-size:clamp(24px,5.2vmin,40px);text-shadow:0 2px 12px #000c,0 0 2px #000;pointer-events:none;animation:say 1.9s ease-out both}.banner.alarm{color:#ff8a78;animation:alarm .45s ease-in-out infinite alternate}
  .hint{position:absolute;bottom:calc(var(--b) + 11%);left:50%;translate:-50% 0;width:max-content;max-width:90vw;padding:12px 20px;border-radius:22px;background:#0d171ce6;font-size:18px;pointer-events:none}.keys{display:none}
  @media(hover:hover) and (pointer:fine){.keys{display:inline}.touch{display:none}}
  .title,.loading{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;text-align:center;padding:24px;background:linear-gradient(#050a0d66,#050a0dcc)}.loading{background:#0b1216}
  .title h1,.loading h1{font-size:clamp(58px,15vmin,120px);line-height:.88;color:#ffcf3a;text-shadow:0 5px 26px #000c}.title p{font-size:19px;max-width:22em;text-wrap:balance;text-shadow:0 1px 8px #000}
  .modes{display:grid;grid-template-columns:1fr 1fr;gap:10px;width:min(380px,100%)}.modes button{min-height:70px;padding:10px;border:2px solid #fff6e63d;border-radius:16px;background:#0d171cd9;color:#fff6e6;line-height:1.25}.modes b{display:block;font-weight:400;font-size:19px}.modes small{font-size:14px;color:#c6d3d8}.modes [aria-checked='true']{border-color:#ffcf3a;background:#2f2a14}
  .go,.plain{min-height:50px;padding:10px 26px;border-radius:14px;font-size:20px;border:0}.go{background:#ffcf3a;color:#2b1d04}.go:active{background:#f2b90f}.plain{background:none;color:#fff6e6;border:2px solid #fff6e680}.plain:active{background:#fff6e622}
  .title .go{min-width:200px;min-height:60px;font-size:26px}
  button:focus-visible{outline:3px solid #fff6e6;outline-offset:3px}
  dialog{margin:auto;color:#fff6e6;border:0}dialog::backdrop{background:#04080bbf}
  .over{background:none;max-width:min(760px,94vw);max-height:96dvh;padding:12px;overflow:auto}.over[open]{display:flex;align-items:center;gap:36px;animation:rise .35s cubic-bezier(.22,1,.36,1)}
  .over img{width:auto;height:min(62dvh,440px);border-radius:10px;rotate:-3deg;margin:14px;box-shadow:0 14px 44px #000}
  .tally{display:flex;flex-direction:column;gap:8px;font-size:18px}.tally h2{font-size:104px;line-height:.9;font-variant-numeric:tabular-nums}.tally small{font-size:28px;margin-left:8px}.tally p{max-width:19em}.record{color:#ffcf3a;font-size:24px}.lost{color:#ffcf3a}.actions{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:8px;width:min(330px,84vw)}.actions .go{grid-column:1/-1}.actions .plain{padding-inline:8px}.best{min-height:1.4em;color:#c6d3d8}
  .pause{width:min(400px,calc(100% - 32px));max-height:94dvh;overflow:auto;padding:24px;border-radius:22px;background:#142127}.pause h2{font-size:32px}.pause p{margin:10px 0;font-size:16px;color:#d5dfe3}.pause ul{margin:0 0 16px;padding:0;list-style:none;font-size:16px;line-height:1.55;color:#d5dfe3}.pause li b{font-weight:400;color:#ffcf3a}.pause>button{width:100%;margin-top:10px}
  .switches{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.switches button{min-height:48px;border:0;border-radius:12px;background:#24353d;color:#fff6e6;font-size:16px}.switches b{font-weight:400;color:#ffcf3a}.switches [aria-checked='false'] b{color:#a9b8be}
  @media(max-width:640px) and (orientation:portrait){.over[open]{flex-direction:column;gap:6px}.over img{height:min(42dvh,360px)}.tally{align-items:center;text-align:center}.tally h2{font-size:84px}}
  @media(max-height:480px){.title{gap:10px}.title h1{font-size:52px}.title h1 br{display:none}.title .go{min-height:50px}.modes button{min-height:56px;padding:6px}.over img{height:74dvh}.tally{gap:4px}.tally h2{font-size:64px}.pause{width:min(620px,calc(100% - 32px));padding:16px 22px}.pause ul{columns:2}}
  @keyframes say{0%{opacity:0;scale:.86}9%{opacity:1;scale:1.05}16%,80%{opacity:1;scale:1}100%{opacity:0}}@keyframes alarm{from{scale:1}to{scale:1.09}}@keyframes rise{from{opacity:0;translate:0 30px}}
  @media(prefers-reduced-motion:reduce){.banner,.banner.alarm,.over[open]{animation:none}}
</style>
