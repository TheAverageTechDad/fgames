<script lang="ts">
	import confetti from 'canvas-confetti';
	import { fade } from 'svelte/transition';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { levelTransition } from '#lib/components/level-transition';
	import { modal } from '#lib/components/modal';
	import PlayHeader from '#lib/components/PlayHeader.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import RoundControl from '#lib/components/RoundControl.svelte';
	import WinCard from '#lib/components/WinCard.svelte';
	import { saveProgress, readHints, saveHints, type StoredWordsLevel } from '#lib/level-library';
	import { sound } from '#lib/sound';
	import { haptic } from '#lib/haptics';
	import { isWord } from './words';
	import { readStars, saveStars, goldWords, HINT_COST, BONUS_STARS, GOLD_STARS } from './stars';

	let { levels, initialLevelId = 1, difficulty = 'easy', onBack }: {
		levels: StoredWordsLevel[]; initialLevelId?: number; difficulty?: 'easy' | 'medium' | 'hard' | 'extra_hard'; onBack: () => void;
	} = $props();

	let currentLevelId = $state(1);
	$effect(() => { currentLevelId = initialLevelId; });
	const level = $derived(levels[Math.min(levels.length - 1, Math.max(0, currentLevelId - 1))]);

	let wheel = $state<string[]>([]);      // the letters as they sit round the wheel
	let picked = $state<number[]>([]);     // wheel positions in the order they were traced
	let found = $state<string[]>([]);      // words already on the board
	let shown = $state<string[]>([]);      // single letters a hint has given away, as "row,col"
	let bonus = $state<string[]>([]);       // words that were real but had no home on the board
	let guesses = $state(0), hints = $state(3), shake = $state(false), aside = $state(''), wrong = $state(false);
	// The message sits over the bottom of the board, so it clears itself rather than waiting for the next touch.
	$effect(() => { if (!aside) return; const t = setTimeout(() => aside = '', 2000); return () => clearTimeout(t); });
	let stars = $state(0), earned = $state(0);
	// What a word means, for the card a child gets by tapping a word they have found. The meanings are a chunk of
	// their own, fetched once the game is open so they never hold up the first board.
	let meaning = $state<((word: string) => string) | null>(null);
	let defining = $state<string[]>([]);
	$effect(() => { void import('./definitions').then(m => meaning = m.meaning); });
	const word = $derived(picked.map(i => wheel[i]).join(''));
	const won = $derived(!!level && found.length === level.slots.length);

	// Every letter on the board, by cell, with the word it belongs to. A cell shows its letter once that word is found
	// (or a hint has pointed at it).
	const cells = $derived.by(() => {
		const map = new Map<string, { letter: string; words: string[] }>();
		for (const slot of level?.slots ?? []) {
			for (let i = 0; i < slot.word.length; i++) {
				const key = `${slot.dir === 'V' ? slot.row + i : slot.row},${slot.dir === 'H' ? slot.col + i : slot.col}`;
				const cell = map.get(key) ?? { letter: slot.word[i], words: [] };
				cell.words.push(slot.word);
				map.set(key, cell);
			}
		}
		return [...map].map(([key, cell]) => { const [row, col] = key.split(',').map(Number); return { key, row, col, ...cell }; });
	});
	const open = $derived(level ? level.slots.filter(s => !found.includes(s.word)) : []);
	// The hard words on this board, shown in gold and worth more.
	const gold = $derived(goldWords(level?.slots.map(s => s.word) ?? []));

	function reset() { picked = []; found = []; shown = []; bonus = []; defining = []; guesses = 0; earned = 0; aside = ''; wheel = [...(level?.letters ?? '')]; }
	$effect(() => { if (level) reset(); });
	$effect(() => { hints = readHints('words'); stars = readStars(); });
	function award(n: number) { earned += n; stars += n; saveStars(stars); }

	// Tracing: a finger dragged across the wheel picks up each letter it touches, and backing onto the letter before
	// drops the last one. A letter already picked up cannot be used twice. Letters can also be tapped one at a time —
	// the word then goes in by itself the moment it is one the board wants.
	let tracing = $state(false), dragged = false, tapping = false, pointer = $state<{ x: number; y: number } | null>(null);
	let wheelEl = $state<HTMLDivElement | null>(null);

	function letterAt(x: number, y: number) {
		const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-slot]');
		return el ? Number(el.dataset.slot) : -1;
	}
	function take(i: number) {
		if (i < 0) return;
		if (picked.length > 1 && i === picked[picked.length - 2]) { picked = picked.slice(0, -1); sound.playTap(); return; }
		if (picked.includes(i)) return;
		picked = [...picked, i];
		sound.playHaptic('tick');
	}
	function startTrace(e: PointerEvent) {
		if (won) return;
		tracing = true; dragged = false; aside = '';
		if (!tapping) picked = [];
		try { wheelEl?.setPointerCapture(e.pointerId); } catch { /* a finger lifted mid-event has nothing to capture */ }
		pointer = { x: e.clientX, y: e.clientY };
		const letter = letterAt(e.clientX, e.clientY);
		// Pressing the bare middle of the wheel puts tapped letters back, which is how a tapped word is undone.
		if (letter < 0 && picked.length) { picked = []; tapping = false; sound.playTap(); }
		take(letter);
	}
	function moveTrace(e: PointerEvent) {
		if (!tracing) return;
		dragged = true;
		pointer = { x: e.clientX, y: e.clientY };
		take(letterAt(e.clientX, e.clientY));
	}
	function endTrace() {
		if (!tracing) return;
		tracing = false; pointer = null;
		if (dragged) { tapping = false; submit(); }
		else { tapping = true; if (open.some(s => s.word === word)) submit(); }
	}
	// A keyboard press on a letter arrives as a click with no pointer behind it (detail 0), so it is the one click
	// worth acting on; a tap has already been handled above.
	function pressLetter(e: MouseEvent, i: number) {
		if (won || e.detail !== 0) return;
		take(i);
		if (open.some(s => s.word === word)) submit();
	}

	function submit() {
		const guess = word;
		picked = []; tapping = false;
		if (guess.length < 3) return;
		guesses++;
		if (open.some(s => s.word === guess)) {
			found = [...found, guess];
			if (gold.has(guess)) { award(GOLD_STARS); aside = `Golden word! +${GOLD_STARS} stars`; sound.playGold(); }
			else { aside = ''; sound.playBoltComplete(); haptic('land'); }
			if (found.length === level.slots.length) finish();
			return;
		}
		if (found.includes(guess)) { aside = 'Found that one already'; return; }
		// A real word the board has no room for earns a star instead — once each.
		if (isWord(guess)) {
			if (bonus.includes(guess)) { aside = `${guess.toUpperCase()} already earned its star`; sound.playTap(); return; }
			bonus = [...bonus, guess]; award(BONUS_STARS);
			aside = `${guess.toUpperCase()} isn't on the board — +${BONUS_STARS} star`;
			sound.playStar(); return;
		}
		aside = `${guess.toUpperCase()} isn't a word`;
		sound.playError();
		shake = true; wrong = true;
		setTimeout(() => { shake = false; wrong = false; }, 700);
	}
	function finish() {
		sound.playVictory();
		saveProgress('words', difficulty, currentLevelId + 1);
		if (!matchMedia('(prefers-reduced-motion: reduce)').matches) confetti({ particleCount: 70, spread: 70, origin: { y: .6 } });
	}

	function shuffle() {
		if (won) return;
		sound.playTap();
		// Fisher-Yates, re-rolled until something actually moved, so a tap always looks like it did something.
		for (let tries = 0; tries < 8; tries++) {
			const next = [...wheel];
			for (let i = next.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [next[i], next[j]] = [next[j], next[i]]; }
			if (next.some((c, i) => c !== wheel[i])) { wheel = next; break; }
		}
		picked = [];
	}
	// Three hints a level are free; after that a hint costs stars, which is what the stars are for.
	const canHint = $derived(hints > 0 || stars >= HINT_COST);
	function hint() {
		if (won || !canHint) { sound.playError(); return; }
		const hidden = cells.filter(c => !c.words.some(w => found.includes(w)) && !shown.includes(c.key));
		if (!hidden.length) { sound.playError(); return; }
		shown = [...shown, hidden[Math.floor(Math.random() * hidden.length)].key];
		if (hints > 0) { hints--; saveHints('words', hints); sound.playTap(); }
		else { stars -= HINT_COST; saveStars(stars); sound.playStar(); }
		guesses++;
	}
	function restart() { sound.playTap(); reset(); }
	function nextLevel() {
		sound.playTap();
		if (currentLevelId >= levels.length) { onBack(); return; }
		currentLevelId++;
		void goto(`/words/play?difficulty=${difficulty}&stage=${currentLevelId}`, { replace: true, reset: false, state: page.state });
	}

	// Where each letter sits on the wheel, as a percentage, and the trace drawn through the ones picked up.
	const spots = $derived(wheel.map((_, i) => {
		const a = (i / wheel.length) * 2 * Math.PI - Math.PI / 2;
		return { x: 50 + Math.cos(a) * 34, y: 50 + Math.sin(a) * 34 };
	}));
	const trace = $derived.by(() => {
		if (!picked.length || !wheelEl) return '';
		const box = wheelEl.getBoundingClientRect();
		const pts = picked.map(i => `${spots[i].x},${spots[i].y}`);
		if (pointer && tracing) pts.push(`${((pointer.x - box.left) / box.width) * 100},${((pointer.y - box.top) / box.height) * 100}`);
		return pts.join(' ');
	});
