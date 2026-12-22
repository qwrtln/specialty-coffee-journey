// The pile of the bag wall: shows the falling bags and lets them be dragged.
//
// Each bag is a small canvas, painted once and then only moved by the browser. One large
// canvas for all of them had to be painted again for every frame, which was too slow on
// dense screens.
//
// Positions on the page ("places") are the center of a bag in CSS pixels from
// the top left corner of the stage, which covers the whole page, and its angle in radians.
//
// `onPoint` gets the bag that the mouse or the keyboard points at in a pile at
// rest, or null. `onStir` runs when the bags start to move.
//
// Without gravity the bags float: during the opening, after gravity was turned off, and when
// a bag of the ordered wall is dragged. `onLift` runs before a drag. For a bag of the ordered
// wall it returns the places of all bags, where they are `seen`, and whether they float or
// fall from then on.

import { Vec2 } from './planck.min.js';
import { createPile, STEP, UNIT } from './physics.js';

const MOST_STEPS = 3; // of the physics in one frame; 60 frames per second need two
const MOST_PARTS = 8; // of these steps in one frame: a fast throw splits them
const MOST_TIME = 10; // ms of physics in one frame, after which no new step starts
const TRIALS = 20, TOO_SLOW = 20; // steps and ms, see isTooSlow()
const BATCH = 6; // bags painted ahead of time in one frame
const GLIDE = 0.5; // seconds; see fall()

