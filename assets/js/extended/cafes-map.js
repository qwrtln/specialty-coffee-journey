// Café map markers: constant size on screen, preview card on hover, focus or tap.

import { tapPreview, onKeyboardFocus } from './tap-preview.js';

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.cafe-map').forEach(root => {
    const svg = root.querySelector('.world-map');
    const markers = [...svg.querySelectorAll('.cafe-marker')];
    const RADIUS = 5; // px on screen
    const GAP = 10; // px
    let shown = null;
    let hideTimer = null;

    // The card replaces the no-script tooltip.
    svg.querySelectorAll('.cafe-marker title').forEach(t => t.remove());

    const card = marker => document.getElementById(marker.dataset.card);

    function resize() {
      const unit = svg.viewBox.baseVal.width / svg.getBoundingClientRect().width; // map units per px
      markers.forEach(m => m.querySelector('circle').setAttribute('r', RADIUS * unit));
    }

    // Right, left, below or above: first spot inside the window.
    function place() {
      if (!shown) return;
      const el = card(shown);
      const m = shown.getBoundingClientRect();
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

    function show(marker) {
      clearTimeout(hideTimer);
      if (shown === marker) return;
      hide();
      shown = marker;
      marker.classList.add('active');
      card(marker).hidden = false;
      place();
    }

    function hide() {
      clearTimeout(hideTimer);
      if (!shown) return;
      shown.classList.remove('active');
      card(shown).hidden = true;
      shown = null;
    }

    // Delay lets the pointer reach the card.
    function hideSoon() {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => { if (!tap.tapped()) hide(); }, 150);
    }

    const tap = tapPreview({
      root,
      item: target => target.closest('.cafe-marker'),
      preview: show,
      clear: hide,
      ignore: target => shown && card(shown).contains(target),
    });

    markers.forEach(marker => {
      marker.addEventListener('mouseenter', () => show(marker));
      marker.addEventListener('mouseleave', hideSoon);
      onKeyboardFocus(marker, () => show(marker));
      marker.addEventListener('blur', () => { if (!tap.tapped()) hide(); });
      const el = card(marker);
      el.addEventListener('mouseenter', () => clearTimeout(hideTimer));
      el.addEventListener('mouseleave', hideSoon);
    });

    svg.addEventListener('mapview', () => { resize(); place(); });
    new ResizeObserver(() => { resize(); place(); }).observe(svg);
    window.addEventListener('scroll', place, { passive: true });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') tap.clear();
    });
  });
});
