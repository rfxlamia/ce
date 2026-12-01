# Follow-up to audit-002 (apps/site)

Fixed: 1-9.

1. `.tile .plate:focus-visible` draws the ring inside (`outline-offset: -4px`), so `.tile { overflow: hidden }` no longer clips it.
2. New `--bar-h` (112px at 860px and below, else `--nav-h`) drives `scroll-padding-top`. 112px is computed from CSS (2 rows of 44px, 10px padding, 4px gap), not measured.
3. `main#top` has `tabIndex={-1}`, so the skip link moves focus.
4. New `--edge` token (3.36:1 light, 3.58:1 dark against paper) on `.button`, `.snippet`, `.pause-motion`, tablist, `.tiles`, `.plate`, dialog. Internal dividers keep `--line-2`.
5. The pause button label switches between "Pause" and "Resume"; `aria-pressed` removed.
6. Tab panels have `tabIndex={0}`.
7. Font sizes in CSS moved from px to rem.
8. Copy failure text: "Copy failed. Select the text and copy it by hand." Three tests updated to match.
9. `@media (forced-colors: active)` block for borders and the selected tab.

Verification: tsc clean, vitest run, vite build. No browser check of the ring, bar height, forced-colors or screen reader.