export function pileView(stage, bags, { onPoint, onStir, onLift }) {
  const root = document.documentElement;
  const sprites = stage.querySelector('.sprites');

  let shown = false; // false while the bags are the HTML list
  let pile, width, height, scale, unit; // scale: CSS px per mm, unit: CSS px per physics unit
  let frame = 0, previous, late;
  let swinging = null; // see swing()
  let hovered = null, focused = null, marked = null, pointer = null;
  let held = null, press = null, dragged = false; // dragging: see below

  // --- Layout ---

  // Returns the places of shown bags on the new page, the lowest ones first. The bags keep
  // their part of the way across the page and their motion.
  function resize(size) {
    const moved = shown && !computing;
    halt();
    const kept = moved && bags.map(bag => {
      const { x, y, angle } = placeOf(bag);
      return [bag, {
        x: x / width * size.width, y: y / height * size.height, angle,
        spin: bag.body.getAngularVelocity(), velocity: Vec2.clone(bag.body.getLinearVelocity()),
      }];
    }).sort(([, a], [, b]) => b.y - a.y);
    ({ width, height, scale } = size);
    unit = scale * UNIT;
    bags.forEach(bag => { bag.stale = true; });
    paintAhead();
    return kept && new Map(kept);
  }

  const inUnits = places => new Map([...places].map(([bag, at]) => [bag, { ...at, x: at.x / unit, y: at.y / unit }]));

  const floats = () => shown && !computing && pile.floating;

  function reset(starts, seen = new Map(), floating = false) {
    pile = createPile(bags, width / unit, height / unit, inUnits(starts), { floating });
    bags.forEach(bag => { bag.glide = null; });
    seen.forEach((from, bag) => glide(bag, from));
    late = 0;
    previous = undefined;
    clearLinks();
  }

  // The bag is drawn on its way from a place to where the physics has it.
  function glide(bag, from) {
    bag.glide = { x: from.x - bag.x * unit, y: from.y - bag.y * unit, angle: from.angle - bag.angle, since: pile.time };
  }

  const isGliding = () => bags.some(bag => bag.glide && pile.time - bag.glide.since < GLIDE);

  function clearLinks() {
    bags.forEach(({ link }) => link.removeAttribute('style'));
  }

  // --- Drawing ---

  function trace(target, corners, factor) {
    target.beginPath();
    corners.forEach(([x, y]) => target.lineTo(x * factor, y * factor));
    target.closePath();
  }

  let colors = null; // read once: reading them again after each sprite would be slow
  const inks = () => {
    const style = getComputedStyle(stage);
    return { edge: style.getPropertyValue('--edge'), primary: style.getPropertyValue('--primary') };
  };

  // Width of the highlight. Moving bags get none, except the held one: each change paints two bags.
  function rimOf(bag) {
    if (!shown) return 0;
    if (bag === focused) return 3;
    return bag === marked || (bag === hovered && (bag === held || !isMoving())) ? 2 : 0;
  }

  // The bag at its final size with a thin rim, so that white bags show on white and black ones on dark.
  function paint(bag) {
    colors ??= inks();
    const ratio = window.devicePixelRatio;
    const factor = scale * ratio;
    const border = Math.ceil(2 * ratio);
    const { sprite } = bag;
    sprite.width = Math.ceil(bag.width * factor) + 2 * border;
    sprite.height = Math.ceil(bag.height * factor) + 2 * border;
    sprite.style.width = `${sprite.width / ratio}px`;
    sprite.style.height = `${sprite.height / ratio}px`;
    // The center of the bag is the point that moves and turns.
    bag.middle = { x: border / ratio + bag.width * scale / 2, y: border / ratio + bag.height * scale / 2 };
    sprite.style.transformOrigin = `${bag.middle.x}px ${bag.middle.y}px`;
    const c = sprite.getContext('2d');
    c.translate(border, border);
    trace(c, bag.corners, factor);
    c.strokeStyle = colors.edge;
    c.lineWidth = 1.5 * ratio; // half of it is behind the bag
    c.lineJoin = 'round';
    c.stroke();
    if (bag.image.naturalWidth) {
      c.imageSmoothingQuality = 'high';
      c.drawImage(bag.image, 0, 0, bag.width * factor, bag.height * factor);
    } else {
      c.fillStyle = '#999';
      c.fill();
    }
    bag.rim = rimOf(bag);
    if (bag.rim) {
      trace(c, bag.corners, factor);
      c.lineWidth = bag.rim * ratio;
      c.strokeStyle = colors.primary;
      c.stroke();
    }
    bag.stale = false;
    bag.painted = scale;
    if (bag.at) move(bag);
  }

  // Paints stale bags a few at a time, so that no frame has to wait for all of them. A bag
  // that is shown meanwhile keeps its old picture, scaled to its size.
  let painting = 0, waiting = [];
  function paintAhead() {
    if (!painting) painting = requestAnimationFrame(paintSome);
  }

  function paintSome() {
    painting = 0;
    const stale = bags.filter(bag => bag.stale && bag.ready);
    stale.slice(0, BATCH).forEach(paint);
    if (stale.length > BATCH) {
      paintAhead();
    } else {
      waiting.forEach(done => done());
      waiting = [];
    }
  }

  // Resolves when all loaded bags are painted.
  function prepare() {
    return new Promise(done => {
      waiting.push(done);
      paintAhead();
    });
  }

  // The bags that lie in the page twice: as an image on the wall and as a sprite.
  bags.forEach(bag => {
    bag.sprite = document.createElement('canvas');
    sprites.append(bag.sprite);
  });

  // How far a turned bag reaches from its center, in CSS pixels.
  function extent(bag, angle) {
    const cos = Math.cos(angle) * scale, sin = Math.sin(angle) * scale;
    const corners = bag.corners.map(([x, y]) => [x - bag.width / 2, y - bag.height / 2]);
    const xs = corners.map(([x, y]) => x * cos - y * sin);
    const ys = corners.map(([x, y]) => x * sin + y * cos);
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
  }

  // Where the bag is drawn, `blend` of the way from the last physics step to this one.
  function placeOf(bag, blend = 1) {
    let x = bag.lastX + (bag.x - bag.lastX) * blend;
    let y = bag.lastY + (bag.y - bag.lastY) * blend;
    let angle = bag.lastAngle + (bag.angle - bag.lastAngle) * blend;
    x *= unit;
    y *= unit;
    const left = bag.glide && 1 - (pile.time - bag.glide.since) / GLIDE;
    if (left > 0) {
      const share = left * left * (3 - 2 * left);
      x += bag.glide.x * share;
      y += bag.glide.y * share;
      angle += bag.glide.angle * share;
    }
    return { x, y, angle };
  }

  function move(bag) {
    const { x, y, angle } = bag.at;
    const factor = scale === bag.painted ? '' : ` scale(${scale / bag.painted})`;
    const shift = `translate(${(x - bag.middle.x).toFixed(2)}px, ${(y - bag.middle.y).toFixed(2)}px) rotate(${angle.toFixed(4)}rad)${factor}`;
    if (shift === bag.shift) return; // most bags lie still
    bag.shift = shift;
    bag.sprite.style.transform = shift;
  }

  function draw(blend = 1) {
    for (const bag of bags) {
      bag.at = placeOf(bag, blend);
      if (!bag.painted || bag.rim !== rimOf(bag)) paint(bag);
      else move(bag);
    }
  }

  // --- Running ---

  function tick(now) {
    frame = 0;
    const elapsed = previous === undefined ? 1 / 60 : (now - previous) / 1000;
    previous = now;
    if (swinging) {
      swinging.time += elapsed * 1000;
      const { angleOf, duration, time, done } = swinging;
      bags.forEach(bag => pile.turnTo(bag, angleOf(bag, Math.min(time, duration))));
      if (time >= duration) {
        swinging = null;
        done();
      }
      show(1);
      return;
    }
    // Without a limit a slow frame would make the next one slow too: a slow device shows a slower fall instead.
    late = Math.min(late + elapsed, MOST_STEPS * STEP);
    const start = performance.now();
    let moving = true, parts = 0;
    while (moving && late >= STEP && parts < MOST_PARTS && performance.now() - start < MOST_TIME) {
      late -= STEP;
      moving = pile.step() || isGliding();
      parts += pile.parts;
    }
    if (moving) show(Math.min(late / STEP, 1));
    else rest();
  }

  function show(blend) {
    schedule(); // first: draw() asks whether the bags move
    findHovered();
    draw(blend);
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(tick);
  }

  // Starts the loop if it does not run.
  function wake() {
    if (frame) return;
    previous = undefined;
    schedule();
  }

  function halt() {
    cancelAnimationFrame(frame);
    frame = 0;
    swinging = null;
    settling++;
    computing = false;
    letGo();
    onStir();
  }

  const isMoving = () => shown && (computing || frame !== 0);

  // Everything sleeps: draw once more and stop. Nothing runs until the next input.
  function rest() {
    bags.forEach(bag => {
      const w = bag.width * scale, h = bag.height * scale;
      Object.assign(bag.link.style, {
        left: `${bag.x * unit - w / 2}px`,
        top: `${bag.y * unit - h / 2}px`,
        width: `${w}px`,
        height: `${h}px`,
        transform: `rotate(${bag.angle}rad)`,
      });
    });
    findHovered();
    draw();
    if (hovered || focused) onPoint(hovered || focused);
  }

  // The bags fall from their places on the ordered wall, `starts`. A bag that is `seen`
  // elsewhere, because it was still on its way to the wall, glides over to its fall: bags
  // on their way overlap, and the physics could not separate them.
  function fall(starts, seen) {
    restart(starts, seen);
  }

  function restart(starts, seen, floating) {
    halt();
    shown = true;
    reset(starts, seen, floating);
    schedule();
    draw();
  }

  // Shows the bags of the ordered wall as floating ones, in the same places.
  function lift(starts) {
    shown = true;
    reset(starts, undefined, true);
    rest();
  }

  // Turns the floating bags in place. `angleOf` gives the angle of a bag after some ms.
  // Resolves at the end, or never when something else moves the bags before.
  function swing(angleOf, duration) {
    onStir();
    return new Promise(done => {
      swinging = { angleOf, duration, done, time: 0 };
      wake();
    });
  }

  // Turns gravity on for floating bags, which fall from where they are. `spins`: how fast they turn.
  function letFall(spins) {
    onStir();
    swinging = null;
    pile.letFall(spins);
    wake();
  }

  // Turns gravity off: the bags stay where they are.
  function letFloat() {
    onStir();
    swinging = null;
    pile.letFloat();
    wake();
  }

  // True when the physics is far too slow here, as in a browser without a JIT compiler. Times
  // a fall of copies of the bags from `starts`, one step per frame. The fastest one counts:
  // others may be slow for other reasons, and browsers need a few steps to speed up.
  async function isTooSlow(starts) {
    const copies = new Map([...inUnits(starts)].map(([bag, at]) => [{ ...bag }, at]));
    const test = createPile([...copies.keys()], width / unit, height / unit, copies);
    let fastest = Infinity;
    for (let i = 0; i < TRIALS && fastest > TOO_SLOW; i++) {
      await new Promise(requestAnimationFrame);
      const start = performance.now();
      test.step();
      fastest = Math.min(fastest, performance.now() - start);
    }
    return fastest > TOO_SLOW;
  }

  // The same fall, computed without showing it. Yields regularly to keep the page
  // responsive. `reveal` runs just before the finished pile is drawn. Resolves to true
  // then, or to false when something else has started in the meantime.
  let settling = 0, computing = false;
  async function settle(starts, reveal) {
    halt();
    const run = settling;
    computing = true;
    await Promise.all(bags.map(({ image }) => image.decode().catch(() => {})));
    if (run !== settling) return false;
    reset(starts);
    let pause = performance.now();
    while (pile.step()) {
      if (performance.now() - pause > 30) {
        await new Promise(resolve => setTimeout(resolve));
        if (run !== settling) return false;
        pause = performance.now();
      }
    }
    await prepare();
    if (run !== settling) return false;
    computing = false;
    shown = true;
    reveal();
    rest();
    return true;
  }

  // Ends the pile. Returns the places of its bags.
  function leave() {
    halt();
    const places = shown && new Map(bags.map(bag => [bag, placeOf(bag)]));
    shown = false;
    hovered?.link.classList.remove('under');
    hovered = focused = null;
    clearLinks();
    return places;
  }

  // --- Pointer and keyboard ---

  function bagAt(x, y) {
    const point = new Vec2(x / unit, y / unit);
    return bags.find(bag => {
      for (let f = bag.body.getFixtureList(); f; f = f.getNext()) if (f.testPoint(point)) return true;
      return false;
    }) || null;
  }

  function findHovered() {
    if (held) return false;
    let bag = null;
    if (pointer) {
      const box = stage.getBoundingClientRect();
      bag = bagAt(pointer.x - box.left, pointer.y - box.top);
    }
    if (bag === hovered) return false;
    hovered?.link.classList.remove('under');
    bag?.link.classList.add('under');
    hovered = bag;
    if (!isMoving()) onPoint(hovered);
    return true;
  }

  function redraw() {
    if (shown && !computing && !frame) draw();
  }

  function point(event) {
    pointer = event && event.pointerType === 'mouse' ? { x: event.clientX, y: event.clientY } : null;
    if (shown && !computing && findHovered()) redraw();
  }
  stage.addEventListener('pointermove', event => {
    if (press?.id === event.pointerId) follow(event);
    if (!held) point(event);
  });
  stage.addEventListener('pointerleave', () => point(null));
  window.addEventListener('scroll', () => { if (pointer && shown && !computing && findHovered()) redraw(); }, { passive: true });

  // --- Dragging ---
  // Mouse and pen: press and move. Touch: hold a bag for a moment first, because a
  // finger that moves at once scrolls the page.

  const DISTANCE = 5; // CSS pixels that the mouse moves before a click becomes a drag
  const HOLD = 250; // ms
  const FLICK = 50; // ms before the release that set the speed of a throw
  const PAUSE = 80; // ms without a movement after which the hand has stopped

  function toPile({ x, y }) {
    const box = stage.getBoundingClientRect();
    return [(x - box.left) / unit, (y - box.top) / unit];
  }

  function pickUp() {
    if (!press) return;
    const lifted = onLift();
    if (lifted) {
      reset(lifted.places, lifted.seen, lifted.floating);
      shown = true;
    }
    held = press.bag;
    sprites.append(held.sprite); // on top
    dragged = true;
    stage.classList.add('dragging');
    onStir();
    stage.setPointerCapture(press.id);
    // The bag may have fallen on since the press: hold it where it was touched.
    const { x, y } = press.spot ? held.body.getWorldPoint(press.spot) : press.start;
    pile.grab(held, x, y);
    pile.drag(...toPile(press));
    wake();
  }

  // The bag keeps the velocity of the hand, { x, y } in CSS pixels per ms.
  function letGo(velocity = { x: 0, y: 0 }) {
    clearTimeout(press?.timer);
    press = null;
    if (!held) return;
    held = null;
    stage.classList.remove('dragging');
    pile.drop(velocity.x * 1000 / unit, velocity.y * 1000 / unit);
  }

  // Over the last moment before the release. A hand that stopped sends no events, so what
  // lies before a pause does not count, and a pause before the release means no throw.
  function velocityOf({ trail }, now) {
    const to = trail.at(-1);
    if (now - to.time > PAUSE) return undefined;
    let i = trail.length - 1;
    while (i > 0 && to.time - trail[i].time < FLICK && trail[i].time - trail[i - 1].time < PAUSE) i--;
    const from = trail[i];
    const time = Math.max(to.time - from.time, 8); // events of the same moment would give any speed
    return { x: (to.x - from.x) / time, y: (to.y - from.y) / time };
  }

  const sampleOf = event => ({ x: event.clientX, y: event.clientY, time: event.timeStamp });

  function follow(event) {
    const moved = Math.hypot(event.clientX - press.startX, event.clientY - press.startY);
    press.x = event.clientX;
    press.y = event.clientY;
    // The browser sends one event per frame. A slow frame hides many movements in it.
    const events = event.getCoalescedEvents?.() || [];
    press.trail.push(...(events.length ? events : [event]).map(sampleOf));
    press.trail.splice(0, press.trail.length - 100);
    if (held) pile.drag(...toPile(press));
    else if (event.pointerType !== 'touch' && moved > DISTANCE) pickUp();
    else if (event.pointerType === 'touch' && moved > 2 * DISTANCE) letGo(); // a scroll
  }

  stage.addEventListener('pointerdown', event => {
    if (!event.isPrimary) return;
    dragged = false;
    if (computing || event.button !== 0) return;
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    const [x, y] = toPile({ x: event.clientX, y: event.clientY });
    const bag = shown ? bagAt(x * unit, y * unit) : bags.find(({ link }) => link.contains(event.target));
    if (!bag) return;
    press = {
      bag, id: event.pointerId, x: event.clientX, y: event.clientY, startX: event.clientX, startY: event.clientY,
      trail: [sampleOf(event)],
      start: { x, y },
      spot: shown && Vec2.clone(bag.body.getLocalPoint(new Vec2(x, y))), // a bag on the wall does not move
      timer: event.pointerType === 'touch' ? setTimeout(pickUp, HOLD) : 0,
    };
  });
  stage.addEventListener('pointerup', event => {
    if (press?.id === event.pointerId) letGo(velocityOf(press, event.timeStamp));
  });
  stage.addEventListener('pointercancel', event => { if (press?.id === event.pointerId) letGo(); });
  // A touch first belongs to the touched element, which loses it when the stage takes it over.
  stage.addEventListener('lostpointercapture', event => {
    if (event.target === stage && press?.id === event.pointerId) letGo();
  });
  // The images inside the links would start the browser's own drag and drop.
  stage.addEventListener('dragstart', event => event.preventDefault());
  // The page must not scroll under a held bag, nor open a menu for a long press.
  stage.addEventListener('touchmove', event => { if (held) event.preventDefault(); }, { passive: false });
  stage.addEventListener('contextmenu', event => { if (held || press?.timer) event.preventDefault(); });
  // The end of a drag is not a click.
  stage.addEventListener('click', event => {
    if (!dragged) return;
    dragged = false;
    event.preventDefault();
    event.stopPropagation();
  }, true);

  // Touch: the sprite itself is tapped, because no link lies under the finger.
  sprites.addEventListener('click', event => {
    if (isMoving()) return;
    const box = stage.getBoundingClientRect();
    const bag = bagAt(event.clientX - box.left, event.clientY - box.top);
    if (!bag) return;
    event.stopPropagation(); // the click on the link takes its place
    bag.link.click();
  });

  bags.forEach(bag => {
    bag.link.addEventListener('focus', () => {
      if (!shown || !bag.link.matches(':focus-visible')) return;
      focused = bag;
      redraw();
    });
    bag.link.addEventListener('blur', () => {
      if (focused === bag) focused = null;
      redraw();
    });
  });

  // --- Theme ---

  new MutationObserver(() => {
    colors = null;
    bags.forEach(bag => { bag.stale = true; });
    paintAhead();
  }).observe(root, { attributeFilter: ['data-theme'] });

  // The image of the bag has loaded, or failed to.
  function ready(bag) {
    bag.ready = bag.stale = true;
    paintAhead();
  }

  // The window rectangle of a bag at rest.
  function boxOf(bag) {
    const box = stage.getBoundingClientRect();
    const { left, right, top, bottom } = extent(bag, bag.angle);
    return new DOMRect(box.left + bag.x * unit + left, box.top + bag.y * unit + top, right - left, bottom - top);
  }

  // Outlines one bag, or none.
  function mark(bag) {
    marked = bag;
    redraw();
  }

  return {
    resize, prepare, ready, isTooSlow, lift, swing, fall, restart, letFall, letFloat, settle, leave, boxOf, mark, isMoving,
    get shown() { return shown; },
    get computing() { return computing; },
    get floating() { return floats(); },
  };
}
