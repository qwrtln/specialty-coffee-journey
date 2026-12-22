// The falling bags of the bag wall, without any drawing.
//
// Units: one physics unit is UNIT millimeters, which makes a typical bag 2.4
// units high, the size Box2D is tuned for. y points down; the origin is the
// top left corner of the page.
//
// All bags are there from the start and fall from their places on the ordered wall.
//
// The engine lets a pile sleep only as a whole, which a pile of 131 jammed bags
// never does, and a deep pile sinks into itself under its weight. So bags are
// frozen one by one, from the bottom up: a bag that lies still on frozen bags
// becomes static. While bags are still falling only buried bags freeze, so
// that the surface keeps reacting to what lands on it.
//
// Dragging: a bag that is taken stirs the pile. Its neighbors thaw, and a thawed
// bag that really moves thaws the ones that lean on it, and so on. Whatever does
// not move freezes again.
//
// The taken bag stays solid. It is pulled with limited force, so it pushes loose
// bags aside but can get stuck under a heavy pile. Bags within PUSH contacts of
// it thaw, because frozen ones would not give way at all.
//
// Throwing: a released bag keeps the speed of the hand. A flung bag, and any bag it
// hits, may be faster than a falling one. Steps are then split, so that no bag
// jumps over another one, and frozen bags thaw just before the hit.
//
// Floating: without gravity the bags stay where they are. They can be dragged, push each
// other, slow down and stop. Nothing freezes. letFall() and letFloat() turn gravity on and off.

import { World, Vec2, Polygon, Box, AABB, MouseJoint, testOverlap } from './planck.min.js';

export const UNIT = 85;
export const STEP = 1 / 120; // at 1 / 60 the bags sink into each other

const GRAVITY = 45;
const FASTEST = 21; // terminal speed; keeps a step below the thickness of a bag, see also FLUNG
const STILL = 0.06; // distance that a bag may get while it lies still: about 2 px. A squeezed bag trembles on the spot.
const PATIENCE = 0.25; // seconds a bag must lie still before it freezes
const LIFT = 0.12; // see thawAround
const PRESSED = 0.02; // overlap that a frozen bag may keep; the engine itself allows 0.015
const STIRRED = 0.03; // movement after which a thawed bag thaws its neighbors: about 1 px
const IMPACT = 8; // speed at which a stirred bag also thaws what it hits
const CROWD = 30; // most bags that move at once after a drag: a tall pile that moves as a whole crushes itself
const FRICTION = 0.35;
const SLIP = 0; // friction of the taken bag, so that it slides out of a pile
const PUSH = 6; // see above
const FLUNG = 300; // fastest speed of a taken or thrown bag, and of those it hits
const LEAP = 2; // how much farther than a falling bag a flung one may move at once
const SPIN = 12; // fastest turn of a thrown bag, radians per second
const PULL = 700; // strongest pull on a dragged bag, per unit of its mass
const DRAG = 4; // damping that stops floating bags, per second
const AT_REST = 0.001; // movement per step below which a floating bag has stopped
const BURIED = 3; // units of pile above a bag that freezes while others still fall
const VELOCITY = 8; // solver iterations
const POSITION = 4;

