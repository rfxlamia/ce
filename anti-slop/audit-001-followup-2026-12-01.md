# Follow-up to audit-001 (apps/site)

Fixed: 1, 2, 3, 4, 5, 6, 8, 9. Not changed: 7, 10.

1. min-height 44px on bar buttons, section nav links, tabs, copy button and status cell, `.button`, footer links.
2. `DitherType` now renders a "Pause wordmark animation" toggle (aria-pressed). Hidden when reduced motion is set, since the wordmark is already still.
3. Base layer sets `cursor: pointer` for `a[href]`, button, summary, select, label[for], role button/tab/switch, and `not-allowed` for disabled controls.
4. Grain purpose recorded in its doc comment (identity only).
5, 6. Design reasons recorded at the top of `base.css`. They are inferred from the Loupe reference in PRODUCT.md and need owner confirmation.
8. Sample report stacks (title above content). Quick start flips (title on the right). Problem and How CE decides keep the default split.
9. `public/favicon.png`, 64px resize of `docs/img/logo.png`.

Not changed:
7. The config modal is a named interaction in PRODUCT.md and is pinned by tests. Removing it is a product decision.
10. Not a code defect. The routes are produced by `pages.yml`.

Verification: `tsc --noEmit` clean, `vitest run` 67/67, `vite build` ran. No browser click-through, no measured tap-target sizes.
