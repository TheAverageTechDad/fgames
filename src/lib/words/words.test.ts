import { describe, expect, it } from 'vitest';
import { getWordsLevel, type Difficulty, type WordsLevel } from './generator';
import easy from '../../../static/levels/words/easy.json';
import extraHard from '../../../static/levels/words/extra_hard.json';
import hard from '../../../static/levels/words/hard.json';
import medium from '../../../static/levels/words/medium.json';
import { meaning } from './definitions';
import { isWord, tally, WORDS } from './words';

const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard', 'extra_hard'];
// Everything the generator can hand out, so a bad board cannot slip through on a seed nobody looked at.
const sample = (difficulty: Difficulty) => {
	const levels: WordsLevel[] = [];
	for (let seed = 1; levels.length < 100 && seed < 20000; seed++) { const level = getWordsLevel(seed, difficulty); if (level) levels.push(level); }
	return levels;
};

/** The letters the board actually holds, and the words you can read across and down it. */
function readBoard(level: WordsLevel) {
	const cells = new Map<string, string>();
	for (const slot of level.slots)
		for (let i = 0; i < slot.word.length; i++)
			cells.set(`${slot.dir === 'V' ? slot.row + i : slot.row},${slot.dir === 'H' ? slot.col + i : slot.col}`, slot.word[i]);
	const runs: string[] = [];
	for (const [dir, outer, inner] of [['H', level.rows, level.cols], ['V', level.cols, level.rows]] as const) {
		for (let a = 0; a < outer; a++) {
			let run = '';
			for (let b = 0; b <= inner; b++) {
				const letter = cells.get(dir === 'H' ? `${a},${b}` : `${b},${a}`);
				if (letter) run += letter;
				else { if (run.length > 1) runs.push(run); run = ''; }
			}
		}
	}
	return { cells, runs };
}

describe('Word Wheel levels', () => {
	for (const difficulty of DIFFICULTIES) {
		const levels = sample(difficulty);

		it(`${difficulty}: has a hundred boards`, () => expect(levels).toHaveLength(100));

		it(`${difficulty}: every word is spellable from the wheel, and the longest uses every letter`, () => {
			for (const level of levels) {
				const have = tally(level.letters);
				for (const { word } of level.slots) {
					const need = tally(word);
					for (const letter of Object.keys(need)) expect(need[letter], `${word} from ${level.letters}`).toBeLessThanOrEqual(have[letter] ?? 0);
				}
				const longest = level.slots.reduce((a, b) => (b.word.length > a.word.length ? b : a)).word;
				expect([...longest].sort().join(''), level.letters).toBe([...level.letters].sort().join(''));
			}
		});

		it(`${difficulty}: the board reads as real words in both directions`, () => {
			const placed = (level: WordsLevel) => new Set(level.slots.map(s => s.word));
			for (const level of levels) {
				const { runs } = readBoard(level);
				// No run of letters that is not one of the words put there on purpose — and no word there twice.
				for (const run of runs) expect(placed(level).has(run), `${run} in ${level.letters}`).toBe(true);
				expect(new Set(level.slots.map(s => s.word)).size).toBe(level.slots.length);
				for (const { word } of level.slots) expect(WORDS.has(word) || word.length > 5).toBe(true);
			}
		});

		it(`${difficulty}: boards stay inside their stated size`, () => {
			for (const level of levels) {
				for (const slot of level.slots) {
					expect(slot.row).toBeGreaterThanOrEqual(0);
					expect(slot.col).toBeGreaterThanOrEqual(0);
					expect(slot.dir === 'V' ? slot.row + slot.word.length : slot.row + 1).toBeLessThanOrEqual(level.rows);
					expect(slot.dir === 'H' ? slot.col + slot.word.length : slot.col + 1).toBeLessThanOrEqual(level.cols);
				}
			}
		});
	}

	it('gives the same board for the same seed', () => {
		expect(getWordsLevel(7, 'hard')).toEqual(getWordsLevel(7, 'hard'));
	});

	it('has a meaning for every word a shipped board holds', () => {
		for (const shipped of [easy, medium, hard, extraHard])
			for (const level of shipped) for (const { word } of level.slots) expect(meaning(word), word).not.toBe('');
	});

	it('keeps anything unkind out of the game', () => {
		const banned = ['ass', 'tit', 'fag', 'cock', 'dick', 'piss', 'shit', 'crap', 'damn', 'gun', 'kill', 'dead', 'wine', 'beer', 'hate', 'liar', 'brat'];
		// Not on a board, and not worth a star either.
		for (const word of banned) expect(WORDS.has(word) || isWord(word), word).toBe(false);
	});
});
