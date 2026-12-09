# Executive dashboard design and visual QA

The interface uses a warm-white canvas, navy/graphite typography and teal analytical emphasis. Orange is reserved for warnings and losses. Structure is created with spacing and rules rather than card collections, pills, decorative shadows, gradients or editorial eyebrows.

## Composition rules

- Keep one dominant visualization per analytical section.
- The Results page uses four model rows and five metric columns, with horizontal table scrolling on narrow screens. Other analytical strips use at most four metrics.
- Prefer direct labels and compact legends.
- Keep tables dense, decimal-aligned, horizontally scrollable when needed and sticky-headed for long asset lists.
- Show an open scenario form on Settings before unlocking Results. Its values remain in presentation state while navigating.
- Show the scenario builder only on Settings. Keep it mounted while hidden on other pages so filters and calculations are preserved; content-only pages use the full analytical width.
- Use sentence case and avoid ornamental UI copy.
- Never rely on color alone for state; active navigation and language also use weight and underline.
- Keep the public navigation to Home, Settings, Results, Allocation, Risk and Methodology. Bitcoin remains an internal asset-class exposure, not a dedicated page.
- In the main cumulative-return chart, use solid, distinct lines for the four methods. Only CDI and IPCA+6% use dashed patterns; cumulative return is expressed as a percentage from 0%.
- Do not render an official/baseline scenario on any public page. Compare the four methods under the current settings directly.
- Use the compact executive table rather than single-method cards. Drawdown remains a metric and carries an accessible plain-language definition, but has no dedicated chart.
- Present class allocation and risk as responsive four-method small multiples: 2×2 on desktop and one column on mobile. Use doughnuts for the latest class allocation and paired bars for predicted versus realized volatility. Render one shared legend after the complete grid, never inside an individual panel. Allocation legends use a deterministic 3×2 grid on desktop/tablet and 2×3 at 480 px or below; risk legends keep two centered items. Each legend item must remain a separate readable block, with a 10×10 px inline swatch fallback, even while an older external stylesheet is temporarily cached.
- Pair each scenario-setting and class label with a conventional information icon. Its tooltip must open on hover and keyboard focus, use justified readable prose, and open in a shared viewport-positioned layer beside the cursor or tapped icon, outside clipping containers.
- Apply justified alignment and automatic hyphenation only to explanatory prose, narratives, notes and tooltips. Preserve functional alignment for titles, navigation, labels and numeric cells.
- On touchscreens, vertical one-finger movement must scroll the page. Only the cumulative-return chart accepts a two-finger pinch on both axes, anchored at the gesture center; the gesture must begin with both fingers inside the Cartesian plot area. Use Touch Events as the single source for this multi-touch calculation, even when Pointer Events are available; Pointer Events remain responsible for its one-finger inspection and navigation so browser `pointercancel` does not interrupt a pinch. The same chart uses a tap to inspect all six series at the nearest date and, once zoomed, a direction-locked one-finger horizontal drag to navigate through time without changing the vertical range. Other Cartesian charts preserve mouse zoom but do not intercept touchscreen pinch gestures. Doughnuts do not zoom.
- The cumulative-return chart uses one localized `x unified` hover label and a thin vertical guide for Markowitz, DCC-GARCH, aDCC-GJR-GARCH, aDCC-EGARCH, CDI and IPCA+6%. Mouse hover is transient; a touchscreen tap persists until another tap, an outside touch, reset, page exit or a new scenario. Locale changes preserve the selected date.
- Keep the Plotly modebar hidden. Capture the first rendered ranges of each analytical family as the immutable initial view. Show a plain, localized reset-zoom control only after a range changes, with a stable 44×44 px touch target and no layout shift. Closing the fingers must stop exactly at that initial view and hide the control. Preserve the range across locale changes, but reset it for a new scenario or when leaving the analytical page.
- Keep browser zoom enabled globally. Restrict `touch-action: pan-y` to interactive chart surfaces and intercept only two-touch gestures.

## Author presentation

Render one author presentation in the common shell, after the analytical content and before the research disclaimer on every page. Keep the header to the product title and language selector; do not restore the risk-calibration subtitle.

The presentation uses a uniform pale background, a thin border, navy typography, teal underlined links and no shadow or gradient. Use a circular portrait, sentence-case attribution and a decorative, screen-reader-hidden σ² in its own grid column. On narrow screens place the portrait and symbol in a separate row above the biography so neither overlaps text. Links have a 44 px touch target and visible keyboard focus.

React and Dash share `dashboard/assets/author-card.css`, the local portrait in `dashboard/assets/images/` and the bilingual locale catalogs. Bundle the portrait into the static site; never depend on an external image host. Translate the biography, attribution, image description and links. Keep the requested personal quotation in English in both catalogs and mark the blockquote with `lang="en"`. The quotation is intentionally identical across locales. Author rendering must not read or update analytical state.

