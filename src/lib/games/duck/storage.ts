import type { Mode } from './game';

const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode: it just isn't kept */ } };
export const bestScore = (mode: Mode) => { const n = Number(read(`duck:best:${mode}`)); return Number.isSafeInteger(n) && n > 0 ? n : 0; };
export const saveBest = (mode: Mode, points: number) => { if (points <= bestScore(mode)) return false; write(`duck:best:${mode}`, String(points)); return true; };
export const savedMode = (): Mode => (read('duck:mode') === 'gentle' ? 'gentle' : 'city');
export const saveMode = (mode: Mode) => write('duck:mode', mode);
