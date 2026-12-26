import { dashLimits } from './portfolioLimits';
import type { AssetClass } from './types';

let universe: { classes: AssetClass[]; counts: number[] } | undefined;
export function setUniverse(value: NonNullable<typeof universe>) { universe = value; }

/** Clamp before Dash/React receives input, even when its prop is unchanged. */
export function installDashLimitGuard() {
  document.addEventListener('input', event => {
    const input = event.target;
    const selector = 'input.portfolio-limit, .portfolio-limit input[type=range]';
    if (!(input instanceof HTMLInputElement) || !input.matches(selector) || !universe) return;
    const controls = [...document.querySelectorAll<HTMLInputElement>(selector)];
    const index = controls.indexOf(input);
    if (controls.length !== 7 || index < 0) return;
    const corrected = dashLimits(controls.map(c => Number(c.value)), universe.classes, universe.counts, input.id);
    // Bypass React's tracker so its normal change handler sees the clamped value.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, String(corrected[index]));
  }, true);
}
