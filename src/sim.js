// Game rules and physics, no drawing. Runs in the browser and in Node (test/).
// Units: metres, kilograms, seconds. Money is in thousands of VND.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('../vendor/planck.min.js'), require('./text.js'));
  else root.Sim = factory(root.planck, root.Texts);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (pl, Texts) {
  'use strict';
  const Vec2 = pl.Vec2;
  const DT = 1 / 60;

  // Every value that changes how the game feels is here.
  const TUNE = {
    gravity: 10,
    throttleRamp: 0.35,     // s from no gas to full gas
    suspensionDamping: 0.6,
    cargoFriction: 0.85,
    cargoBounce: 0.05,
    // rad: past this the bike has tipped over. A motorbike that rears up comes to rest on its tail at 1.2 to
    // 1.35, so it must be well below that; the steepest hill is about 0.3.
    flipAngle: 1,
    settleTime: 1.6,        // s after the finish line before counting
    tipRate: 0.3,           // on-time tip, share of the delivered value
    earlyTipRate: 0.5,      // the same when the trip beats the level's `early` time
    dropRate: 0.5,          // penalty for a loaded item that does not arrive, share of its value
    lateRate: 0.2,          // penalty for a late trip, share of the delivered value
    pushSpeed: 2.5,         // m/s: how slowly a vehicle rolls up to the police officer
    stuckSpeed: 0.5,        // m/s: without fuel or energy, a vehicle slower than this is held where it is
    spentDrag: 0.4,         // share of the braking that slows a vehicle without fuel or energy
    stuckTime: 0.5,         // s it stands there before the trip waits for help
    tiring: 0.012,          // energy (0 to 1) lost per second on the road
    tiredBelow: 0.3,        // energy under which the rider brakes and rides worse
    tiredBrake: 0.5,        // share of the braking left at no energy
    tiredSpeed: 0.75,       // share of the top speed left at no energy
    waterEnergy: 0.35,      // energy from one bottle
    engineSpeed: 1.15,      // upgraded engine: top speed and torque
    engineTorqueUp: 1.25,
    shocksHz: 0.7,          // upgraded shocks: softer springs, and straps fray less
    shocksWear: 0.6,
    brakesUp: 1.5,          // upgraded brakes
    strapPull: 90,          // N on each side when just tied
    strapStiffness: 1500,   // N/m
    strapDamping: 25,       // N·s/m
    strapBreak: 420,        // N: a side pulled harder than this snaps the strap
    // Tension alone does not punish speed: a fast bike skims over the bumps. So every bump
    // or hole taken above the safe speed also frays a strap; at 1 it snaps. Two straps
    // fray one after the other.
    strapSafeSpeed: 20 / 3.6, // m/s
    strapWear: 0.8,         // per m/s above the safe speed and per metre of bump height
    // Traffic police. Who meets them and what it costs is decided in shop.js.
    checkTime: 15,          // s on the clock of the trip that a check with a fine takes
    checkStand: 4,          // s the player really stands there
    checkBrake: 2.5,        // m/s²: how the vehicle slows down for the officer, soft enough for the goods
    checkSignal: 8,         // m: the officer signals at least this far ahead
  };

  const CAT = { GROUND: 1, BIKE: 2, WHEEL: 4, CARGO: 8, FALLEN: 16, GATE: 32 };
  const START_X = 4;
  const NUDGE = 0.18;         // m

  // Vehicles, goods and roads get their `name` from text.js, see addNames below.
  // Positions are local to the chassis body, whose origin is 0.6 m above the road.
  // rack: where cargo goes, `rear` and `front` are the heights of its end walls.
  // rider: the box the cargo can hit, a person or a cab.
  // loads: how many times the cargo list of a road is offered. fuelBurn: litres per second
  // at full gas. torque and brake: N·m, brake is per wheel.
  // limit: a load is bulky when it is higher than `top` above the road, or reaches more than `behind` past the rear
  // end of the rack. Next to the real law: docs/game-rules.md, #10.
  const VEHICLES = {
    xemay: {
      maxSpeed: 9.5, torque: 260, brake: 150, hz: 7, tank: 4, fuelBurn: 0.06, loads: 1,
      limit: { top: 2, behind: 0.5 },
      frame: { x: 0.05, hw: 0.75, hh: 0.1, density: 330 },
      rack: { x: -0.66, half: 0.66, top: 0.28, rear: 0.16, front: 0 },
      rider: { x: 0.17, y: 0.63, hw: 0.14, hh: 0.4, density: 220 },
      wheels: { r: 0.3, rear: -0.85, front: 0.9, density: 40 },
    },
    bagac: {
      maxSpeed: 9, torque: 520, brake: 300, hz: 6, tank: 7, fuelBurn: 0.1, loads: 2,
      limit: { top: 2.4, behind: 0.5 },
      frame: { x: 0, hw: 1.1, hh: 0.1, density: 480 },
      rack: { x: -0.95, half: 1.1, top: 0.3, rear: 0.24, front: 0.24 },
      rider: { x: 0.42, y: 0.65, hw: 0.14, hh: 0.4, density: 220 },
      wheels: { r: 0.3, rear: -1.2, front: 1.2, density: 60 },
    },
    tai: {
      maxSpeed: 10.5, torque: 2300, brake: 1200, hz: 4.5, tank: 20, fuelBurn: 0.28, loads: 3,
      limit: { top: 2.8, behind: 0.4 },
      frame: { x: 0.1, hw: 2, hh: 0.12, density: 700 },
      rack: { x: -0.65, half: 1.5, top: 0.4, rear: 0.4, front: 0.4 },
      rider: { x: 1.5, y: 0.8, hw: 0.55, hh: 0.68, density: 120 },
      wheels: { r: 0.42, rear: -1.3, front: 1.6, density: 80 },
    },
    ben: {
      maxSpeed: 9.5, torque: 4200, brake: 2300, hz: 4, tank: 30, fuelBurn: 0.42, loads: 4,
      limit: { top: 2.8, behind: 0.5 },
      frame: { x: 0.1, hw: 2.3, hh: 0.15, density: 1000 },
      rack: { x: -0.7, half: 1.8, top: 0.5, rear: 0.8, front: 0.8 },
      rider: { x: 1.75, y: 0.9, hw: 0.6, hh: 0.75, density: 150 },
      wheels: { r: 0.48, rear: -1.5, front: 1.85, density: 100 },
    },
  };
  const RACK = VEHICLES.xemay.rack, RIDER = VEHICLES.xemay.rider;

  // What the bike and the rider start a trip with. The market changes it (shop.js).
  // No fuel given means a full tank. rate: what the order pays, as a share of the price list in ITEMS.
  // burn: the fuel it uses, times this.
  // tips: the tip of the customer, times this.
  // clock: seconds the customer already waited, from a trip with the same order that was stopped halfway.
  // cargo: the kinds of goods of the order, null for the usual list of the road.
  // stock: how many goods of each kind the depot has left today, null for as many as the order wants.
  const KIT = { rate: 1, tips: 1, clock: 0, cargo: null, stock: null, vehicle: 'xemay', straps: 0, fuel: null, energy: 1, water: 0, engine: false, shocks: false, brakes: false, burn: 1 };

  // What makes a kind behave in its own way, each one only where it is given:
  // grip: friction instead of TUNE.cargoFriction. bounce: how much it jumps back, 0 to 1, instead of TUNE.cargoBounce.
  // low: how far the centre of its weight is below the middle, m. wind: N per (m/s)² of the wind of the ride, so it blows off.
  // fragile: N, a harder knock or a heavier load on top breaks it on the way. It stays on the vehicle and pays like a lost one.
  const ITEMS = {
    mi:   { w: 0.45, h: 0.32, mass: 7,  price: 40,  color: '#e4572e' },
    gao:  { w: 0.75, h: 0.26, mass: 25, price: 60,  color: '#efe3c2' },
    ga:   { w: 0.5,  h: 0.45, mass: 6,  price: 70,  color: '#c98b3c' },
    gas:  { r: 0.2,           mass: 14, price: 90,  color: '#3a7bd5' },
    mai:  { w: 0.35, h: 0.75, mass: 12, price: 110, color: '#f2c12e' },
    nem:  { w: 1.4,  h: 0.2,  mass: 9,  price: 120, color: '#8fc1e3' },
    tu:   { w: 0.55, h: 1.05, mass: 30, price: 200, color: '#d9dee2' },
    xi:   { w: 0.7,  h: 0.22, mass: 50, price: 90,  color: '#b8b2a7' },
    go:   { w: 1.2,  h: 0.28, mass: 35, price: 150, color: '#a9713f' },
    dua:   { r: 0.16,          mass: 6,  price: 45,  color: '#3f8f3a', bounce: 0.35 },
    bia:   { w: 0.42, h: 0.3,  mass: 17, price: 65,  color: '#d8a21b', grip: 1.4 },
    trung: { w: 0.48, h: 0.3,  mass: 8,  price: 75,  color: '#e8c9a0', fragile: 1100 },
    tac:   { w: 0.48, h: 0.95, mass: 24, price: 150, color: '#f08a1c', low: 0.3 },
    da:    { w: 0.7,  h: 0.25, mass: 32, price: 80,  color: '#bfe3f2', grip: 0.06 },
    bong:  { r: 0.3,           mass: 1,  price: 85,  color: '#e8447a', bounce: 0.5, wind: 0.12 },
    guong: { w: 1.1,  h: 0.14, mass: 13, price: 190, color: '#a8c8d0', fragile: 1000 },
  };

  // Road features: x is where it starts, measured from the start line.
  // cars: the vehicles that fit the road, all of them when missing.
  // check: where a vehicle stops for the police, a flat place between the features.
  const LEVELS = [
    {
      length: 110, limit: 19, early: 14, straps: 1, check: 49, cars: ['xemay', 'bagac'],
      cargo: ['gao', 'mi', 'mi', 'ga', 'gas', 'mai'],
      road: [
        { type: 'bump', x: 22, w: 1.2, h: 0.1 },
        { type: 'hole', x: 40, w: 1.1, h: 0.12 },
        { type: 'bump', x: 58, w: 1.2, h: 0.13 },
        { type: 'hill', x: 68, w: 22, h: 1.0 },
        { type: 'hole', x: 98, w: 1.2, h: 0.15 },
      ],
    },
    {
      length: 140, limit: 26, early: 17.5, straps: 1, check: 76, cars: ['xemay', 'bagac'],
      cargo: ['gao', 'gao', 'mi', 'mi', 'ga', 'nem', 'tu', 'mai'],
      road: [
        { type: 'hole', x: 20, w: 1.2, h: 0.14 },
        { type: 'gate', x: 34, h: 2.1 },
        { type: 'bump', x: 46, w: 1.2, h: 0.14 },
        { type: 'bump', x: 52, w: 1.2, h: 0.14 },
        { type: 'gate', x: 68, h: 2.1 },
        { type: 'hole', x: 84, w: 1.3, h: 0.18 },
        { type: 'hill', x: 94, w: 18, h: 1.2 },
        { type: 'gate', x: 124, h: 2.0 },
      ],
    },
    {
      length: 185, limit: 34, early: 22.5, straps: 2, check: 103,
      cargo: ['tu', 'tu', 'nem', 'gao', 'gas', 'gas', 'mai', 'ga', 'mi', 'mi'],
      road: [
        { type: 'bump', x: 18, w: 1.2, h: 0.14 },
        { type: 'hill', x: 30, w: 50, h: 4.2 },
        { type: 'hole', x: 88, w: 1.3, h: 0.18 },
        { type: 'hole', x: 94, w: 1.3, h: 0.18 },
        { type: 'gate', x: 112, h: 2.4 },
        { type: 'bump', x: 126, w: 1.2, h: 0.17 },
        { type: 'hill', x: 136, w: 14, h: 1.4 },
        { type: 'hole', x: 164, w: 1.5, h: 0.22 },
      ],
    },
    {
      length: 260, limit: 46, early: 31, straps: 2, check: 110,
      cargo: ['tu', 'nem', 'go', 'go', 'xi', 'xi', 'xi', 'gao', 'gas', 'mai', 'mi', 'mi'],
      road: [
        { type: 'hole', x: 24, w: 1.4, h: 0.18 },
        { type: 'hill', x: 36, w: 40, h: 3 },
        { type: 'bump', x: 90, w: 1.4, h: 0.17 },
        { type: 'bump', x: 97, w: 1.4, h: 0.17 },
        { type: 'hole', x: 122, w: 1.5, h: 0.22 },
        { type: 'hill', x: 134, w: 24, h: 2 },
        { type: 'hole', x: 176, w: 1.6, h: 0.24 },
        { type: 'hill', x: 190, w: 30, h: 2.6 },
        { type: 'bump', x: 236, w: 1.5, h: 0.2 },
      ],
    },
  ];

  function groundY(level, x) {
    let y = 0;
    for (const f of level.road) {
      if (f.type === 'gate') continue;
      const t = (x - START_X - f.x) / f.w;
      if (t <= 0 || t >= 1) continue;
      const wave = (1 - Math.cos(2 * Math.PI * t)) / 2;
      y += (f.type === 'hole' ? -f.h : f.h) * wave;
    }
    return y;
  }

  // Lowest gate of a level, or null: the player must stack below it.
  function clearance(level) {
    const gates = level.road.filter((f) => f.type === 'gate').map((f) => f.h);
    return gates.length ? Math.min(...gates) : null;
  }

  Texts.addNames(VEHICLES, 'car');
  Texts.addNames(ITEMS, 'item');
  Texts.addNames(LEVELS, 'road');

  function shapeOf(def) {
    return def.r ? pl.Circle(def.r) : pl.Box(def.w / 2, def.h / 2);
  }

  class Sim {
    constructor(levelIndex, kit) {
      this.level = LEVELS[levelIndex];
      this.kit = { ...KIT, ...kit };
      this.car = VEHICLES[this.kit.vehicle];
      this.fuel = this.kit.fuel ?? this.car.tank;
      this.energy = this.kit.energy;
      this.water = this.kit.water;
      this.snapped = 0;         // straps broken on this trip
      this.finishX = START_X + this.level.length;
      this.phase = 'load';      // load → drive → settle → done
      this.time = this.kit.clock; // driving time
      this.arriveTime = null;
      this.flipped = false;
      this.throttle = 0;
      this.stuck = null;        // 'fuel' or 'energy': stands on the road without it, and the clock waits for refill()
      this.standing = 0;
      this.settle = 0;
      this.flipTime = 0;
      this.crashSpeed = 0;      // m/s: the speed before the vehicle began to tip over, for the hospital bill
      // The police check of this trip, null without one: where, how far it has come (ahead → signal → standing → done),
      // and whether it ended with a fine.
      this.check = null;
      this.passed = new Set();  // bumps and holes the rear wheel has crossed
      this.events = [];         // read and cleared by the screen
      const offered = Array(this.car.loads).fill(this.kit.cargo || this.level.cargo).flat();
      this.cargo = offered.map((type, id) => ({ id, type, def: ITEMS[type], price: Math.round(ITEMS[type].price * this.kit.rate), body: null, fallen: false, broken: false, strap: null, wear: 0, size: null, seen: null }));
      this.landed = new Set();
      this.knocked = new Set(); // fragile goods that took too hard a knock in this step

      this.world = pl.World({ gravity: Vec2(0, -TUNE.gravity) });
      this.buildRoad();
      this.buildBike();
      this.world.on('begin-contact', (c) => {
        const a = c.getFixtureA().getBody(), b = c.getFixtureB().getBody();
        const other = a === this.ground ? b : b === this.ground ? a : null;
        const item = other && other.getUserData();
        if (item) this.landed.add(item);
      });
      this.world.on('post-solve', (c, { normalImpulses }) => {
        const force = Math.max(...normalImpulses) / DT;
        for (const f of [c.getFixtureA(), c.getFixtureB()]) {
          const item = f.getBody().getUserData();
          if (item && force > item.def.fragile) this.knocked.add(item);
        }
      });
      for (let i = 0; i < 90; i++) this.world.step(DT, 10, 8); // let the suspension settle
    }

    buildRoad() {
      const pts = [];
      for (let x = -20; x <= this.finishX + 40; x += 0.2) pts.push(Vec2(x, groundY(this.level, x)));
      this.roadPoints = pts;
      this.ground = this.world.createBody();
      this.ground.createFixture(pl.Chain(pts, false), {
        friction: 0.95, filterCategoryBits: CAT.GROUND, filterMaskBits: 0xffff,
      });
      this.gates = this.level.road.filter((f) => f.type === 'gate').map((f) => {
        const x = START_X + f.x;
        const body = this.world.createBody(Vec2(x, groundY(this.level, x) + f.h + 0.2));
        body.createFixture(pl.Box(0.9, 0.2), {
          friction: 0.4, filterCategoryBits: CAT.GATE, filterMaskBits: CAT.CARGO,
        });
        return { x, h: f.h, y: groundY(this.level, x) };
      });
    }

    buildBike() {
      const w = this.world, { frame, rack, rider, wheels, hz, brake } = this.car;
      const filter = { filterCategoryBits: CAT.BIKE, filterMaskBits: CAT.GROUND | CAT.CARGO, friction: 0.9 };
      const chassis = w.createDynamicBody({ position: Vec2(START_X, 0.6), angularDamping: 0.8 });
      const box = (hw, hh, x, y, density) => chassis.createFixture(pl.Box(hw, hh, Vec2(x, y), 0), { ...filter, density });
      box(frame.hw, frame.hh, frame.x, 0, frame.density);
      box(rack.half, 0.04, rack.x, rack.top - 0.04, 50);
      if (rack.rear) box(0.03, rack.rear / 2, rack.x - rack.half, rack.top - 0.04 + rack.rear / 2, 50);
      if (rack.front) box(0.03, rack.front / 2, rack.x + rack.half, rack.top - 0.04 + rack.front / 2, 50);
      box(rider.hw, rider.hh, rider.x, rider.y, rider.density);
      const wheel = (x) => {
        const b = w.createDynamicBody(Vec2(START_X + x, wheels.r));
        b.createFixture(pl.Circle(wheels.r), {
          density: wheels.density, friction: 0.95, filterCategoryBits: CAT.WHEEL, filterMaskBits: CAT.GROUND,
        });
        const joint = w.createJoint(pl.WheelJoint({
          enableMotor: true, motorSpeed: 0, maxMotorTorque: brake,
          frequencyHz: hz * (this.kit.shocks ? TUNE.shocksHz : 1), dampingRatio: TUNE.suspensionDamping,
        }, chassis, b, b.getPosition(), Vec2(0, 1)));
        return { body: b, joint };
      };
      this.chassis = chassis;
      this.rear = wheel(wheels.rear);
      this.front = wheel(wheels.front);
    }

    // ---- loading ----
    // How many goods of a kind this order can load at most, and how many of them are not on the vehicle yet.
    offered(type) {
      const wanted = this.cargo.filter((i) => i.type === type).length;
      return this.kit.stock ? Math.min(wanted, this.kit.stock[type] || 0) : wanted;
    }
    left(type) { return this.offered(type) - this.cargo.filter((i) => i.type === type && i.body).length; }

    canPlace(id, x, y, angle) {
      const shape = shapeOf(this.cargo[id].def);
      const xf = pl.Transform(Vec2(x, y), angle);
      for (let b = this.world.getBodyList(); b; b = b.getNext()) {
        const item = b.getUserData();
        if (item && item.id === id) continue;
        if (b === this.rear.body || b === this.front.body) continue;
        for (let f = b.getFixtureList(); f; f = f.getNext()) {
          for (let c = 0; c < f.getShape().getChildCount(); c++) {
            if (pl.testOverlap(shape, 0, f.getShape(), c, xf, b.getTransform())) return false;
          }
        }
      }
      return true;
    }

    // Nearest free spot within NUDGE of the wanted one, or null. Saves the player from
    // pixel-perfect clicks when an item only just touches its neighbour.
    findSpot(id, x, y, angle) {
      if (this.canPlace(id, x, y, angle)) return { x, y };
      for (let r = 0.03; r <= NUDGE; r += 0.03) {
        for (let k = 0; k < 16; k++) {
          const a = Math.PI / 2 + (k * Math.PI) / 8; // straight up first
          const p = { x: x + r * Math.cos(a), y: y + r * Math.sin(a) };
          if (this.canPlace(id, p.x, p.y, angle)) return p;
        }
      }
      return null;
    }

    place(id, x, y, angle) {
      const item = this.cargo[id];
      if (this.phase !== 'load' || item.body || this.left(item.type) < 1 || !this.canPlace(id, x, y, angle)) return false;
      this.addBody(item, x, y, angle);
      return true;
    }

    addBody(item, x, y, angle) {
      const { def } = item;
      const area = def.r ? Math.PI * def.r * def.r : def.w * def.h;
      const body = this.world.createDynamicBody({ position: Vec2(x, y), angle, angularDamping: 0.3 });
      body.createFixture(shapeOf(def), {
        density: def.mass / area, friction: def.grip ?? TUNE.cargoFriction, restitution: def.bounce ?? TUNE.cargoBounce,
        filterCategoryBits: CAT.CARGO, filterMaskBits: CAT.GROUND | CAT.BIKE | CAT.CARGO | CAT.GATE,
      });
      if (def.low) {
        // The same weight and the same resistance to turning, only lower.
        const inertia = def.mass * (def.w * def.w + def.h * def.h) / 12;
        body.setMassData({ mass: def.mass, center: Vec2(0, -def.low), I: inertia + def.mass * def.low * def.low });
      }
      body.setUserData(item);
      item.body = body;
    }

    unload(id) {
      const item = this.cargo[id];
      if (this.phase !== 'load' || !item.body) return;
      this.world.destroyBody(item.body);
      item.body = null;
      item.strap = null;
      this.landed.delete(item);
    }

    itemAt(x, y) {
      const p = Vec2(x, y);
      return this.cargo.find((i) => i.body && i.body.getFixtureList().testPoint(p)) || null;
    }

    // ---- straps ----
    // An elastic strap runs from the rear end of the rack, over the top of one item, to the
    // front end. It only pulls, so it also presses down on whatever is under that item.
    strapsLeft() { return this.level.straps + this.kit.straps - this.cargo.filter((i) => i.strap).length; }

    tie(id) {
      const item = this.cargo[id];
      if (this.phase !== 'load' || !item.body || item.strap || this.strapsLeft() < 1) return false;
      const { def, body } = item, { rack } = this.car;
      const c = body.getPosition();
      const corners = def.r
        ? [Vec2(c.x - def.r * 0.7, c.y + def.r * 0.7), Vec2(c.x + def.r * 0.7, c.y + def.r * 0.7)]
        : [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([i, j]) => body.getWorldPoint(Vec2(i * def.w / 2, j * def.h / 2)))
          .sort((a, b) => b.y - a.y).slice(0, 2).sort((a, b) => a.x - b.x);
      const slack = TUNE.strapPull / TUNE.strapStiffness;
      item.strap = corners.map((top, i) => {
        const hook = Vec2(rack.x + (i ? rack.half : -rack.half), rack.top);
        const length = Vec2.distance(top, this.chassis.getWorldPoint(hook));
        return { hook, top: Vec2.clone(body.getLocalPoint(top)), rest: Math.max(0, length - slack) };
      });
      return true;
    }

    untie(id) { if (this.phase === 'load') this.cargo[id].strap = null; }

    // World points of a strap, rear hook to front hook, for drawing.
    strapPath(item) {
      const [rear, front] = item.strap;
      return [this.chassis.getWorldPoint(rear.hook), item.body.getWorldPoint(rear.top),
        item.body.getWorldPoint(front.top), this.chassis.getWorldPoint(front.hook)];
    }

    pullStraps() {
      for (const item of this.cargo) {
        if (!item.strap) continue;
        let worst = 0;
        for (const side of item.strap) {
          const a = this.chassis.getWorldPoint(side.hook), b = item.body.getWorldPoint(side.top);
          const dir = Vec2.sub(a, b), length = dir.normalize();
          if (length <= side.rest) continue;
          const opening = Vec2.dot(dir, Vec2.sub(
            this.chassis.getLinearVelocityFromWorldPoint(a), item.body.getLinearVelocityFromWorldPoint(b)));
          const stretch = TUNE.strapStiffness * (length - side.rest);
          const pull = Math.max(0, stretch + TUNE.strapDamping * opening);
          item.body.applyForce(Vec2.mul(dir, pull), b, true);
          this.chassis.applyForce(Vec2.mul(dir, -pull), a, true);
          worst = Math.max(worst, stretch);
        }
        if (worst > TUNE.strapBreak && this.phase !== 'load') this.snap(item);
      }
    }

    // The wind of the ride pushes light, big goods back.
    blow() {
      for (const { def, body, fallen } of this.cargo) {
        if (!def.wind || !body || fallen) continue;
        const v = body.getLinearVelocity().x;
        body.applyForceToCenter(Vec2(-def.wind * v * Math.abs(v), 0), true);
      }
    }

    breakGoods() {
      for (const item of this.knocked) {
        if (this.phase === 'load' || item.fallen || item.broken) continue;
        item.broken = true;
        this.events.push({ type: 'broke', item });
      }
      this.knocked.clear();
    }

    snap(item) {
      item.strap = null;
      this.snapped++;
      this.events.push({ type: 'snapped', item });
    }

    frayStraps() {
      const x = this.rear.body.getPosition().x - START_X;
      for (const f of this.level.road) {
        if ((f.type !== 'bump' && f.type !== 'hole') || this.passed.has(f) || x < f.x + f.w / 2) continue;
        this.passed.add(f);
        // The strap that is already the most frayed goes first.
        const [worn] = this.cargo.filter((i) => i.strap).sort((a, b) => b.wear - a.wear);
        const wear = Math.max(0, this.speed() - TUNE.strapSafeSpeed) * f.h * TUNE.strapWear
          * (this.kit.shocks ? TUNE.shocksWear : 1);
        if (!worn || !wear) continue;
        worn.wear += wear;
        if (worn.wear >= 1) this.snap(worn);
        else this.events.push({ type: 'frayed', item: worn });
      }
    }

    // Where each item sits, relative to the bike: used to retry with the same stack.
    snapshot() {
      return this.cargo.filter((i) => i.body).map((i) => {
        const p = this.chassis.getLocalPoint(i.body.getPosition());
        return { id: i.id, x: p.x, y: p.y, angle: i.body.getAngle() - this.chassis.getAngle(), strap: i.strap };
      });
    }

    // No overlap check: items at rest touch each other, which canPlace would refuse.
    // → whether the whole stack is back. The depot may have run out of some of it.
    restore(stack) {
      let whole = true;
      for (const s of stack) {
        if (this.left(this.cargo[s.id].type) < 1) { whole = false; continue; }
        const p = this.chassis.getWorldPoint(Vec2(s.x, s.y));
        this.addBody(this.cargo[s.id], p.x, p.y, this.chassis.getAngle() + s.angle);
        // A strap that snapped on the last trip may leave fewer straps than this stack had.
        if (this.strapsLeft() > 0) this.cargo[s.id].strap = s.strap;
      }
      return whole;
    }

    start() {
      if (this.phase !== 'load') return null;
      const stack = this.snapshot();
      const goods = this.onBike();
      for (const item of goods) item.size = this.reach(item);
      this.phase = 'drive';
      for (const item of goods) item.seen = this.reach(item);
      return stack;
    }

    // ---- the size of the load, and the police ----
    // How high an item reaches, and how far behind the end of the rack. Before the start as it is seen from the side of
    // the road: a heavy load presses the vehicle down. On the way as seen from the vehicle, so hills do not count.
    reach({ def, body }) {
      const { rack } = this.car, end = { x: rack.x - rack.half, y: 0 }, still = this.phase === 'load';
      const p = still ? body.getPosition() : this.chassis.getLocalPoint(body.getPosition());
      const from = still ? this.chassis.getWorldPoint(end).x : end.x, a = body.getAngle() - (still ? 0 : this.chassis.getAngle());
      const c = Math.abs(Math.cos(a)) / 2, s = Math.abs(Math.sin(a)) / 2;
      return { top: p.y + (def.r || def.w * s + def.h * c), behind: from - p.x + (def.r || def.w * c + def.h * s) };
    }

    // The load that is still on the vehicle, in whole centimetres above the road and behind the rack. On the way it is
    // the size from the start, less what has slipped since. Goods that jump on a bump do not make it bigger.
    loadSize() {
      const size = { top: 0, behind: 0 };
      for (const item of this.onBike()) {
        const now = this.reach(item), { size: first, seen } = item;
        for (const k of ['top', 'behind']) size[k] = Math.max(size[k], first ? first[k] - Math.max(0, seen[k] - now[k]) : now[k]);
      }
      for (const k of ['top', 'behind']) size[k] = Math.round(size[k] * 100) / 100;
      return size;
    }

    // Metres the load is over the limit of the vehicle, 0 within it.
    bulky() {
      const { top, behind } = this.loadSize(), { limit } = this.car;
      return Math.max(0, Math.round(Math.max(top - limit.top, behind - limit.behind) * 100) / 100);
    }

    // The police wait on this trip.
    meetCheck() { this.check = { x: START_X + this.level.check, state: 'ahead', fined: false, speed: 0, stand: 0 }; }
    checking() { return this.phase === 'drive' && !!this.check && (this.check.state === 'signal' || this.check.state === 'standing'); }

    // The officer has signalled: the vehicle slows down and stops in front of them, whatever the player holds.
    pullOver() {
      const { check, car } = this, left = check.x - this.chassis.getPosition().x;
      this.throttle = 0;
      // Slower than a walk, or standing: roll on to the officer.
      if (check.speed < TUNE.pushSpeed) check.speed = Math.min(TUNE.pushSpeed, check.speed + 1.5 * DT);
      const speed = left > 0.1 ? Math.min(check.speed, Math.sqrt(2 * TUNE.checkBrake * left)) : 0;
      for (const w of [this.rear, this.front]) {
        w.joint.enableMotor(true);
        w.joint.setMotorSpeed(-speed / car.wheels.r);
        w.joint.setMaxMotorTorque(car.brake);
      }
    }

    watchCheck() {
      const { check } = this;
      if (!check || check.state === 'done' || this.tipping()) return;
      const left = check.x - this.chassis.getPosition().x, v = this.speed();
      if (check.state === 'standing') {
        if ((check.stand += DT) < TUNE.checkStand) return;
        check.state = 'done';
        this.events.push({ type: 'released' });
      } else if (left > Math.max(TUNE.checkSignal, v * v / (2 * TUNE.checkBrake) + 1)) return;
      else if (!this.bulky()) { // what made it bulky fell off on the way
        check.state = 'done';
        this.events.push({ type: 'waved' });
      } else if (check.state === 'ahead') {
        Object.assign(check, { state: 'signal', speed: v });
        this.events.push({ type: 'signal' });
      } else if (left < 1 && v < 0.2) {
        Object.assign(check, { state: 'standing', fined: true });
        this.time += TUNE.checkTime;
        this.events.push({ type: 'fined', size: this.loadSize() });
      }
    }

    // ---- driving ----
    // 1 when rested, down to `atZero` when the rider has no energy left.
    strength(atZero) { return atZero + (1 - atZero) * Math.min(1, this.energy / TUNE.tiredBelow); }

    // What the vehicle cannot drive without and has run out of: 'fuel', 'energy' or null.
    spent() { return this.fuel <= 0 ? 'fuel' : this.energy <= 0 ? 'energy' : null; }

    // Gets the trip going again, for `seconds` on the clock.
    refill({ fuel = 0, energy = 0, seconds = 0 }) {
      this.fuel = Math.min(this.car.tank, this.fuel + fuel);
      this.energy = Math.max(this.energy, Math.min(1, this.energy + energy)); // a good evening gives more than 1
      this.time += seconds;
      this.stuck = null;
      this.standing = 0;
    }

    watchSpent() {
      const spent = this.spent();
      if (!spent || this.over() || this.checking() || this.speed() > TUNE.stuckSpeed) this.standing = 0;
      else if ((this.standing += DT) >= TUNE.stuckTime) {
        this.stuck = spent;
        this.events.push({ type: 'stuck' });
      }
    }

    drive(gas, brake) {
      const { rear, front, kit, car } = this, spent = this.phase === 'drive' && this.spent();
      // Without fuel or energy it rolls out over a short distance and stands, also on a hill.
      const drag = !spent ? 0 : this.speed() < TUNE.stuckSpeed ? 1 : TUNE.spentDrag;
      if (brake || drag) {
        this.throttle = 0;
        const hold = brake * (kit.brakes ? TUNE.brakesUp : 1) * this.strength(TUNE.tiredBrake);
        const torque = car.brake * Math.max(hold, drag);
        for (const w of [rear, front]) {
          w.joint.enableMotor(true);
          w.joint.setMotorSpeed(0);
          w.joint.setMaxMotorTorque(torque);
        }
        return;
      }
      const top = car.maxSpeed * (kit.engine ? TUNE.engineSpeed : 1) * this.strength(TUNE.tiredSpeed);
      const pull = gas && !spent;
      this.throttle = pull ? Math.min(1, this.throttle + DT / TUNE.throttleRamp) : 0;
      front.joint.enableMotor(false);
      rear.joint.enableMotor(true);
      rear.joint.setMotorSpeed(pull ? -top / car.wheels.r : 0);
      rear.joint.setMaxMotorTorque(pull
        ? car.torque * (kit.engine ? TUNE.engineTorqueUp : 1) * this.throttle : 8); // 8: light engine braking
    }

    // Fuel and energy used while on the road.
    spend() {
      if (this.fuel > 0) {
        this.fuel = Math.max(0, this.fuel - this.throttle * this.car.fuelBurn * this.kit.burn * DT);
        if (!this.fuel) this.events.push({ type: 'empty' });
      }
      const before = this.energy;
      this.energy = Math.max(0, before - TUNE.tiring * DT);
      if (before >= TUNE.tiredBelow && this.energy < TUNE.tiredBelow) this.events.push({ type: 'tired' });
      if (before > 0 && !this.energy) this.events.push({ type: 'exhausted' });
    }

    drink() {
      if (this.phase !== 'drive' || this.water < 1) return false;
      this.water--;
      this.energy = Math.max(this.energy, Math.min(1, this.energy + TUNE.waterEnergy));
      return true;
    }

    step(input) {
      if (this.phase === 'done' || this.stuck) return;
      const gas = !!(input && input.gas), brake = !!(input && input.brake);
      // In front of the officer the clock stands still: the check has its own time.
      if (this.phase === 'drive' && !(this.checking() && this.check.state === 'standing')) {
        this.time += DT;
        if (this.checking()) this.pullOver(); else this.drive(gas, brake ? 1 : 0);
        this.spend();
      }
      else this.drive(false, this.phase === 'settle' ? 0.6 : 1);

      this.pullStraps();
      this.blow();
      this.world.step(DT, 10, 8);

      for (const item of this.landed) this.touchGround(item);
      this.landed.clear();
      this.breakGoods();

      if (this.phase === 'load') return;
      this.frayStraps();
      const lean = Math.abs(this.chassis.getAngle());
      if (lean < TUNE.flipAngle / 2) this.crashSpeed = this.speed();
      this.flipTime = lean > TUNE.flipAngle ? this.flipTime + DT : 0;
      if (this.flipTime > 0.4) {
        this.flipped = true;
        this.phase = 'done';
      } else if (this.phase === 'drive' && this.chassis.getPosition().x >= this.finishX) {
        this.arriveTime = this.time;
        this.phase = 'settle';
      } else if (this.phase === 'settle' && (this.settle += DT) >= TUNE.settleTime) {
        this.phase = 'done';
      } else if (this.phase === 'drive') { this.watchCheck(); this.watchSpent(); }
    }

    touchGround(item) {
      if (!item.body || item.fallen) return;
      if (this.phase === 'load') { this.unload(item.id); this.events.push({ type: 'returned', item }); return; }
      item.fallen = true;
      item.strap = null;
      const f = item.body.getFixtureList();
      f.setFilterData({ groupIndex: 0, categoryBits: CAT.FALLEN, maskBits: CAT.GROUND });
      this.events.push({ type: 'fell', item });
    }

    speed() { return this.chassis.getLinearVelocity().length(); }

    onBike() { return this.cargo.filter((i) => i.body && !i.fallen); }

    // What the customer pays for: on the vehicle and in one piece.
    intact() { return this.onBike().filter((i) => !i.broken); }

    value() { return this.intact().reduce((s, i) => s + i.price, 0); }

    // Nothing the player does can save the trip any more: it arrived, lies on its side or lost everything.
    over() {
      return this.phase === 'settle' || this.phase === 'done' || this.tipping()
        || (this.phase === 'drive' && this.cargo.some((i) => i.fallen || i.broken) && !this.intact().length);
    }
    tipping() { return (this.phase === 'drive' || this.phase === 'settle') && this.flipTime > 0; }

    rearedUp() { return this.chassis.getAngle() > 0; }

    // Ends a trip that lost everything on the way: no need to drive the rest of the road.
    stop() { if (this.phase === 'drive' && this.over() && !this.tipping()) this.phase = 'done'; }

    // The pay of the trip. `total` is below zero when the penalties are more than the pay.
    result() {
      const loaded = this.cargo.filter((i) => i.body);
      const flipped = this.flipped || this.tipping();
      const base = flipped ? 0 : this.value(); // tipped over: nothing arrived
      const dropped = loaded.reduce((s, i) => s + i.price, 0) - base;
      const onTime = !flipped && this.arriveTime !== null && this.arriveTime <= this.level.limit;
      const early = onTime && this.arriveTime <= this.level.early;
      const tip = Math.round(base * this.kit.tips * (early ? TUNE.earlyTipRate : onTime ? TUNE.tipRate : 0));
      const dropFee = Math.round(dropped * TUNE.dropRate);
      const lateFee = onTime ? 0 : Math.round(base * TUNE.lateRate);
      return {
        flipped, onTime, early, base, tip, dropFee, lateFee,
        total: base + tip - dropFee - lateFee, time: this.arriveTime,
        delivered: flipped ? 0 : this.intact().length,
        loaded: loaded.length,
      };
    }
  }

  return { Sim, LEVELS, ITEMS, TUNE, KIT, VEHICLES, RACK, RIDER, START_X, DT, groundY, clearance };
});