After changing the header, presentation structure or responsive styling, inspect bilingual screenshots before proceeding. Check the presentation on all six pages, below the complete content and above the disclaimer, with no page overflow, text clipping or ornament overlap.

## Regression matrix

| State | Locale | Viewports |
|---|---|---|
| Base settings | en, pt-BR | 1366×768, 1440×900, 1920×1080, 768×1024, 390×844 |
| Feasible changed settings | en, pt-BR | 1440×900, 390×844 |
| Infeasible capacity | en, pt-BR | 1440×900, 390×844 |

Repeat representative desktop and mobile checks at 125% and 150% zoom. Fail review for exposed translation keys, horizontal page overflow, clipped controls, overlapping labels, truncated table headers without scroll access, focus loss, scenario reset during locale change or inaccessible tooltips.

For touch changes, additionally capture the normal and zoomed states at 768×1024 and 390×844. Verify a one-finger vertical page scroll, time-series tap inspection, horizontal one-finger navigation, pinch-in, pinch-out, two-finger repositioning, localized reset control, locale persistence, page-exit reset and unified-label alignment on Android Chrome and iOS Safari.

Store review artifacts under `dashboard/artifacts/`; the folder is intentionally excluded from source control. Visual baselines are evidence, not automatic approval, and must be reviewed before replacement.

## Executive story and exploration

Use a question as the product title. Reserve three computed findings for the PDF; show the five-metric matrix on Results. Highlight rounded leaders, including ties, with weight and underline rather than color alone. Keep the scope to the 2025 out-of-sample period. Do not generate claims about an earlier crisis from estimation-window data. Glossary explanations must support hover, focus and touch, with accessible descriptions.

The investment simulator has separate pending/applied amount state and covers all of 2025 without a selectable entry date. The amount never changes full-study KPIs. The correlation map shows one method and 2–12 assets on saved forecast dates; use a diverging brown/teal scale fixed to [-1,1]. Allocation evolution uses the same class colors as the doughnuts and one shared legend. Keep native vertical scrolling and the existing cumulative-return pinch/pan/inspection contract.

Validate each visual stage bilingually before moving to the next: opening, explanations, simulation, correlation/evolution and exports. Measure mobile LCP/CLS with the test environment recorded; targets are 2.5 s and 0.1. Inspect downloaded PNGs and both A4 PDFs manually, including every line near the page boundary.


## Configuration-first navigation

The six pages are Home, Settings, Results, Allocation, Risk and Methodology. Home has two brief explanatory paragraphs and one teal Start simulation card with white text. Do not show metrics, executive conclusions or figures before configuration. Settings is an open form with investment, portfolio construction and caps. Results unlocks only after a valid atomic four-model calculation or cache hit. Keep pending settings separate from the applied simulation. Three executive conclusions belong in the PDF only.

Use locale-aware text currency inputs with decimal keyboards, not number spinners. PT-BR uses `100.000,50`; EN uses `100,000.50`. Never reformat on each keystroke; normalize on blur or language change. Render MathML-accessible equations with locally bundled KaTeX, and isolate equation attributes from Plotly internals. Review Home, Settings, Results and expanded Methodology after each visual implementation stage, in both languages, before accepting the change.


## Contextual help and feasible portfolio controls

Use one delegated help controller in React and Dash. Desktop help follows the cursor over the icon; touch toggles persistent anchored help; keyboard focus opens it and Escape closes it. Only one layer is visible, outside tables and charts. Keep a 12 px viewport inset, a 44 px hit area, readable justified text and no clipping. The standalone glossary is omitted; definitions remain beside the relevant metric or setting.

Home uses a solid teal Start simulation card with white text and no secondary instruction. Settings keeps the labeled money field, omitting its redundant heading and period note.

All seven UI caps start at 50%, from `dashboard/ui-defaults.json`; restoring settings uses the same values. These presentation defaults are independent of historical analytical defaults. Cache precomputed families under their actual request, never the current UI defaults.

For class counts n, class caps c and per-asset cap a, require sum(min(c,n*a)) >= 100%. Each slider clamps only itself to its smallest feasible integer percent; other controls remain unchanged. Show a concise minimum note only when positive, and preserve keyboard/touch bounds. With the current 41-asset universe and 50% class caps, the per-asset minimum is 4%. Stocks/REITs alone at 30/70 require a 10% asset cap. Keep solver-side validation and reject infeasible shared links without silent adjustment.

Inspect each stage bilingually before proceeding: content and CTA, shared help, dynamic limits. Cover the five standard viewports plus 125%/150% equivalents, mouse/keyboard/touch, scrollable table headers, scenario execution and reset. Store evidence under the ignored artifacts directory.
