// Bag wall: a pile of fallen bags, all bags in order, or bags that float: during the opening,
// where gravity was turned off, and where they were dragged. All are the same list of links. In the pile and
// when they float, the bags are small canvases and the links lie on top, invisible.
// The stage covers the whole page, behind the header, the controls and the footer.

import { pileView } from '../bag-wall/pile.js';
import { pageSize, wallPlaces } from '../bag-wall/wall.js';
import { previewCard } from './preview-card.js';
import { onKeyboardFocus } from './tap-preview.js';

document.addEventListener('DOMContentLoaded', () => {
  const root = document.documentElement;
  const stage = document.querySelector('.bag-stage');
  const list = stage.querySelector('.bags');
  const main = stage.closest('main');
  const card = document.querySelector('.bag-wall .preview-card');
  const controls = document.querySelector('.bag-controls');
  const gravity = controls.querySelector('input');
  const buttons = [...controls.querySelectorAll('button')];
  const outlines = JSON.parse(document.getElementById('bag-outlines').textContent);
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

  // Newest first. Lengths in millimeters.
  const bags = [...list.children].map((item, i) => {
    const link = item.querySelector('a');
    const image = item.querySelector('img');
    const height = Number(item.dataset.height);
    const corners = outlines[i].points.map(([x, y]) => [x * height / 1000, y * height / 1000]);
    const bag = {
      item, link, image, height,
      width: height * image.getAttribute('width') / image.getAttribute('height'),
      corners,
      area: corners.reduce((sum, [x, y], k) => sum + corners.at(k - 1)[0] * y - corners.at(k - 1)[1] * x, 0) / 2,
      parts: outlines[i].parts,
      roaster: item.dataset.roaster,
    };
    link.removeAttribute('title'); // the card replaces the no-script tooltip
    link.draggable = false;
    image.loading = 'eager';
    // decode() also rejects for a broken image: the bag then falls as a gray shape.
    bag.loaded = image.decode().catch(() => {}).then(() => pile.ready(bag));
    return bag;
  });
  const bagOf = new Map(bags.map(bag => [bag.link, bag]));

  // --- Preview card ---

  function fillCard(link) {
    const { item, image } = bagOf.get(link);
    const cover = new Image();
    cover.src = item.dataset.cover;
    cover.alt = '';
    const title = document.createElement('span');
    title.textContent = image.alt;
    const post = card.firstElementChild;
    post.href = link.href;
    post.replaceChildren(cover, title);
  }

  const preview = previewCard({
    root: stage,
    item: target => target.closest('.bags a'),
    cards: [card],
    card: () => card,
    mark: (link, on) => {
      if (on) fillCard(link);
      link.classList.toggle('active', on);
      pile.mark(on ? bagOf.get(link) : null);
    },
    box: link => (pile.shown ? pile.boxOf(bagOf.get(link)) : bagOf.get(link).item.getBoundingClientRect()),
    dwell: 120,
  });

  const pile = pileView(stage, bags, {
    onPoint: bag => (bag ? preview.hover(bag.link) : preview.hideSoon()),
    onStir: preview.clear,
    onLift: () => {
      if (pile.shown) {
        if (opening) letFall();
        return null;
      }
      const seen = placesOnWall();
      endOpening();
      stage.classList.add('drawn');
      return { places, seen, floating: !gravity.checked };
    },
  });

  bags.forEach(({ link }) => {
    link.addEventListener('mouseenter', () => { if (!pile.shown) preview.hover(link); });
    link.addEventListener('mouseleave', () => { if (!pile.shown) preview.hideSoon(); });
    onKeyboardFocus(link, () => { if (!pile.isMoving()) preview.show(link); });
    link.addEventListener('blur', preview.blur);
  });

  // --- Orders ---

  // Groups by newest bag, newest first. Bags without a roaster come last.
  function byRoaster() {
    const groups = new Map();
    bags.forEach(bag => {
      if (!groups.has(bag.roaster)) groups.set(bag.roaster, []);
      groups.get(bag.roaster).push(bag);
    });
    const unknown = groups.get('') || [];
    groups.delete('');
    return [...groups.values(), unknown].filter(group => group.length);
  }

  const orders = { date: [bags], roaster: byRoaster() };
  let order = orders.date;

  // --- Layout ---

  let size, places; // places: of the bags on the ordered wall, as in pile.js

  function measure() {
    const above = controls.getBoundingClientRect().bottom + window.scrollY + 16;
    const below = document.querySelector('.footer').offsetHeight;
    return pageSize(Object.values(orders), root.clientWidth, window.innerHeight, above, below);
  }

  // Returns the places of the bags that the pile shows.
  function layout() {
    size = measure();
    const others = document.body.offsetHeight - main.offsetHeight; // header and footer
    stage.style.height = `${size.height}px`;
    stage.style.setProperty('--scale', `${size.scale}px`);
    main.style.minHeight = `${size.height - others}px`;
    const kept = pile.resize(size);
    arrange();
    return kept;
  }

  // Moves the bags in the page to the chosen order.
  function arrange() {
    list.replaceChildren(...order.flat().map(bag => bag.item));
    places = wallPlaces(order, size);
    places.forEach(({ x, y }, { item, width, height }) => {
      item.style.left = `${x - width * size.scale / 2}px`;
      item.style.top = `${y - height * size.scale / 2}px`;
    });
  }

  // --- Moving between the pile and the orders ---

  // Also right while the bags are on their way.
  function placesOnWall() {
    return new Map([...places].map(([bag, { x, y }]) => {
      const { a, b, e, f } = new DOMMatrix(getComputedStyle(bag.item).transform);
      return [bag, { x: x + e, y: y + f, angle: Math.atan2(b, a) }];
    }));
  }

  let moves = [];
  function stopMoves() {
    moves.forEach(move => move.cancel());
    moves = [];
    stage.classList.remove('moving');
  }

  function showWall() {
    const seen = placesOnWall();
    const before = pile.leave() || seen; // also ends a pile that is still being computed
    preview.clear();
    const lifted = stage.classList.contains('drawn');
    endOpening();
    stage.classList.remove('drawn');
    arrange();
    if (calm.matches) return;

    const timing = { duration: lifted ? 900 : 600, easing: 'ease-in-out' };
    places.forEach((to, bag) => {
      const from = before.get(bag);
      const angle = from.angle - 2 * Math.PI * Math.round(from.angle / (2 * Math.PI));
      moves.push(bag.item.animate([
        { transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) rotate(${angle}rad)` },
        { transform: 'translate(0, 0) rotate(0)' },
      ], timing));
    });
    stage.classList.add('moving');
    const mine = moves;
    Promise.all(mine.map(move => move.finished)).then(() => { if (moves === mine) stopMoves(); }, () => {});
  }

  // Shows the finished pile without the fall.
  async function settlePile(from = places) {
    const done = await pile.settle(from, () => {
      preview.clear();
      stage.classList.add('drawn');
    });
    if (done && !gravity.checked) pile.letFloat(); // turned off in the meantime
  }

  function showPile() {
    if (calm.matches) {
      settlePile();
      return;
    }
    if (pile.floating) {
      pile.letFall();
      return;
    }
    const seen = placesOnWall();
    endOpening();
    stage.classList.add('drawn');
    pile.fall(places, seen);
  }

  // --- Opening ---
  // The page opens with the ordered wall. The bags are still, swing a little and then fall.
  // Everything that moves them in another way ends this. While they are still, the images of
  // the list make way for floating bags, so that swings and fall start without a pause.
  // On a device that is far too slow for the physics nothing falls until gravity is turned on.

  const PAUSE = 1000; // ms from the last loaded image to the jiggle
  const JIGGLE = 800; // ms
  const SWINGS = 2; // left and right, in that time
  const STRENGTH = 4; // largest turn, in degrees

  let opening = null; // a new object for each start

  async function open() {
    const run = opening = {};
    await Promise.all(bags.map(bag => bag.loaded));
    if (opening !== run) return;
    const pause = new Promise(resolve => setTimeout(resolve, PAUSE));
    if (!pile.shown) {
      const slow = await pile.isTooSlow(places);
      if (opening !== run) return;
      if (slow) {
        gravity.checked = false;
        endOpening();
        return;
      }
      if (calm.matches) {
        endOpening();
        settlePile();
        return;
      }
      await pile.prepare();
      if (opening !== run) return;
      lift();
    }
    await pause;
    if (opening !== run) return;
    const swings = new Map(bags.map(bag => [bag, jiggle()]));
    await pile.swing((bag, time) => swings.get(bag).angleAt(time), JIGGLE);
    if (opening === run) letFall(new Map(bags.map(bag => [bag, swings.get(bag).spin])));
  }

  function lift() {
    stage.classList.add('drawn');
    pile.lift(places);
  }

  function letFall(spins) {
    endOpening();
    pile.letFall(spins);
  }

  function endOpening() {
    opening = null;
    stopMoves();
    stage.classList.toggle('drawn', pile.shown);
  }

  // All bags swing at one speed, but not together, or the wall would move as one block.
  // `spin` is how fast the bag turns at the end, in radians per second: the fall goes on with it.
  function jiggle() {
    const strength = STRENGTH * Math.PI / 180 * (0.8 + 0.4 * Math.random()) * (Math.random() < 0.5 ? -1 : 1);
    const late = 100 * Math.random(); // ms
    const speed = 2 * Math.PI * SWINGS / JIGGLE;
    return {
      angleAt(time) {
        const since = Math.max(0, time - late);
        const growth = Math.min(1, since * SWINGS / JIGGLE); // during the first swing
        return strength * growth * growth * (3 - 2 * growth) * Math.sin(speed * since);
      },
      spin: strength * speed * Math.cos(speed * (JIGGLE - late)) * 1000,
    };
  }

  gravity.addEventListener('change', () => {
    if (pile.computing) return; // see settlePile()
    if (gravity.checked) {
      showPile();
      return;
    }
    if (opening) endOpening();
    if (pile.shown) pile.letFloat();
  });
  controls.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button) return;
    buttons.forEach(b => b.setAttribute('aria-pressed', b === button));
    order = orders[button.dataset.sort];
    gravity.checked = false; // an order is always visible
    showWall();
  });
  controls.hidden = false;

  let resizing;
  window.addEventListener('resize', () => {
    clearTimeout(resizing);
    resizing = setTimeout(() => {
      // A page that scrolls has one height in all windows of a width: phones change the
      // height of the window whenever the address bar hides.
      const next = measure();
      if (['width', 'height', 'scale', 'above', 'below'].every(key => next[key] === size[key])) return;
      preview.clear();
      if (opening) {
        layout();
        if (pile.shown) lift();
        open();
        return;
      }
      stopMoves();
      const { computing, floating } = pile;
      const kept = layout();
      if (computing) settlePile();
      else if (kept && !floating && calm.matches) settlePile(kept);
      else if (kept) pile.restart(kept, undefined, floating);
    }, 200);
  });

  layout();
  if (!calm.matches) stage.classList.remove('drawn');
  open();
});
