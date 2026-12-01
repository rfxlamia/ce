import { Plate } from './Plate';
import type { Step } from '../lib/scenes';

interface Frame {
  step: Step;
  caption: string;
  label: string;
}

const FRAMES: readonly Frame[] = [
  { step: 'open', caption: 'Opened', label: 'Develop frame: the profile page when opened' },
  { step: 'typed', caption: 'Typed', label: 'Develop frame: a new display name typed into the field' },
  { step: 'saved', caption: 'Saved', label: 'Develop frame: the message "Profile saved" after Save' },
];

/** The three moments of the illustrative run, laid out as a contact sheet of prints. */
export function ContactSheet() {
  return (
    <figure className="contact-sheet">
      <div className="frames">
        {FRAMES.map((f) => (
          <div key={f.step} className="frame-item">
            <Plate step={f.step} label={f.label} resolution={280} />
            <span className="frame-caption">{f.caption}</span>
          </div>
        ))}
      </div>
      <figcaption>
        Frames drawn in code to illustrate the report below. Point at a frame, or tap it, to develop it.
      </figcaption>
    </figure>
  );
}
