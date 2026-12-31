# Duck Crossing

Lead a duck across an endless city at night, pick up lost ducklings and bring them home to the nest. Launch from the arcade or `/duck`. Every run is a new city, in one of four weathers: rainy night, snowy night, misty dawn, or dusk after the rain.

- **Controls:** tap to hop forward, swipe to go any way; arrow keys, WASD or Space; Escape or P pauses.
- **Scoring:** a point for each new row. Each duckling adds 5 to the pot when found (a golden one 20) and 1 more for every row it follows. The pot is only banked when you reach a nest in a park; get caught first and it's lost.
- **The hawk:** the view never stops drifting forward. Fall off the back of it and the hawk takes you, after a cry, a circling shadow and a red glow.
- **Power-ups:** umbrella (takes one hit), whistle (stops the traffic), bread (calls nearby ducklings), wellies (walk on water).
- **Places:** Downtown, Roadworks, Night Market, Canal Street and Rush Hour, changing at each nest; burst hydrants and blackouts on the way.
- **Quiet streets** is for younger children: slower traffic, wider gaps, a slower hawk, and an umbrella to start. Best scores are kept per mode. Ducklings can't be hurt in either; they scatter if she's caught.

## Files

- `street.ts`: the city, row by row, from a seed. `reach` tracks which columns a duck can stand on, so every row can be crossed.
- `game.ts`: the rules, with no graphics, in fixed 1/120 s steps. Tuning lives here (`BEHIND`, `HOP`, the camera's `creep`).
- `render.ts`: instanced batches refilled each frame; the light map (every lamp and headlight painted into one small top-down texture that all materials read); the wet-ground mirror; rain and snow; ground pictures.
- `scene.ts`: draws the street, the family, the hawk and the weather (`MOODS`), and the keepsake picture. Slow frames first lower the resolution, then drop the reflections.
- `audio.ts`: all synthesised. `storage.ts`: best scores and the last mode.

In dev, `?seed=7&mood=snow` fixes a run and `window.duck` holds the scene (`duck.tick(1/60)` steps it).

## Models

Made in Blender by `scripts/duck/models.py`, ambient occlusion baked in:

    /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python scripts/duck/models.py -- static/duck/models-v2.bin

Once it has shipped, give a changed file a new name (`models-v2.bin`) and update `MODELS` in `scene.ts`; the service worker serves the old copy for one visit otherwise. The arcade card is a shot of the game itself.

Verify: `pnpm check`, `pnpm test`, `pnpm build`.

## Pads, trains and birds

- A lily pad holds her for `SINK` seconds (`game.ts`), rocking and bubbling first, then floats back up once she's off. Wellies keep it up.
- A crossing flashes and rings for `RAIL_WARNING` seconds (`street.ts`) before the train appears. The horn sounds 1.1 seconds before. The bell is re-struck from the crossing's state, so it's heard even when the crossing comes into view mid-warning.
- Birds are bodies with feathers laid over them by `plumage()` in `models.py`. Heads and wings are separate models on their own pivots, posed in `scene.ts` (`drawDuck`, `drawHen`, `drawChick`).
