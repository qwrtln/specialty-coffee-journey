// Café map markers: constant size on screen, preview card on hover, focus or tap.

import { previewCard } from './preview-card.js';
import { onKeyboardFocus } from './tap-preview.js';

document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('.cafe-map').forEach(root => {
    const svg = root.querySelector('.world-map');
    const markers = [...svg.querySelectorAll('.cafe-marker')];
    const RADIUS = 5; // px on screen

    // The card replaces the no-script tooltip.
    svg.querySelectorAll('.cafe-marker title').forEach(t => t.remove());

    const card = marker => document.getElementById(marker.dataset.card);

    function resize() {
      const unit = svg.viewBox.baseVal.width / svg.getBoundingClientRect().width; // map units per px
      markers.forEach(m => m.querySelector('circle').setAttribute('r', RADIUS * unit));
    }

    const preview = previewCard({
      root,
      item: target => target.closest('.cafe-marker'),
      cards: markers.map(card),
      card,
      mark: (marker, on) => marker.classList.toggle('active', on),
    });

    markers.forEach(marker => {
      marker.addEventListener('mouseenter', () => preview.hover(marker));
      marker.addEventListener('mouseleave', preview.hideSoon);
      onKeyboardFocus(marker, () => preview.show(marker));
      marker.addEventListener('blur', preview.blur);
    });

    svg.addEventListener('mapview', () => { resize(); preview.place(); });
    new ResizeObserver(() => { resize(); preview.place(); }).observe(svg);
  });
});
