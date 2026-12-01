// The pictures on the page are drawn in code. Three moments of an example profile page, the Subject
// of the illustrative report, and one picture for each of the outcomes SKIPPED and UNSUPPORTED.
// None of them is a screenshot of a real run. Shapes are large and heavily outlined on purpose:
// they are printed as coarse dither, and fine detail would not survive it.

export type Step = 'open' | 'typed' | 'saved' | 'unsupported' | 'skipped';

export const SCENE_WIDTH = 800;
export const SCENE_HEIGHT = 500;

const NAME_BEFORE = 'Sam Rivera';
const NAME_AFTER = 'Sam Rivera-Okafor';
const OUTLINE = '#10161f';

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fillStroke(ctx: CanvasRenderingContext2D, fill: string, line = OUTLINE, width = 5): void {
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = line;
  ctx.lineWidth = width;
  ctx.stroke();
}

function backdrop(ctx: CanvasRenderingContext2D, top: string, bottom: string): void {
  const g = ctx.createLinearGradient(0, 0, 0, SCENE_HEIGHT);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SCENE_WIDTH, SCENE_HEIGHT);
}

function tick(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string, width: number): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(x - size, y);
  ctx.lineTo(x - size * 0.3, y + size * 0.7);
  ctx.lineTo(x + size, y - size * 0.8);
  ctx.stroke();
}

export function drawScene(ctx: CanvasRenderingContext2D, width: number, step: Step, family: string): void {
  const sans = `"${family}", ui-sans-serif, system-ui, sans-serif`;
  ctx.save();
  ctx.scale(width / SCENE_WIDTH, width / SCENE_WIDTH);
  ctx.textBaseline = 'alphabetic';
  if (step === 'skipped') drawSkipped(ctx, sans);
  else if (step === 'unsupported') drawUnsupported(ctx, sans);
  else drawProfile(ctx, step, sans);
  ctx.restore();
}

