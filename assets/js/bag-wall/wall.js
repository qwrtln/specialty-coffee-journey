// Places of the bags on the ordered wall, and the size of page and bags.
//
// Page and bags have one size for the pile and both orders. A wall takes more
// room than a pile, so the walls decide.

const TYPICAL = 201; // median height of a bag, in millimeters
const SMALLEST = 45; // px; when a typical bag gets lower on one screen, the page scrolls
// Millimeters between bags, and more millimeters between groups.
const ONE_SCREEN = { space: 24, group: 40 };
// A page that scrolls has smaller spaces. The wall is then not much higher than the
// pile, so that the top of the pile shows on a phone without scrolling.
const SCROLLING = { space: 8, group: 20 };
const SCROLLING_BAG = 54; // px; height of a typical bag on a page that scrolls
const DENSITY = 0.7; // part of its area that a pile covers

function rowsOf(groups, width, { scale, space, group: wider }) {
  const rows = [];
  let row = null;
  groups.forEach(group => group.forEach((bag, i) => {
    const size = bag.width * scale;
    const gap = (space + (i === 0 ? wider : 0)) * scale;
    if (!row || row.width + gap + size > width) {
      row = { bags: [], width: 0, height: 0 };
      rows.push(row);
    }
    const x = row.bags.length ? row.width + gap : 0;
    row.bags.push({ bag, x });
    row.width = x + size;
    row.height = Math.max(row.height, bag.height * scale);
  }));
  return rows;
}

const padding = width => Math.min(24, 0.03 * width);
const heightOf = (rows, { scale, space }) => rows.reduce((sum, row) => sum + row.height, 0) + (rows.length - 1) * space * scale;

// `above` and `below` are the heights of the page's own content over and under the wall.
export function pageSize(orders, width, screen, above, below) {
  const inner = width - 2 * padding(width);
  const wall = fit => Math.max(...orders.map(groups => heightOf(rowsOf(groups, inner, fit), fit)));
  for (let scale = 1; scale * TYPICAL >= SMALLEST; scale -= 0.002) {
    const fit = { ...ONE_SCREEN, scale };
    if (above + wall(fit) + below <= screen) return { ...fit, width, height: screen, above, below };
  }
  const fit = { ...SCROLLING, scale: SCROLLING_BAG / TYPICAL };
  const covered = orders[0].flat().reduce((sum, bag) => sum + bag.area, 0) * fit.scale ** 2;
  return { ...fit, width, height: Math.ceil(above + Math.max(wall(fit) + below, covered / DENSITY / width)), above, below };
}

// Rows from edge to edge, spread over the height between the page's own content.
// Returns the center of each bag, in CSS pixels on the page.
export function wallPlaces(groups, size) {
  const { width, height, scale, space, above, below } = size;
  const inner = width - 2 * padding(width);
  const rows = rowsOf(groups, inner, size);
  const spare = height - above - below - heightOf(rows, size);
  const between = space * scale + spare / Math.max(1, rows.length - 1);
  const places = new Map();
  let bottom = above - between;
  rows.forEach((row, i) => {
    bottom += between + row.height;
    const isLast = i === rows.length - 1;
    const stretch = isLast ? 0 : (inner - row.width) / Math.max(1, row.bags.length - 1);
    row.bags.forEach(({ bag, x }, k) => {
      places.set(bag, {
        x: padding(width) + x + k * stretch + bag.width * scale / 2,
        y: bottom - bag.height * scale / 2,
        angle: 0,
      });
    });
  });
  return places;
}
