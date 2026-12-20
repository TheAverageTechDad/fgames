/** Stars earned in Word Wheel: one for a word that is not on the board, three for a golden one. They are kept on
 *  the device, shared across every difficulty, and spent on hints once the three free ones are gone. */
const KEY = 'fgames_words_stars';
export const HINT_COST = 5;
export const BONUS_STARS = 1;
export const GOLD_STARS = 3;

export function readStars() {
	try { return Math.max(0, Math.min(9999, Number(localStorage.getItem(KEY)) || 0)); } catch { return 0; }
}
export function saveStars(count: number) {
	try { localStorage.setItem(KEY, String(Math.max(0, Math.min(9999, Math.round(count))))); } catch { /* private mode: lasts this visit */ }
}

/** The hard words on a board, shown in gold and worth three stars: anything five letters or longer, and on a board
 *  of short words the longest one, so every board has something to aim for. */
export function goldWords(words: string[]) {
	const long = words.filter(w => w.length >= 5);
	if (long.length) return new Set(long);
	const most = Math.max(...words.map(w => w.length));
	return new Set(words.filter(w => w.length === most));
}