function drawProfile(ctx: CanvasRenderingContext2D, step: Step, sans: string): void {
  backdrop(ctx, '#7f8ea3', '#dde4ee');

  // Browser bar.
  ctx.fillStyle = '#46546a';
  ctx.fillRect(0, 0, SCENE_WIDTH, 60);
  ctx.fillStyle = '#e9edf3';
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.arc(34 + i * 32, 30, 9, 0, Math.PI * 2);
    ctx.fill();
  }
  roundRect(ctx, 150, 14, 500, 32, 16);
  ctx.fillStyle = '#e9edf3';
  ctx.fill();

  // The card.
  roundRect(ctx, 90, 92, 620, 372, 22);
  fillStroke(ctx, '#ffffff');

  ctx.fillStyle = OUTLINE;
  ctx.font = `700 54px ${sans}`;
  ctx.fillText('Profile', 130, 172);
  ctx.font = `700 24px ${sans}`;
  ctx.fillText('Display name', 130, 220);

  // The input.
  const focused = step === 'typed';
  roundRect(ctx, 130, 236, 540, 68, 12);
  fillStroke(ctx, '#eef2f7', focused ? '#1f5fe0' : OUTLINE, focused ? 8 : 5);
  ctx.fillStyle = OUTLINE;
  ctx.font = `700 34px ${sans}`;
  const value = step === 'open' ? NAME_BEFORE : NAME_AFTER;
  ctx.fillText(value, 152, 282);
  if (focused) ctx.fillRect(152 + ctx.measureText(value).width + 4, 252, 4, 38);

  // The Save button.
  roundRect(ctx, 130, 336, 180, 70, 14);
  fillStroke(ctx, step === 'saved' ? '#10357e' : '#1f5fe0');
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 32px ${sans}`;
  ctx.fillText('Save', 178, 383);

  // The message the Claim is about.
  if (step === 'saved') {
    roundRect(ctx, 336, 336, 334, 70, 14);
    fillStroke(ctx, '#7fd49d');
    tick(ctx, 376, 372, 16, OUTLINE, 8);
    ctx.fillStyle = OUTLINE;
    ctx.font = `700 28px ${sans}`;
    ctx.fillText('Profile saved', 410, 382);
  }
}

/** SKIPPED: a Change to a document, with every existing Check already green. */
function drawSkipped(ctx: CanvasRenderingContext2D, sans: string): void {
  backdrop(ctx, '#aab7c8', '#e3e9f1');

  roundRect(ctx, 70, 44, 660, 412, 22);
  fillStroke(ctx, '#ffffff');

  ctx.fillStyle = OUTLINE;
  ctx.font = `700 46px ${sans}`;
  ctx.fillText('README.md', 112, 118);
  roundRect(ctx, 520, 78, 88, 52, 10);
  fillStroke(ctx, '#7fd49d', OUTLINE, 4);
  roundRect(ctx, 622, 78, 88, 52, 10);
  fillStroke(ctx, '#f0a29a', OUTLINE, 4);
  ctx.fillStyle = OUTLINE;
  ctx.font = `700 28px ${sans}`;
  ctx.fillText('+2', 543, 116);
  ctx.fillText('\u22121', 645, 116);

  // The existing Checks, all passing.
  ['Build', 'Unit tests', 'Integration'].forEach((label, i) => {
    const y = 214 + i * 88;
    roundRect(ctx, 112, y - 36, 576, 72, 14);
    fillStroke(ctx, '#f1f4f8', OUTLINE, 4);
    ctx.beginPath();
    ctx.arc(160, y, 24, 0, Math.PI * 2);
    fillStroke(ctx, '#1f8a4c', OUTLINE, 4);
    tick(ctx, 160, y + 1, 11, '#ffffff', 7);
    ctx.fillStyle = OUTLINE;
    ctx.font = `700 30px ${sans}`;
    ctx.fillText(label, 208, y + 11);
  });
}

/** UNSUPPORTED: Evidence is needed, but the Subject is a native app and no capability can observe it. */
function drawUnsupported(ctx: CanvasRenderingContext2D, sans: string): void {
  backdrop(ctx, '#e4c98d', '#f4e8cc');

  // The phone, struck through with hatching.
  roundRect(ctx, 60, 24, 270, 452, 40);
  fillStroke(ctx, '#2a2f3a');
  roundRect(ctx, 80, 56, 230, 388, 22);
  fillStroke(ctx, '#f7f1e4', OUTLINE, 4);
  ctx.save();
  roundRect(ctx, 80, 56, 230, 388, 22);
  ctx.clip();
  ctx.fillStyle = '#d98a00';
  ctx.fillRect(100, 84, 130, 22);
  ctx.fillStyle = '#b9ad94';
  for (let i = 0; i < 5; i += 1) ctx.fillRect(100, 134 + i * 40, 190 - (i % 2) * 50, 16);
  ctx.strokeStyle = '#c47a00';
  ctx.lineWidth = 12;
  for (let x = -400; x < 330; x += 36) {
    ctx.beginPath();
    ctx.moveTo(80 + x, 444);
    ctx.lineTo(80 + x + 388, 56);
    ctx.stroke();
  }
  ctx.restore();

  // The explanation.
  roundRect(ctx, 372, 100, 380, 300, 20);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.setLineDash([18, 12]);
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.beginPath();
  ctx.moveTo(462, 142);
  ctx.lineTo(522, 246);
  ctx.lineTo(402, 246);
  ctx.closePath();
  fillStroke(ctx, '#f0a000', OUTLINE, 5);
  ctx.fillStyle = OUTLINE;
  ctx.font = `700 54px ${sans}`;
  ctx.fillText('!', 450, 232);

  ctx.font = `700 40px ${sans}`;
  ctx.fillText('Native app', 400, 312);
  ctx.fillStyle = '#4b5868';
  ctx.font = `700 26px ${sans}`;
  ctx.fillText('No capability fits', 400, 354);
}
