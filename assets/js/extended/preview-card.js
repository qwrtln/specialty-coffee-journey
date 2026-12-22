// Preview card of an article beside the item that leads to it: cafés on the map, bags on the wall.

import { tapPreview } from './tap-preview.js';

const GAP = 10; // px

// root:  element that contains the items
// item:  the item that an event target belongs to, if any
// cards: all card elements
// card:  the card of an item
// mark:  marks the item of the open card, or clears the mark
// box:   window rectangle of an item
// dwell: ms the mouse stays on another item before the open card changes. Needed where
//        other items lie between an item and its card.
export function previewCard({ root, item, cards, card, mark, box = el => el.getBoundingClientRect(), dwell = 0 }) {
  let shown = null;
  let timer = null;

  // Right, left, below or above: first spot inside the window.
  function place() {
    if (!shown) return;
    const el = card(shown);
    const m = box(shown);
    const { width: w, height: h } = el.getBoundingClientRect();
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const cx = m.left + m.width / 2 - w / 2;
    const cy = m.top + m.height / 2 - h / 2;
    const spots = [
      [m.right + GAP, cy],
      [m.left - GAP - w, cy],
      [cx, m.bottom + GAP],
      [cx, m.top - GAP - h],
    ];
    const clamp = ([x, y]) => [Math.max(GAP, Math.min(x, vw - GAP - w)), Math.max(GAP, Math.min(y, vh - GAP - h))];
    const fits = ([x, y]) => x + w <= m.left || x >= m.right || y + h <= m.top || y >= m.bottom;
    const spot = spots.map(clamp).find(fits) || clamp(spots[2]);
    el.style.left = `${spot[0]}px`;
    el.style.top = `${spot[1]}px`;
  }

  function show(el) {
    clearTimeout(timer);
    if (shown === el) return;
    hide();
    shown = el;
    mark(el, true);
    card(el).hidden = false;
    place();
  }

  function hide() {
    clearTimeout(timer);
    if (!shown) return;
    mark(shown, false);
    card(shown).hidden = true;
    shown = null;
  }

  function hover(el) {
    clearTimeout(timer);
    if (shown && shown !== el && dwell) timer = setTimeout(() => show(el), dwell);
    else show(el);
  }

  // Delay lets the pointer reach the card.
  function hideSoon() {
    clearTimeout(timer);
    timer = setTimeout(() => { if (!tap.tapped()) hide(); }, 150);
  }

  const tap = tapPreview({
    root,
    item,
    preview: show,
    clear: hide,
    ignore: target => shown && card(shown).contains(target),
  });

  cards.forEach(el => {
    el.addEventListener('mouseenter', () => clearTimeout(timer));
    el.addEventListener('mouseleave', hideSoon);
  });
  window.addEventListener('scroll', place, { passive: true });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') tap.clear();
  });

  return {
    show,
    hover,
    hideSoon,
    place,
    clear: tap.clear,
    blur: () => { if (!tap.tapped()) hide(); },
  };
}