// `places` maps bags to { x, y, angle, spin, velocity }: they start there. `spin` is their
// turning speed. A bag that lies deep in another one starts at the nearest clear place.
export function createPile(bags, width, height, places, { floating = false } = {}) {
  // Without the engine's continuous collision: it is made for bullets and very
  // slow next to many static bodies. FASTEST does its job here.
  const world = new World({ gravity: new Vec2(0, floating ? 0 : GRAVITY), allowSleep: false, continuousPhysics: false });
  const thick = 5;
  const walls = world.createBody();
  const anchor = world.createBody(); // for the joint: bodies that it connects do not collide
  walls.createFixture(new Box(width / 2 + thick, thick, new Vec2(width / 2, height + thick)), { friction: 0.6 });
  walls.createFixture(new Box(thick, height, new Vec2(-thick, height / 2)), { friction: 0.1 });
  walls.createFixture(new Box(thick, height, new Vec2(width + thick, height / 2)), { friction: 0.1 });

  const ceiling = walls.createFixture(new Box(width / 2 + thick, thick, new Vec2(width / 2, -thick)), { friction: 0.1 });

  let time = 0, nextThaw = 0;
  let landed = 0; // roughly when the last bag arrives below
  let checks = 4;
  let parts = 1; // of the last step
  let held = null, joint = null;
  bags.forEach(bag => { bag.calm = 0; bag.frozen = bag.stirred = bag.flung = false; });

  function remember(bag) {
    const { x, y } = bag.body.getPosition();
    bag.lastX = bag.x;
    bag.lastY = bag.y;
    bag.lastAngle = bag.angle;
    bag.x = x;
    bag.y = y;
    bag.angle = bag.body.getAngle();
  }

  function setDamping(bag) {
    bag.body.setLinearDamping(floating ? DRAG : 0.1);
    bag.body.setAngularDamping(floating ? DRAG : 0.4);
  }

  // Falling bags turn a little, or they would land in straight columns.
  const turn = () => (Math.random() - 0.5) * 3;

  // The convex parts of a bag, smaller by `factor`.
  function shapesOf(bag, factor = 1) {
    return bag.parts.map(part => new Polygon(part.map(i => new Vec2(
      (bag.corners[i][0] - bag.width / 2) / UNIT * factor,
      (bag.corners[i][1] - bag.height / 2) / UNIT * factor,
    ))));
  }

  function place(bag, { x, y, angle, spin = floating ? 0 : turn(), velocity = { x: 0, y: 0 } }) {
    bag.body = world.createBody({
      type: 'dynamic',
      position: new Vec2(x, y),
      angle,
      linearVelocity: new Vec2(velocity.x, velocity.y),
      angularVelocity: spin,
      userData: bag,
    });
    setDamping(bag);
    shapesOf(bag).forEach(shape => {
      bag.body.createFixture(shape, { density: 1, friction: FRICTION, restitution: 0.08 });
    });
    remember(bag);
    remember(bag);
    bag.spot = { x, y, angle };
  }

  // Puts the bag there at once, without any motion in between.
  function turnTo(bag, angle, x = bag.x, y = bag.y) {
    bag.body.setTransform(new Vec2(x, y), angle);
    remember(bag);
    remember(bag);
    bag.spot = { x, y, angle };
  }

  // Height of the resting pile (smallest y) per unit of width.
  function surface() {
    const tops = new Array(Math.ceil(width) + 1).fill(Infinity);
    for (const bag of bags) {
      if (!bag.frozen && bag.calm === 0) continue;
      const from = Math.max(0, Math.floor(bag.x - 0.8)), to = Math.min(width, bag.x + 0.8);
      for (let i = from; i <= to; i++) tops[i] = Math.min(tops[i], bag.y);
    }
    return tops;
  }

  function isPressed(contact) {
    const { pointCount, separations } = contact.getWorldManifold(null);
    for (let i = 0; i < pointCount; i++) if (separations[i] < -PRESSED) return true;
    return false;
  }

  function setFriction(bag, friction) {
    for (let f = bag.body.getFixtureList(); f; f = f.getNext()) f.setFriction(friction);
    for (let edge = bag.body.getContactList(); edge; edge = edge.next) edge.contact.resetFriction();
  }

  function thaw(bag) {
    bag.frozen = false;
    bag.calm = 0;
    bag.spot = { x: bag.x, y: bag.y, angle: bag.angle };
    bag.body.setDynamic();
  }

  // `steps` counts the contacts between this bag and the taken one.
  function stir(bag, steps = Infinity) {
    bag.steps = steps;
    if (bag.frozen) thaw(bag);
    bag.stirred = true;
    bag.from = { x: bag.x, y: bag.y, angle: bag.angle };
  }

  // Bags whose parts are within `margin` of this bag's box, with the shapes that are there.
  function near(bag, margin, visit) {
    for (let f = bag.body.getFixtureList(); f; f = f.getNext()) {
      const { lowerBound: a, upperBound: b } = f.getAABB(0);
      world.queryAABB(new AABB(new Vec2(a.x - margin, a.y - margin), new Vec2(b.x + margin, b.y + margin)), other => {
        const owner = other.getBody().getUserData();
        return !owner || owner === bag || visit(owner, other, f);
      });
    }
  }

  // Limits the speeds. Returns the parts that the next step needs.
  function limit(falling) {
    let highest = FASTEST;
    for (const bag of falling) {
      const v = bag.body.getLinearVelocity();
      const speed = Math.hypot(v.x, v.y);
      if (speed <= FASTEST) bag.flung = false;
      const fastest = bag === held || bag.flung ? FLUNG : FASTEST;
      if (speed > fastest) bag.body.setLinearVelocity(new Vec2(v.x * fastest / speed, v.y * fastest / speed));
      highest = Math.max(highest, Math.min(speed, fastest));
    }
    return Math.ceil(highest / FASTEST / LEAP);
  }

  // Bags in the way of a flung bag take part in the hit. A frozen one would stop it dead.
  function clearWay() {
    const flung = bags.filter(bag => bag.flung);
    if (!flung.length) return;
    let room = CROWD - bags.filter(bag => bag.stirred).length;
    for (const bag of flung) {
      near(bag, 0.2, other => {
        if (other.frozen && room > 0) stir(other), room--;
        if (!other.frozen) other.flung = true;
        return true;
      });
    }
  }

  // True when nothing is right below the bag: what carried it slipped away too fast to be noticed.
  function hangs(bag) {
    const { p, q } = bag.body.getTransform();
    const lower = { p: new Vec2(p.x, p.y + 0.04), q };
    let carried = false;
    for (let f = bag.body.getFixtureList(); f; f = f.getNext()) if (f.getAABB(0).upperBound.y > height - 0.06) return false;
    near(bag, 0.04, (other, theirs, mine) => {
      if (testOverlap(mine.getShape(), 0, theirs.getShape(), 0, lower, other.body.getTransform())) carried = true;
      return !carried;
    });
    return !carried;
  }

  // Passes the movement of a stirred bag on to its frozen neighbors. `room` is
  // how many may still thaw; the others wait, and the bag stays awake for them.
  function spread(bag, room) {
    bag.owes = false;
    const { from } = bag;
    const shifted = Math.hypot(bag.x - from.x, bag.y - from.y) + Math.abs(bag.angle - from.angle) > STIRRED;
    const v = bag.body.getLinearVelocity();
    const fast = Math.hypot(v.x, v.y) > IMPACT;
    // The list also has neighbors that are close but do not touch.
    for (let edge = bag.body.getContactList(); edge; edge = edge.next) {
      const other = edge.other.getUserData();
      if (!other?.frozen) continue;
      const touching = edge.contact.isTouching();
      if (shifted && other.y < bag.y) {
        if (room > 0) stir(other, bag.steps + 1), room--;
        else bag.owes = true;
      } else if (room > 0 && touching && (fast || (held && bag.steps < PUSH))) stir(other, bag.steps + 1), room--;
    }
    // Count from here again, or two bags at rest would keep waking each other.
    if (shifted && !bag.owes) bag.from = { x: bag.x, y: bag.y, angle: bag.angle };
    return room;
  }

  // A bag wedged into frozen neighbors cannot get out by itself: let them give way.
  function thawAround(bag) {
    for (let edge = bag.body.getContactList(); edge; edge = edge.next) {
      const other = edge.other.getUserData();
      if (!other || !edge.contact.isTouching() || !isPressed(edge.contact)) continue;
      if (other.frozen) {
        thaw(other);
      } else if (other.y > bag.y) {
        // Hooked into each other, which pushing cannot undo: lift the upper one by a few pixels.
        const { x, y } = bag.body.getPosition();
        bag.body.setTransform(new Vec2(x + (x - other.x) * 0.05, y - LIFT), bag.angle);
        return;
      }
    }
  }

  // True when everything that carries this bag is frozen and no neighbor is
  // pressed into it. `loose` accepts any frozen neighbor.
  function isCarried(bag, loose) {
    let carried = false;
    for (let edge = bag.body.getContactList(); edge; edge = edge.next) {
      if (!edge.contact.isTouching() || edge.contact.getFixtureA() === ceiling || edge.contact.getFixtureB() === ceiling) continue;
      if (isPressed(edge.contact)) return false;
      const other = edge.other.getUserData();
      if (!other || other.frozen) carried = true;
      else if (!loose && other.y > bag.y) return false;
    }
    return carried;
  }

  function freeze(falling) {
    const tops = surface();
    const settling = time > landed;
    const loose = settling && time - landed > 1;
    const hopeless = settling && time - landed > 3.5;
    if (settling && !hopeless && time >= nextThaw) {
      falling.forEach(thawAround);
      nextThaw = time + 0.5;
    }
    for (const bag of falling) {
      const radius = Math.hypot(bag.width, bag.height) / 2 / UNIT;
      const { spot } = bag;
      const moved = Math.hypot(bag.x - spot.x, bag.y - spot.y) + Math.abs(bag.angle - spot.angle) * radius;
      // Be less strict as time passes, or a jammed bag would tremble forever.
      if (moved < STILL * (settling ? 1 + time - landed : 1)) {
        bag.calm += STEP;
      } else {
        bag.calm = 0;
        bag.spot = { x: bag.x, y: bag.y, angle: bag.angle };
      }
      if (bag.calm < PATIENCE || bag === held || (bag.stirred && bag.owes)) continue;
      if (!settling && tops[Math.max(0, Math.floor(bag.x))] > bag.y - BURIED) continue;
      if (!hopeless && !isCarried(bag, loose)) continue;
      bag.frozen = true;
      bag.stirred = false;
      bag.body.setStatic();
      bag.lastX = bag.x;
      bag.lastY = bag.y;
      bag.lastAngle = bag.angle;
    }
  }

  // True while a floating bag is held or still moves. Bags that have stopped sleep, which
  // costs nothing; the engine wakes them when something pushes them.
  function drifts() {
    for (const bag of bags) {
      const moved = Math.hypot(bag.x - bag.lastX, bag.y - bag.lastY) + Math.abs(bag.angle - bag.lastAngle);
      bag.calm = moved < AT_REST ? bag.calm + STEP : 0;
      if (bag.calm >= PATIENCE && bag !== held && bag.body.isAwake()) bag.body.setAwake(false);
    }
    return held !== null || bags.some(bag => bag.calm < PATIENCE);
  }

  // True when the bag, moved by (dx, dy), would lie inside the page and not deep in another
  // bag. Small overlaps do not count: the engine presses them apart. `core` is the bag
  // without its outer part.
  function isClear(bag, core, dx, dy) {
    const { p, q } = bag.body.getTransform();
    const moved = { p: new Vec2(p.x + dx, p.y + dy), q };
    for (const shape of core) {
      const box = new AABB();
      shape.computeAABB(box, moved, 0);
      const { lowerBound: low, upperBound: high } = box;
      if (low.x < 0 || low.y < 0 || high.x > width || high.y > height) return false;
      let clear = true;
      world.queryAABB(box, other => {
        const body = other.getBody(), owner = body.getUserData();
        if (owner && owner !== bag && testOverlap(shape, 0, other.getShape(), 0, moved, body.getTransform())) clear = false;
        return clear;
      });
      if (!clear) return false;
    }
    return true;
  }

  // Moves the bag to the nearest clear place, searched in growing circles.
  function clearUp(bag) {
    const core = shapesOf(bag, 0.85);
    for (let radius = 0; radius < Math.hypot(width, height); radius += 0.25) {
      const count = Math.min(24, 1 + Math.floor(radius * 12));
      for (let i = 0; i < count; i++) {
        const dx = radius * Math.cos(i / count * 2 * Math.PI), dy = radius * Math.sin(i / count * 2 * Math.PI);
        if (!isClear(bag, core, dx, dy)) continue;
        if (radius > 0) turnTo(bag, bag.angle, bag.x + dx, bag.y + dy);
        return;
      }
    }
  }

  places.forEach((at, bag) => {
    place(bag, at);
    clearUp(bag);
    if (floating && !at.velocity) bag.body.setAwake(false); // lies still, see drifts()
  });
  landed = 0.5 + height / FASTEST;

  return {
    get time() { return time; },
    get parts() { return parts; },
    get floating() { return floating; },
    turnTo,
    // Turns gravity on. A held bag stays in the hand. `spins`: how fast the bags turn already.
    letFall(spins = new Map()) {
      floating = false;
      world.setGravity(new Vec2(0, GRAVITY));
      bags.forEach(bag => {
        setDamping(bag);
        bag.calm = 0;
        bag.body.setAwake(true);
        if (bag === held) return;
        bag.stirred = false;
        bag.body.setAngularVelocity(spins.get(bag) ?? bag.body.getAngularVelocity() + turn());
      });
      held?.body.setAngularDamping(4);
      landed = time + 0.5 + height / FASTEST;
    },
    // Turns gravity off. The bags slow down and stay where they are.
    letFloat() {
      floating = true;
      world.setGravity(new Vec2(0, 0));
      bags.forEach(bag => {
        if (bag.frozen) thaw(bag);
        bag.calm = 0;
        bag.body.setAwake(true);
        setDamping(bag);
      });
      held?.body.setAngularDamping(4);
    },
    // Takes hold of a bag at a point of the pile. It follows drag() until drop().
    grab(bag, x, y) {
      this.drop();
      held = bag;
      stir(bag, 0);
      near(bag, 0.1, other => {
        if (other.frozen) stir(other, 1);
        return true;
      });
      joint = world.createJoint(new MouseJoint(
        { maxForce: PULL * bag.body.getMass(), frequencyHz: 6, dampingRatio: 1 }, anchor, bag.body, new Vec2(x, y)));
      bag.body.setAngularDamping(4);
      setFriction(bag, SLIP);
    },
    drag(x, y) {
      joint?.setTarget(new Vec2(Math.min(Math.max(x, 0), width), Math.min(Math.max(y, 0), height)));
    },
    // Lets go of the bag, which flies on with the velocity of the hand.
    drop(x = 0, y = 0) {
      if (!held) return;
      const { body } = held;
      const grip = joint.getAnchorB(), center = body.getWorldCenter();
      const armX = grip.x - center.x, armY = grip.y - center.y;
      const spin = (armX * y - armY * x) / (body.getInertia() / body.getMass() + armX * armX + armY * armY);
      body.setLinearVelocity(new Vec2(x, y));
      body.setAngularVelocity(Math.min(Math.max(spin, -SPIN), SPIN));
      held.flung = true;
      world.destroyJoint(joint);
      setDamping(held);
      setFriction(held, FRICTION);
      held = joint = null;
      checks = 4;
      bags.forEach(bag => { bag.steps = Infinity; });
      landed = time + 0.5;
    },
    // Advances by STEP seconds. Returns false once every bag is at rest.
    step() {
      const falling = bags.filter(bag => !bag.frozen);
      parts = limit(falling);
      for (let i = 0; i < parts; i++) {
        clearWay();
        world.step(STEP / parts, VELOCITY, POSITION);
      }
      time += STEP;
      falling.forEach(remember);
      if (floating) return drifts();
      if (held) landed = time;
      let room = CROWD - falling.filter(bag => bag.stirred).length;
      for (const bag of falling) if (bag.stirred) room = spread(bag, room);
      freeze(falling);
      if (bags.some(bag => !bag.frozen)) return true;
      // A few rounds only: a bag wedged between two others hangs for good reason.
      const hanging = checks-- > 0 ? bags.filter(hangs) : [];
      hanging.forEach(bag => stir(bag));
      // Not from zero again: a bag that cannot rest would tremble for half a minute.
      if (hanging.length) landed = time - 2;
      return hanging.length > 0;
    },
  };
}