</script>

<div class="game-screen words-screen">
	<PlayHeader level={currentLevelId} {difficulty} {onBack} onRestart={restart}/>

	<main class="words-field" use:levelTransition={currentLevelId}>
		<div class="word-grid" style={`--cols:${level?.cols ?? 1};--rows:${level?.rows ?? 1}`} aria-label={`${found.length} of ${level?.slots.length} words found`}>
			{#each cells as cell (cell.key)}
				{@const open_ = !cell.words.some(w => found.includes(w))}
				{@const isGold = cell.words.some(w => gold.has(w))}
				{@const here = cell.words.filter(w => found.includes(w))}
				<button class="cell" class:filled={!open_} class:gold={isGold && !open_} class:gold-open={isGold && open_}
					class:hinted={open_ && shown.includes(cell.key)} style:grid-area={`${cell.row + 1}/${cell.col + 1}`}
					disabled={open_} onclick={() => { defining = here; sound.playTap(); }}
					aria-label={here.length ? `${here.join(' and ')} — what does it mean?` : 'Empty square'}>
					{#if !open_ || shown.includes(cell.key)}<span>{cell.letter.toUpperCase()}</span>{/if}
				</button>
			{/each}
		</div>
		{#if aside}<p class="field-tip" class:bad={wrong} aria-live="polite" transition:fade={{ duration: 250 }}>{aside}</p>{/if}
	</main>

	<div class="wheel-area">
		<!-- Tapped letters need a way in: the word itself is the button. Pressing the bare middle of the wheel clears it. -->
		{#if word}<button class="traced" onclick={submit} aria-label={`Try ${word.toUpperCase()}`}>{word.toUpperCase()}</button>{/if}
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div class="wheel" class:shake bind:this={wheelEl} onpointerdown={startTrace} onpointermove={moveTrace} onpointerup={endTrace} onpointercancel={endTrace} onlostpointercapture={endTrace}>
			{#if trace}<svg class="trace" viewBox="0 0 100 100" aria-hidden="true"><polyline points={trace}/></svg>{/if}
			{#each wheel as letter, i (i)}
				<button class="wheel-letter" class:on={picked.includes(i)} data-slot={i} style:left={`${spots[i].x}%`} style:top={`${spots[i].y}%`}
					onclick={e => pressLetter(e, i)} aria-label={`Letter ${letter.toUpperCase()}`}>{letter.toUpperCase()}</button>
			{/each}
		</div>
	</div>

	<footer class="play-controls">
		<RoundControl icon="shuffle" label="Mix" disabled={won} ariaLabel="Mix the letters up" onclick={shuffle}/>
		<p class="star-count" aria-label={`${stars} stars saved`}><Icon name="star" size={16}/>{stars}</p>
		<RoundControl icon="lightbulb" label={hints > 0 ? 'Hint' : `${HINT_COST} stars`} skin="grape" badge={hints || undefined} disabled={won || !canHint}
			ariaLabel={hints > 0 ? `Show a letter, ${hints} left` : `Show a letter for ${HINT_COST} stars, ${stars} saved`} onclick={hint}/>
	</footer>

	<!-- Tapping a word you have found says what it means, which is half the point of a word game. -->
	{#if defining.length}
		<div class="modal-overlay" role="presentation">
			<div use:modal={() => defining = []} class="toy-card modal-card meaning-card" role="dialog" aria-modal="true" aria-label="What the word means" tabindex="-1">
				{#each defining as entry (entry)}
					<h2>{entry.toUpperCase()}</h2>
					<p>{meaning?.(entry) || 'A word on this board.'}</p>
				{/each}
				<button class="toy-button coral" onclick={() => { defining = []; sound.playTap(); }}>Got it</button>
			</div>
		</div>
	{/if}

	{#if won}<WinCard moves={guesses} best={level.slots.length} noun="guesses" extra={earned ? `+${earned} ${earned === 1 ? 'star' : 'stars'}` : ''}
		last={currentLevelId === levels.length} onNext={nextLevel} onReplay={restart}/>{/if}
</div>

<style>
	.words-screen{background:#e9e2ff;touch-action:none}
	.star-count{display:flex;align-items:center;align-self:center;gap:4px;margin:0;padding:2px 10px 2px 7px;
		border:2px solid var(--ink);border-radius:99px;background:linear-gradient(#ffd56b,#f5a623);
		font-family:'Luckiest Guy',cursive;font-size:15px;color:var(--ink)}
	.words-screen :global(.field-tip.bad){color:#a3261f}
	/* The board is sized from the space it has: whichever of width, height or 54px gives the smaller square cell. */
	.words-field{flex:1;min-height:0;display:flex;align-items:center;justify-content:center;padding:4px 16px;position:relative;container-type:size}
	.word-grid{--cell:min(calc((100cqw - (var(--cols) - 1) * 5px) / var(--cols)),calc((100cqh - (var(--rows) - 1) * 5px) / var(--rows)),var(--cap,54px));
		display:grid;grid-template-columns:repeat(var(--cols),var(--cell));grid-template-rows:repeat(var(--rows),var(--cell));gap:5px}
	.cell{display:grid;place-items:center;padding:0;border:3px solid var(--ink);border-radius:11px;background:var(--cream);box-shadow:0 3px 0 #241b3a26;
		font-family:'Luckiest Guy',cursive;font-size:calc(var(--cell) * .56);line-height:1;color:var(--ink)}
	.cell:disabled{cursor:default}
	.meaning-card{gap:14px;align-items:center;text-align:center;animation:win-enter 280ms cubic-bezier(.22,1,.36,1)}
	.meaning-card h2{margin:0;font-size:28px;letter-spacing:.04em}
	.meaning-card p{margin:0;font-size:17px;line-height:1.35;color:var(--ink-soft)}
	.meaning-card .toy-button{width:100%}
	.cell.filled{background:linear-gradient(var(--mint-top),var(--mint-bottom));box-shadow:0 3px 0 var(--mint-lip);animation:cell-in 300ms cubic-bezier(.22,1,.36,1)}
	.cell.hinted span{color:var(--ink-soft);opacity:.6}
	/* The hard words: a touch of gold while they wait, properly gold once they land. */
	.cell.gold-open{background:#fff6de;border-color:#a8781a}
	.cell.gold{background:linear-gradient(#ffd56b,#f5a623);box-shadow:0 3px 0 #a8781a;animation:cell-in 300ms cubic-bezier(.22,1,.36,1)}
	.cell span{display:block;padding-top:.12em}
	@keyframes cell-in{0%{transform:scale(.6) rotate(-8deg)}60%{transform:scale(1.12)}100%{transform:scale(1)}}

	.wheel-area{flex-shrink:0;display:flex;flex-direction:column;align-items:center;gap:6px;padding:2px 0 0;position:relative}
	.traced{position:absolute;top:-16px;padding:4px 16px;border:3px solid var(--ink);border-radius:99px;background:var(--cream);
		font-family:'Luckiest Guy',cursive;font-size:22px;letter-spacing:.06em;z-index:2}
	.wheel{position:relative;container-type:inline-size;width:min(66vw,250px);aspect-ratio:1;border-radius:50%;border:3px solid var(--ink);
		background:radial-gradient(circle at 50% 30%,#fffdf7,var(--cream-bottom));box-shadow:0 5px 0 var(--ink);touch-action:none}
	.trace{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
	.trace polyline{fill:none;stroke:var(--grape-bottom);stroke-width:3.2;stroke-linecap:round;stroke-linejoin:round;opacity:.85}
	.wheel-letter{position:absolute;translate:-50% -50%;width:21%;aspect-ratio:1;display:grid;place-items:center;padding:0;
		border:3px solid var(--ink);border-radius:50%;background:var(--cream);color:var(--ink);
		font-family:'Luckiest Guy',cursive;font-size:12cqw;line-height:1;transition:background 120ms,scale 120ms}
	.wheel-letter.on{background:linear-gradient(var(--grape-top),var(--grape-bottom));color:var(--cream);scale:1.12}
	.wheel.shake{animation:wheel-shake 400ms ease-out}
	@keyframes wheel-shake{20%,60%{transform:translateX(-7px) rotate(-1.5deg)}40%,80%{transform:translateX(7px) rotate(1.5deg)}}

	@media(max-height:700px){.wheel{width:min(54vw,200px)}.traced{font-size:19px}}
	@media(min-width:600px) and (min-height:601px){
		.words-field{--cap:92px}.wheel{width:min(56vw,40dvh,440px)}.traced{font-size:34px;top:-28px}
		.star-count{font-size:22px;padding:4px 16px 4px 12px}.meaning-card h2{font-size:38px}
	}
	/* Sideways: board and wheel go side by side, with the wheel's controls under it, so neither gets squashed. */
	@media (orientation:landscape){
		.words-screen{grid-template:minmax(0,1fr) auto/var(--rail) minmax(0,1fr) auto}
		.words-screen :global(.play-header){grid-row:1 / -1}
		.words-field{grid-area:1/2/-1/3}
		.wheel-area{grid-area:1/3;justify-content:center;padding:18px max(18px,env(safe-area-inset-right)) 0 12px}
		.wheel{width:min(34vw,46dvh,440px)}
		.words-screen :global(.play-controls){grid-area:2/3;flex-direction:row;justify-content:space-between;align-items:flex-end;padding-inline:18px max(24px,env(safe-area-inset-right))}
	}
</style>
