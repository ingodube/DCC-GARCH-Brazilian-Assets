/** One delegated help layer shared by React and Dash, outside clipped tables. */
export function installContextHelp() {
  if (document.getElementById('portfolio-context-help')) return;
  const layer = document.createElement('div');
  layer.id = 'portfolio-context-help'; layer.className = 'context-help';
  layer.setAttribute('role', 'tooltip'); layer.hidden = true;
  document.body.append(layer);
  let active: HTMLButtonElement | null = null;
  let original = ''; let pinned = false; let timer: ReturnType<typeof setTimeout> | undefined;
  let point: { x: number; y: number } | null = null;
  const icon = (target: EventTarget | null) => target instanceof Element ? target.closest<HTMLButtonElement>('.info-icon') : null;
  const position = () => {
    if (!active) return;
    const rect = active.getBoundingClientRect();
    const x = point?.x ?? rect.left; const y = point?.y ?? rect.bottom;
    const width = layer.offsetWidth; const height = layer.offsetHeight;
    layer.style.left = `${Math.max(12, Math.min(x + 12, innerWidth - width - 12))}px`;
    layer.style.top = `${Math.max(12, Math.min(y + height + 24 > innerHeight ? y - height - 12 : y + 12, innerHeight - height - 12))}px`;
  };
  const close = () => {
    clearTimeout(timer);
    if (active) { active.setAttribute('aria-describedby', original); active.setAttribute('aria-expanded', 'false'); }
    active = null; pinned = false; point = null; layer.hidden = true;
  };
  const refresh = () => {
    if (!active) return;
    if (!active.isConnected || !active.getClientRects().length) { close(); return; }
    const source = document.getElementById(original);
    const text = source?.textContent ?? '';
    if (layer.textContent !== text) layer.textContent = text;
    layer.lang = document.documentElement.lang;
    position();
  };
  const open = (button: HTMLButtonElement, p: typeof point = null, pin = false) => {
    clearTimeout(timer);
    if (button !== active) { close(); active = button; original = button.getAttribute('aria-describedby') ?? ''; }
    point = p; pinned = pin; layer.hidden = false;
    button.setAttribute('aria-describedby', layer.id); button.setAttribute('aria-expanded', 'true'); refresh();
  };
  document.addEventListener('pointerover', e => {
    if (layer.contains(e.target as Node)) { clearTimeout(timer); return; }
    const button = icon(e.target);
    if (button && e.pointerType !== 'touch' && !pinned) open(button, { x: e.clientX, y: e.clientY });
  });
  document.addEventListener('pointermove', e => { if (active && !pinned && icon(e.target) === active) { point = { x: e.clientX, y: e.clientY }; position(); } });
  document.addEventListener('pointerout', e => {
    if (pinned || !active) return;
    const next = e.relatedTarget as Node | null;
    if (next && (active.contains(next) || layer.contains(next))) return;
    timer = setTimeout(close, 220);
  });
  document.addEventListener('focusin', e => { const button = icon(e.target); if (button && button !== active) open(button); });
  document.addEventListener('focusout', e => { if (icon(e.target) && !pinned) timer = setTimeout(close, 220); });
  document.addEventListener('click', e => {
    const button = icon(e.target);
    if (button) { if (button === active && pinned) close(); else open(button, null, true); }
    else if (!layer.contains(e.target as Node)) close();
  });
  document.addEventListener('pointerdown', e => { if (!icon(e.target) && !layer.contains(e.target as Node)) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
  window.addEventListener('resize', close);
  window.addEventListener('scroll', e => {
    if (!active || (e.target instanceof Node && layer.contains(e.target))) return;
    // A scroll into view can finish after pointerover. Keep help anchored if the
    // same icon is still under the cursor or has keyboard focus.
    const anchored = point
      ? icon(document.elementFromPoint(point.x, point.y)) === active
      : document.activeElement === active;
    if (!pinned && anchored) position();
    else close();
  }, true);
  new MutationObserver(refresh).observe(document.body, { childList: true, subtree: true, characterData: true });
}
