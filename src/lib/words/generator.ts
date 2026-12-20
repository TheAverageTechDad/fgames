import { createPRNG } from '../utils/prng.ts';
import { KEYS, subWords } from './words.ts';

export type Difficulty = 'easy' | 'medium' | 'hard' | 'extra_hard';
/** One word on the board: where it starts and which way it runs. */
export type Slot = { word: string; row: number; col: number; dir: 'H' | 'V' };
export type WordsLevel = { id: number; name: string; letters: string; slots: Slot[]; rows: number; cols: number };

// Letters in the wheel, words on the board, and how wide the board may grow. The key word uses every letter, so the
// wheel is always worth one long word.
const SHAPE: Record<Difficulty, { letters: 4 | 5 | 6 | 7; words: number; span: number }> = {
	easy: { letters: 4, words: 3, span: 6 },
	medium: { letters: 5, words: 5, span: 7 },
	hard: { letters: 6, words: 7, span: 8 },
	extra_hard: { letters: 7, words: 9, span: 9 }
};

type Cells = Map<string, string>;
const at = (row: number, col: number) => `${row},${col}`;
const step = (dir: 'H' | 'V', row: number, col: number, i: number) => (dir === 'H' ? [row, col + i] : [row + i, col]) as [number, number];

// Crossword rules: a word may cross letters it matches, but every cell it newly fills must have empty neighbours to
// either side, and both ends must be clear. That way no accidental second word appears alongside it.
function fits(cells: Cells, word: string, row: number, col: number, dir: 'H' | 'V') {
	let crossings = 0;
	const [br, bc] = step(dir, row, col, -1), [ar, ac] = step(dir, row, col, word.length);
	if (cells.has(at(br, bc)) || cells.has(at(ar, ac))) return 0;
	for (let i = 0; i < word.length; i++) {
		const [r, c] = step(dir, row, col, i), here = cells.get(at(r, c));
		if (here) { if (here !== word[i]) return 0; crossings++; continue; }
		const side = dir === 'H' ? [[r - 1, c], [r + 1, c]] : [[r, c - 1], [r, c + 1]];
		if (side.some(([sr, sc]) => cells.has(at(sr, sc)))) return 0;
	}
	// A word laid entirely over letters already there adds nothing.
	return crossings > 0 && crossings < word.length ? crossings : 0;
}

/** Lay the words out as a crossword, longest first, each one crossing what is already down. Words that will not fit
 *  are left out, so the caller checks how many made it. The placement that keeps the board smallest wins. */
function layOut(words: string[], span: number) {
	const order = [...words].sort((a, b) => b.length - a.length);
	const cells: Cells = new Map(), slots: Slot[] = [];
	const put = (slot: Slot) => { slots.push(slot); for (let i = 0; i < slot.word.length; i++) { const [r, c] = step(slot.dir, slot.row, slot.col, i); cells.set(at(r, c), slot.word[i]); } };
	put({ word: order[0], row: 0, col: 0, dir: 'H' });
	for (const word of order.slice(1)) {
		let best: Slot | null = null, bestArea = Infinity;
		for (const slot of slots) {
			const dir = slot.dir === 'H' ? 'V' : 'H';
			for (let i = 0; i < slot.word.length; i++) {
				const [cr, cc] = step(slot.dir, slot.row, slot.col, i);
				for (let j = 0; j < word.length; j++) {
					if (word[j] !== slot.word[i]) continue;
					const [row, col] = step(dir, cr, cc, -j);
					if (!fits(cells, word, row, col, dir)) continue;
					const rows = [...cells.keys()].map(k => Number(k.split(',')[0])).concat(row, dir === 'V' ? row + word.length - 1 : row);
					const cols = [...cells.keys()].map(k => Number(k.split(',')[1])).concat(col, dir === 'H' ? col + word.length - 1 : col);
					const h = Math.max(...rows) - Math.min(...rows) + 1, w = Math.max(...cols) - Math.min(...cols) + 1;
					if (h > span || w > span) continue;
					if (h * w < bestArea) { bestArea = h * w; best = { word, row, col, dir }; }
				}
			}
		}
		if (best) put(best);
	}
	// Slide the board up against the top-left corner.
	const rows = slots.flatMap(s => [s.row, s.dir === 'V' ? s.row + s.word.length - 1 : s.row]);
	const cols = slots.flatMap(s => [s.col, s.dir === 'H' ? s.col + s.word.length - 1 : s.col]);
	const top = Math.min(...rows), left = Math.min(...cols);
	return {
		slots: slots.map(s => ({ ...s, row: s.row - top, col: s.col - left })),
		rows: Math.max(...rows) - top + 1,
		cols: Math.max(...cols) - left + 1
	};
}

/** The puzzle for one seed, or null when that key word does not make enough words to fill a board. */
export function getWordsLevel(seed: number, difficulty: Difficulty): WordsLevel | null {
	const { letters, words, span } = SHAPE[difficulty];
	const keys = KEYS[letters], key = keys[(seed - 1) % keys.length];
	const rng = createPRNG(seed * 7919 + letters);
	const pool = subWords(key).filter(w => w !== key);
	if (pool.length < words - 1) return null;
	// The key word always, then a handful of the rest at random, which gives a natural mix of short and long.
	const picked = [key, ...rng.shuffle(pool).slice(0, words - 1)];
	const board = layOut(picked, span);
	if (board.slots.length < words || !board.slots.some(s => s.word === key)) return null;
	return { id: seed, name: `Level ${seed}`, letters: rng.shuffle([...key]).join(''), ...board };
}
