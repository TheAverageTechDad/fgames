# Word Wheel

A letter wheel and a crossword. Swipe across the letters to spell a word; every word on the board has to
be found to finish the level. Letters can also be tapped one at a time, and a tapped word goes in by
itself the moment it is one the board wants, which is also how the game works from a keyboard.

- `words.ts` — the word list. `BOARD` holds every three- to five-letter word a board may use, so what a
  young reader meets stays short. `KEY6` and `KEY7` are the longer key words for hard and extra hard;
  four- and five-letter keys come straight out of `BOARD`. Hand-picked, then checked word by word against
  the system dictionary.
- `generator.ts` — one puzzle per seed. The key word's letters become the wheel, a few words that can be
  spelled from them become the board, and `layOut` packs them as a crossword, keeping the placement that
  leaves the board smallest. Crossword rules mean no run of letters ever appears that is not a word put
  there on purpose (`words.test.ts` checks every board the game ships).
- `WordsGame.svelte` — the play screen. It uses the arcade's shared `PlayHeader`, `RoundControl` and
  `WinCard`, so it looks and behaves like Nuts & Bolts and Escape.

Levels are generated ahead of time into `static/levels/words/<difficulty>.json` by `pnpm levels`, a
hundred per difficulty, shortest boards first.

| Difficulty | Letters | Words |
| --- | --- | --- |
| Easy | 4 | 3 |
| Medium | 5 | 5 |
| Hard | 6 | 7 |
| Extra hard | 7 | 9 |
