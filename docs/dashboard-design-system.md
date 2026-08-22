# Executive dashboard design and visual QA

The interface uses a warm-white canvas, navy/graphite typography and teal analytical emphasis. Orange is reserved for warnings and losses. Structure is created with spacing and rules rather than card collections, pills, decorative shadows, gradients or editorial eyebrows.

## Composition rules

- Keep one dominant visualization per analytical section.
- Use at most four metrics in a typographic strip.
- Prefer direct labels and compact legends.
- Keep tables dense, decimal-aligned, horizontally scrollable when needed and sticky-headed for long asset lists.
- Treat the scenario builder as a persistent analytical control surface, not a promotional card.
- Show the scenario builder only on Overview. Keep it mounted while hidden on other pages so filters and calculations are preserved; content-only pages use the full analytical width.
- Use sentence case and avoid ornamental UI copy.
- Never rely on color alone for state; active navigation and language also use weight and underline.
- Keep the public navigation to Overview, Performance, Allocation, Risk and Methodology. Bitcoin remains an internal asset-class exposure, not a dedicated page.
- In the main cumulative-return chart, use solid, distinct lines for the four methods. Only CDI and IPCA+6% use dashed patterns; cumulative return is expressed as a percentage from 0%.
- Do not render an official/baseline scenario on any public page. Compare the four methods under the current settings directly.
- Use a four-column typographic metric matrix rather than single-method cards. Drawdown remains a metric and carries an accessible plain-language definition, but has no dedicated chart.
- Present class allocation and risk as responsive four-method small multiples: 2×2 on desktop and one column on mobile. Use doughnuts for the latest class allocation and paired bars for predicted versus realized volatility. Render one shared legend after the complete grid, never inside an individual panel. Allocation legends use a deterministic 3×2 grid on desktop/tablet and 2×3 at 480 px or below; risk legends keep two centered items. Each legend item must remain a separate readable block, with a 10×10 px inline swatch fallback, even while an older external stylesheet is temporarily cached.
- Pair each scenario-setting and class label with a conventional information icon. Its tooltip must open on hover and keyboard focus, use justified readable prose, and become a fixed inset panel on narrow screens so it cannot be clipped by the scenario column.
- Apply justified alignment and automatic hyphenation only to explanatory prose, narratives, notes and tooltips. Preserve functional alignment for titles, navigation, labels and numeric cells.

## Regression matrix

| State | Locale | Viewports |
|---|---|---|
| Base settings | en, pt-BR | 1366×768, 1440×900, 1920×1080, 768×1024, 390×844 |
| Feasible changed settings | en, pt-BR | 1440×900, 390×844 |
| Infeasible capacity | en, pt-BR | 1440×900, 390×844 |

Repeat representative desktop and mobile checks at 125% and 150% zoom. Fail review for exposed translation keys, horizontal page overflow, clipped controls, overlapping labels, truncated table headers without scroll access, focus loss, scenario reset during locale change or inaccessible tooltips.

Store review artifacts under `dashboard/artifacts/`; the folder is intentionally excluded from source control. Visual baselines are evidence, not automatic approval, and must be reviewed before replacement.
