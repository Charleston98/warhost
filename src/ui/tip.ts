/**
 * Tooltips. Any element with a data-tip attribute (HTML) shows it in a
 * parchment-framed plaque above the element while the pointer is over it.
 */
export function installTips() {
  const el = document.createElement('div');
  el.id = 'tip';
  el.className = 'plaque';
  document.body.appendChild(el);
  let current: HTMLElement | null = null;

  const place = (t: HTMLElement) => {
    const r = t.getBoundingClientRect();
    el.style.display = 'block';
    const w = el.offsetWidth, h = el.offsetHeight;
    let x = r.left + r.width / 2 - w / 2;
    let y = r.top - h - 10;
    if (y < 8) y = r.bottom + 10;
    x = Math.max(8, Math.min(innerWidth - w - 8, x));
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
  };

  document.addEventListener('mouseover', (e) => {
    const t = (e.target as HTMLElement).closest?.('[data-tip]') as HTMLElement | null;
    if (!t) {
      current = null;
      el.style.display = 'none';
      return;
    }
    if (t === current) return;
    current = t;
    el.innerHTML = t.getAttribute('data-tip') ?? '';
    place(t);
  });
  // Panels redraw as numbers change; keep the tip in step or drop it if its element is gone.
  setInterval(() => {
    if (!current) return;
    if (!current.isConnected) {
      current = null;
      el.style.display = 'none';
    }
  }, 200);
  document.addEventListener('mousedown', () => {
    current = null;
    el.style.display = 'none';
  });
}
