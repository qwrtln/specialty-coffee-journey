// Varietal tree: draws parent-child links, highlights an item's line on hover, focus or tap.

import { tapPreview, onKeyboardFocus } from './tap-preview.js';

document.addEventListener('DOMContentLoaded', () => {
  const SVG_NS = 'http://www.w3.org/2000/svg';

  document.querySelectorAll('.lineage').forEach(tree => {
    const svg = tree.querySelector('.lineage-links');
    const edges = JSON.parse(tree.dataset.edges); // { parent, child, uncertain }
    const chips = new Map([...tree.querySelectorAll('[data-node]')].map(c => [c.dataset.node, c]));
    let paths = [];
    let current = null;

    function draw() {
      const box = tree.getBoundingClientRect();
      if (!box.width) return; // hidden
      svg.setAttribute('viewBox', `0 0 ${box.width} ${box.height}`);
      // Measure all before adding paths: one layout.
      const boxes = new Map([...chips].map(([name, chip]) => [name, chip.getBoundingClientRect()]));
      paths = edges.map(({ parent, child, uncertain }) => {
        const a = boxes.get(parent);
        const b = boxes.get(child);
        const x1 = a.left + a.width / 2 - box.left;
        const y1 = a.top - box.top;
        const x2 = b.left + b.width / 2 - box.left;
        const y2 = b.bottom - box.top;
        const mid = (y1 + y2) / 2;
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', `M${x1},${y1} C${x1},${mid} ${x2},${mid} ${x2},${y2}`);
        if (uncertain) path.classList.add('uncertain');
        path.dataset.from = parent;
        path.dataset.to = child;
        return path;
      });
      svg.replaceChildren(...paths);
      if (current) trace(current);
    }

    new ResizeObserver(draw).observe(tree);

    // Names reachable from `start`: descendants if up, else ancestors.
    function reach(start, up) {
      const seen = new Set([start]);
      const queue = [start];
      while (queue.length) {
        const name = queue.shift();
        for (const { parent, child } of edges) {
          const [from, to] = up ? [parent, child] : [child, parent];
          if (from === name && !seen.has(to)) {
            seen.add(to);
            queue.push(to);
          }
        }
      }
      return seen;
    }

    function trace(name) {
      current = name;
      const ancestors = reach(name, false);
      const descendants = reach(name, true);
      tree.classList.add('tracing');
      chips.forEach((chip, n) => chip.classList.toggle('traced', ancestors.has(n) || descendants.has(n)));
      paths.forEach(p => p.classList.toggle('traced',
        (ancestors.has(p.dataset.from) && ancestors.has(p.dataset.to)) ||
        (descendants.has(p.dataset.from) && descendants.has(p.dataset.to))));
    }

    function clear() {
      current = null;
      tree.classList.remove('tracing');
      tree.querySelectorAll('.traced').forEach(el => el.classList.remove('traced'));
    }

    // A chip in a cluster is its own tap target.
    const tap = tapPreview({
      root: tree,
      item: target => target.closest('.lineage-chip, [data-node]'),
      preview: el => trace(el.closest('[data-node]').dataset.node),
      clear,
    });

    chips.forEach((chip, name) => {
      chip.addEventListener('mouseenter', () => trace(name));
      chip.addEventListener('mouseleave', () => { if (!tap.tapped()) clear(); });
      onKeyboardFocus(chip, () => trace(name));
      chip.addEventListener('blur', () => { if (!tap.tapped()) clear(); });
    });
  });
});
