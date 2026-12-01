import { Plate } from './Plate';
import type { Step } from '../lib/scenes';

interface Tile {
  scene: Step;
  name: 'EVIDENCED' | 'UNSUPPORTED' | 'SKIPPED';
  note: string;
  large: boolean;
}

const TILES: readonly Tile[] = [
  { scene: 'saved', name: 'EVIDENCED', note: 'Runtime Evidence was collected.', large: true },
  { scene: 'unsupported', name: 'UNSUPPORTED', note: 'Evidence needed, capability missing.', large: false },
  { scene: 'skipped', name: 'SKIPPED', note: 'Existing Checks already cover it.', large: false },
];

/** One printed frame for each outcome. Each rests as a dither print and develops on hover or focus. */
export function OutcomeTiles() {
  return (
    <figure className="outcome-tiles">
      <div className="tiles">
        {TILES.map((t) => (
          <div key={t.name} className={t.large ? 'tile tile-large' : 'tile'}>
            <Plate
              step={t.scene}
              label={`${t.name}: ${t.note} Illustrative picture.`}
              resolution={t.large ? 640 : 320}
              cell={t.large ? 5 : 3}
            />
            <span className="tile-tag" aria-hidden="true">
              {t.name}
            </span>
            <span className="tile-note" aria-hidden="true">
              {t.note}
            </span>
          </div>
        ))}
      </div>
      <figcaption>
        Three outcomes, printed. Point at one, or tap it, to develop it. Pictures are illustrative and drawn
        in code.
      </figcaption>
    </figure>
  );
}
