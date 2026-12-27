// The money side of the game: wallet, orders of the day, market, vehicles, workers, company, homes and weekly bills. No drawing.
// Runs in the browser and in Node (test/). Money is in thousands of VND.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sim.js'), require('./receivers.js'), require('./text.js'));
  else root.Shop = factory(root.Sim, root.Receivers, root.Texts);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (S, R, Texts) {
  'use strict';
  const { VEHICLES, LEVELS } = S;
  const { BY_ROAD, RECEIVERS } = R;
  const { t, one, percent, money, addNames } = Texts;

  // Every price is here.
  const PRICES = {
    startMoney: 100,
    fuel: 25,             // per litre
    strap: 30, maxStraps: 2,
    water: 10, maxWater: 3,
    food: 25,             // a ready meal, eaten at once
    ingredients: 5, eater: 10, maxIngredients: 3, // for one meal cooked at home, and for each one who eats besides the player
    helmet: 150,          // once, halves every hospital bill after a crash
    hospital: { slow: 100, fast: 200 }, // after a crash at walking pace and at full speed
    beaten: 100,          // the hospital after a fight with a receiver, see upset(). A helmet does not help
    repair: 50,           // after a crash, times the tuning factor of the vehicle
    tuning: { engine: 600, shocks: 500, brakes: 350 }, // for the motorbike, others cost more
    wage: 90,             // per worker and day
    billDays: 7,
    debtBills: 2,         // how many bills a player may still be in debt on, see debtDay(): on the next ones the game is lost
  };
  // Out of fuel or energy on the road, see rescues(). can: the share of a tank that is brought. walk, call and rest: seconds
  // on the clock of the order. fee: for the one who brings the fuel, times the tuning factor of the vehicle. energy: after a rest.
  const RESCUE = { can: 0.25, walk: 20, call: 5, fee: 20, rest: 20, energy: 0.3 };
  // A day brings `perDay` orders. from: the day a road (in the order of LEVELS) opens.
  // rate: what an order pays on day 1, as a share of the price list in ITEMS. It goes up by `rise`
  // a day until day `riseUntil`, and each order is up to `spread` better or worse than that.
  const ORDERS = { perDay: 3, from: [1, 1, 3, 6], rate: 0.175, rise: 0.003, riseUntil: 56, spread: 0.1 };
  // What goods an order asks for: the list of its road (LEVELS), with some of them swapped for a kind of about the same size.
  // SWAPS: what a kind can be swapped for. FROM: the day a kind comes to the depot, the others are there from the start.
  // keep: how often a good stays what it is. near: how far the worth of all goods may be from the list, share. tries: draws for that.
  const SWAPS = {
    mi: ['dua', 'bia', 'trung'], gao: ['da', 'bia', 'xi'], ga: ['bong', 'trung', 'mi'], gas: ['dua', 'bia'], mai: ['tac', 'trung'],
    nem: ['guong', 'go'], tu: ['tac', 'guong'], xi: ['da', 'gao'], go: ['nem', 'guong'],
  };
  const FROM = { trung: 2, tac: 4, da: 7, bong: 10, guong: 13 };
  const MIX = { keep: 0.4, near: 0.08, tries: 12 };
  // The goods in the depot in the morning, as a share of what all orders of the day want. No more come before the next morning.
  const STOCK = 0.7;
  // Every morning some kinds are scarce and some plentiful. kinds: the share of all kinds. stock: like STOCK.
  // least: what a scarce morning leaves of the worth of an order.
  const SCARCE = { kinds: 0.25, stock: 0.4, least: 0.7 }, PLENTY = { kinds: 0.4, stock: 1 };
  // Cheapest first. The ids are also the names of the pictures. price: to buy it. sleep: a night there gives energy back
  // up to this. rent, fees: what the home costs a week (see bills).
  const HOMES = {
    phongtro: { price: 0, sleep: 0.7, rent: 700, fees: 0 },
    canho: { price: 15000, sleep: 0.85, rent: 0, fees: 150 },
    nharieng: { price: 40000, sleep: 1, rent: 0, fees: 0 },
  };
  addNames(HOMES, 'place');
  // Buying a home in parts: `down` of the price now, the rest and `extra` of the rest in equal weekly parts.
  const LOAN = { down: 0.3, extra: 0.1, parts: 10 };
  const HOSPITAL_ENERGY = 0.6; // the most energy the player has on the morning after a crash or a fight
  // The anger of a receiver, see upset(). annoyed: from here on it shows. limit: here they hit. One step before it they
  // have warned the player.
  const ANGER = { annoyed: 8, limit: 16 };
  // price: to buy one. earns: what a worker brings back with it on a normal day, fuel paid.
  // tuning: how much more its upgrades cost than those of the motorbike. fine: for a bulky load, when the police see it.
  const CARS = {
    xemay: { price: 900, earns: 190, tuning: 1, fine: 150 },
    bagac: { price: 3500, earns: 350, tuning: 1.5, fine: 200 },
    tai: { price: 9000, earns: 750, tuning: 3, fine: 300 },
    ben: { price: 15000, earns: 1200, tuning: 4, fine: 400 },
  };
  // How likely the police stop a bulky load: more with every centimetre over the limit, never more than `most`,
  // which is reached `full` metres over it.
  const CHECK = { most: 0.35, full: 0.4 };
  const ORDER = Object.keys(CARS); // cheapest first
  // price: to open one. cars and workers: what it takes besides, the cars without the one the player drives, because every worker
  // needs one of those. Without a company nobody hires more than `workers`. earns: what a worker brings back, times this.
  // raise: how much more a day every worker after the first `workers` wants than the one before.
  // office: what it costs a week. goal and bonus: the contract of the week, see contract(). name: letters at most.
  const COMPANY = { price: 5000, cars: 3, workers: 3, earns: 1.2, raise: 30, office: 800, goal: 15, bonus: 1500, name: 18 };
  // The family, in the order of the market. price: once. cost: a week, see bills(). day: the first day of a wedding.
  // earns: what the spouse brings in a day. sleep: energy a night gives on top.
  // breaks: how often the vehicle of a worker breaks down with a dog on guard, instead of BREAKS.
  const FAMILY = {
    spouse: { price: 1500, cost: 0, day: 15, earns: 60 },
    baby: { price: 2000, cost: 200 },
    dog: { price: 500, cost: 50, breaks: 0.05 },
    cat: { price: 300, cost: 30, sleep: 0.05 },
  };
  // School starts `after` days after the birth. fee: on the first bill from that day on, then `rise` more every week, never over `most`.
  const SCHOOL = { after: 21, fee: 300, rise: 200, most: 2500 };
  // chance: that the child falls ill, a night, times `cooked` after a dinner cooked at home. The doctor costs from..to, in steps of `step`.
  const DOCTOR = { chance: 0.05, cooked: 0.5, from: 300, to: 600, step: 10 };
  const BREAKS = 0.1; // one day in ten a worker brings nothing in
  // At home. nap: energy from the one nap of a day. room: how many activities an evening has room for.
  // fuel: the share of the fuel a tended vehicle saves the next day. family, parents: energy the next morning on top, also over 100%.
  const EVENING = { nap: 0.2, room: 2, fuel: 0.2, family: 0.1, parents: 0.05 };
  const ACTIVITIES = ['cook', 'care', 'mend', 'time'];
  // Going out, once a day. It takes one of the places of the evening (EVENING.room) and is paid at once.
  // price: for the player. each: for everybody of the family who comes along and needs a ticket or a drink, pets are free.
  // when: the parts of the day the place is open. happy: what a visit gives. kin: who of the family comes along, always all of
  // them; every one gives TOGETHER on top. rest: the days until the place is as good as new. A visit before that gives only the
  // share of the days that have passed, so going there more often gives no more in the end, but costs more.
  // energy: what it does to the energy right away, never over what a night at home gives.
  const OUTINGS = {
    trada: { price: 5, each: 5, when: ['noon', 'afternoon', 'evening'], happy: 4, kin: ['spouse', 'dog'], rest: 3, energy: 0.05 },
    congvien: { price: 10, each: 5, when: ['morning', 'afternoon'], happy: 5, kin: ['spouse', 'baby', 'dog'], rest: 4, energy: 0.1 },
    phim: { price: 90, each: 60, when: ['afternoon', 'evening'], happy: 9, kin: ['spouse', 'baby'], school: true, rest: 7, energy: 0 },
    karaoke: { price: 120, each: 20, when: ['evening'], happy: 10, kin: ['spouse'], rest: 7, energy: 0 },
    bien: { price: 180, each: 60, when: ['morning', 'noon'], happy: 14, kin: ['spouse', 'baby', 'dog'], rest: 10, energy: -0.2 },
  };
  const TOGETHER = 2;
  // The happiness of the player, from 0 to `most`. Small on purpose: it never stops anybody and never ends the game.
  // tips, energy: what the happiest player gets on top, as a share of the tip and of the energy in the morning. The unhappiest
  // one gets as much less, and nothing changes at `start`. day, share: what every day takes, and the part of the happiness
  // that goes with it: the happier, the more it takes to stay so.
  const HAPPY = { start: 50, most: 100, tips: 0.1, energy: 0.05, day: 2, share: 0.1, drops: 4 };
  // What moves it, by cause, each with a text `mood.<cause>`. drop: a good that did not arrive, at most `drops` of them a trip.
  const MOODS = {
    bath: 3, meal: 3, time: 4, parents: 3, order: 1, clothes: 2, furniture: 4, home: 20, spouse: 20, baby: 20, dog: 10, cat: 10,
    ...Object.fromEntries(Object.entries(OUTINGS).map(([id, { happy }]) => [id, happy])), // going out: see outing()
    drop: -1, late: -1, fine: -3, crash: -10, fight: -10, debt: -3, lender: -8, hungry: -2, sick: -4, dusty: -2,
  };
  // Who lends money. parts: how many weekly parts. rate: the interest of a week, as a share of what the parts still have to pay
  // back in the end, so every part is the same. most: the biggest amount. order: what the bank lends for every order that made
  // a receiver happy. late: what the neighbour takes on top when his part leaves the wallet below zero, with MOODS.lender.
  const LENDERS = {
    bank: { parts: 10, rate: 0.01, most: 3000, order: 30 },
    lender: { parts: 2, rate: 0.15, most: 500, late: 50 },
  };
  const LEND_STEP = 100; // amounts go up and down by this much, and nobody lends less
  const BILL_DAYS = 7; // how long the hospital bill of a fight stays in the account book
  // Bought once, moves along to every new home. nap, time: energy on top of EVENING.
  // sleep: energy on top of a night without dinner. water: bottles every morning. Without any of these it is only nice to look at.
  const FURNITURE = {
    tranh: { price: 80 },
    chaucay: { price: 120 },
    quat: { price: 250, nap: 0.15 },
    nem: { price: 900, sleep: 0.1 },
    tulanh: { price: 3000, water: 1 },
    tivi: { price: 4500, time: 0.05 },
  };
  // The characters, all the same to the rules. The ids are also part of the names of the pictures.
  const RIDERS = ['nu', 'nam'];
  // Clothes change the pictures and nothing else. The ids are the names of the pictures. Price 0: everybody has it from the start.
  // The hats are other looks of the good helmet: only its owner can buy and wear them, and all protect the same.
  const CLOTHES = {
    outfit: { vest: 0, nang: 40, bong: 50, baba: 60 },
    hat: { mutot: 0, mudo: 40, musen: 40, muvang: 40 },
    mask: { khauy: 5, khauden: 10, khauhoa: 15 },
    shoes: { bot: 0, dep: 20, ung: 30, thethao: 60 },
  };
  const KINDS = Object.keys(CLOTHES);
  // What is on without anything bought. No mask: null.
  const START = Object.fromEntries(KINDS.map((kind) => [kind, Object.keys(CLOTHES[kind]).find((id) => !CLOTHES[kind][id]) || null]));
  // clothes: what was bought. worn: what is on, one of each kind.
  const wardrobe = () => ({ clothes: [], worn: { ...START } });

  const newCar = (id) => ({ count: 1, fuel: VEHICLES[id].tank, engine: false, shocks: false, brakes: false });

  // Where the player lives. left: weekly parts still to pay for it.
  const homeOf = (id, left = 0) => ({ id, left });
  const rentedRoom = () => homeOf('phongtro');
  const downPayment = (id) => Math.round(HOMES[id].price * LOAN.down);
  const weeklyPart = (id) => Math.round((HOMES[id].price - downPayment(id)) * (1 + LOAN.extra) / LOAN.parts);

  // spouse: the character the player married. born: the day the baby was born. Both null without one.
  const single = () => ({ spouse: null, born: null, dog: false, cat: false });
  // furniture: what was bought. next: the orders of tomorrow once the player has seen them, see tomorrow().
  // care: the vehicle that was looked after, and the day it saves fuel.
  const bare = () => ({ furniture: [], next: null, care: null });
  // What has happened at home today. nap: taken. evening: the activities, in the order they were done.
  // snapped: straps of the player that broke today and are not mended.
  // out: what going out has cost. The place itself is one of `evening`.
  // washed: the bath of the day is taken. dust: trips since the morning or the bath. moods: what moved the happiness, by cause.
  const atHome = () => ({ nap: false, evening: [], snapped: 0, out: 0, washed: false, dust: 0, moods: {} });
  // happy: see HAPPY. beaten: the last fight that sent the player to hospital, for the account book: who, on which day, what it cost.
  const cheer = () => ({ happy: HAPPY.start, beaten: null });

  // visits: the day of the last visit to each of OUTINGS, for those the player has been to.
  const unseen = () => ({ visits: {} });

  // challenge: the one of today, see newChallenge(). row: days in a row on which it was met, up to this morning.
  const undared = () => ({ challenge: null, row: 0 });

  // good: orders that made a receiver happy, see LENDERS. borrowed: null, or the open loan: from whom, what it still owes without
  // interest, how many parts are left, the day it was taken, and debt: it was taken in debt, see debtAge().
  const credit = () => ({ good: 0, borrowed: null });

  // How angry each receiver is, from 0 to one step before the limit. sorry: who has hit the player and regrets it, until
  // their next order is done.
  const peace = () => ({ anger: Object.fromEntries(Object.keys(RECEIVERS).map((id) => [id, 0])), sorry: [] });

  // rider: the character, null until the player has chosen one. ingredients: meals that can be cooked at home.
  // company: null, or its name and the orders delivered for the contract of the week up to this morning, null before the first contract.
  function newPurse(random = Math.random) {
    return morning({ rider: null, day: 1, money: PRICES.startMoney, energy: 1, water: 1, straps: 0, ingredients: 0, helmet: false, workers: 0, car: 'xemay', cars: { xemay: newCar('xemay') }, home: rentedRoom(), company: null, family: single(), ...bare(), ...wardrobe(), ...peace(), ...cheer(), ...credit(), ...unseen(), ...undared() }, random);
  }

  // ---- the orders of a day ----
  // cargo: the kinds of goods, one for each of the list of the road, see SWAPS. An order made by hand has none: the list itself.
  const goodsOf = (order) => order.cargo || LEVELS[order.road].cargo;
  const worthOf = (types) => types.reduce((sum, type) => sum + S.ITEMS[type].price, 0);
  // not: mixes this one must differ from, as keys (mixKey).
  const mixKey = (road, cargo) => `${road} ${[...cargo].sort()}`;
  function makeMix(road, day, not, random) {
    const list = LEVELS[road].cargo, worth = worthOf(list);
    let best = null, off = Infinity;
    for (let i = 0; i < MIX.tries && off > MIX.near; i++) {
      const mix = list.map((type) => {
        const open = SWAPS[type].filter((other) => (FROM[other] || 1) <= day), fresh = open.find((other) => FROM[other] === day);
        // On its first day a new kind comes wherever it can.
        return fresh || (random() < MIX.keep ? type : open[Math.floor(random() * open.length)] || type);
      });
      const far = Math.abs(worthOf(mix) / worth - 1) + not.has(mixKey(road, mix));
      if (far < off) [best, off] = [mix, far];
    }
    return best;
  }
  // done: how the trip ended, null while the order is open. clock: see KIT in sim.js.
  // luck: drawn once, when the order first sets off (setOff). fine: what the police took on this order.
  function makeOrders(p, random) {
    const open = LEVELS.map((_, i) => i).filter((i) => p.day >= ORDERS.from[i]);
    const roads = [];
    while (roads.length < ORDERS.perDay) {
      // Every open road once before any of them comes twice.
      const left = open.filter((i) => !roads.includes(i)), pick = left.length ? left : open;
      roads.push(pick[Math.floor(random() * pick.length)]);
    }
    // Every vehicle of the player gets an order, even when its roads are not open yet.
    for (const car of Object.keys(p.cars)) {
      const can = (i) => fits(LEVELS[i], car);
      if (!roads.some(can)) roads[roads.length - 1] = open.find(can) ?? LEVELS.findIndex((l) => fits(l, car));
    }
    const rate = ORDERS.rate + ORDERS.rise * (Math.min(p.day, ORDERS.riseUntil) - 1);
    const orders = roads.map((road) => ({ road, who: BY_ROAD[road], clock: 0, done: null, luck: null, fine: 0,
      rate: Math.round(rate * (1 + ORDERS.spread * (2 * random() - 1)) * 100) / 100 }));
    // No two orders of a road alike, today or on the day before.
    const seen = new Set((p.orders || []).map((o) => mixKey(o.road, goodsOf(o))));
    for (const o of orders) seen.add(mixKey(o.road, o.cargo = makeMix(o.road, p.day, seen, random)));
    return orders;
  }

  // An order for every vehicle, also for one bought after the orders were drawn: it takes the place of the last one.
  function serve(p, orders, random) {
    for (const car of Object.keys(p.cars)) {
      const can = (o) => fits(LEVELS[o.road], car);
      if (!orders.some(can)) orders[orders.length - 1] = makeOrders(p, random).find(can);
    }
    return orders;
  }
  // The orders of the next day, for the phone. Drawn at the first look and kept: the next morning brings exactly these.
  function tomorrow(p, random = Math.random) {
    const then = { ...p, day: p.day + 1 };
    p.next = serve(then, p.next || makeOrders(then, random), random);
    return p.next;
  }
  // Counts goods by kind: ['mi', 'ga', 'mi'] → { mi: 2, ga: 1 }
  const count = (types) => types.reduce((n, type) => ({ ...n, [type]: (n[type] || 0) + 1 }), {});
  const wants = (order, car) => count(Array(VEHICLES[car].loads).fill(goodsOf(order)).flat());
  // What the orders of the day ask for, by kind, in the biggest vehicle of the player that gets to each receiver.
  function wanted(p) {
    const all = {};
    for (const order of p.orders) {
      const [biggest] = Object.keys(p.cars).filter((car) => fits(LEVELS[order.road], car)).sort((a, b) => VEHICLES[b].loads - VEHICLES[a].loads);
      for (const [type, n] of Object.entries(wants(order, biggest || p.car))) all[type] = (all[type] || 0) + n;
    }
    return all;
  }
  // What the depot has in the morning. All orders of the day load from it. Every kind draws its luck: the ones with the least
  // are scarce, the ones with the most plentiful, the others as usual (STOCK). Without luck every kind is as usual.
  function makeStock(p, random = () => 0.5) {
    const all = wanted(p), usual = (type) => Math.ceil(all[type] * STOCK);
    const kinds = Object.keys(all).map((type) => ({ type, luck: random() })).sort((a, b) => a.luck - b.luck);
    const stock = Object.fromEntries(Object.keys(all).map((type) => [type, usual(type)]));
    const set = (some, share) => { for (const { type } of some) stock[type] = Math.ceil(all[type] * share); };
    // Of a kind that is wanted only a few times, the usual number is already all of it: another one is plentiful instead.
    const good = kinds.filter(({ type, luck }) => luck > 0.5 && usual(type) < all[type]).reverse();
    set(good.slice(0, Math.round(kinds.length * PLENTY.kinds)), PLENTY.stock);
    // Neither can a kind that is wanted once be scarce, nor one that an order needs to be worth the trip.
    const full = (order, car, left) => Object.entries(wants(order, car)).reduce((sum, [type, n]) => sum + Math.min(n, left[type]) * S.ITEMS[type].price, 0);
    const worthIt = (left) => p.orders.every((o) => Object.keys(p.cars).every((car) => !fits(LEVELS[o.road], car) || full(o, car, left) >= SCARCE.least * full(o, car, all)));
    // Never more scarce kinds than plentiful ones: over the days the depot is worth what it is without luck.
    let few = Math.min(Math.round(kinds.length * SCARCE.kinds), Math.max(1, good.length));
    for (const { type, luck } of kinds) {
      const n = Math.ceil(all[type] * SCARCE.stock);
      if (few && luck < 0.5 && n < stock[type] && worthIt({ ...stock, [type]: n })) { stock[type] = n; few--; }
    }
    return stock;
  }
  // What is different in the depot this morning: { many, few, fresh }, lists of kinds. fresh: here for the first time. For a stock that nothing is taken from yet.
  function stockNews(p) {
    const usual = makeStock(p), kinds = Object.keys(usual);
    return { many: kinds.filter((type) => p.stock[type] > usual[type]), few: kinds.filter((type) => p.stock[type] < usual[type]), fresh: kinds.filter((type) => FROM[type] === p.day) };
  }
  // How many goods are left in the depot today.
  const stockLeft = (p) => Object.values(p.stock).reduce((sum, n) => sum + n, 0);
  // What an order can still get, by kind, with the current vehicle.
  function offer(p, order) {
    return Object.fromEntries(Object.entries(wants(order, p.car)).map(([type, n]) => [type, Math.min(n, p.stock[type] || 0)]).filter(([, n]) => n));
  }

  // How many bills the debt is old, 0 without one. Saves from before the count say true or false.
  const debtAge = (p) => (p.today && Number(p.today.debt)) || 0;
  // The day of the bills that end the game when the player is still in debt that evening.
  const debtDay = (p) => bills(p).due + PRICES.billDays * Math.max(0, PRICES.debtBills - debtAge(p));

  // Money that ends a debt. Borrowed money does not: with a loan taken in debt, the count waits until the wallet could pay
  // all of the loan back. So a loan buys time once, and never starts the count again.
  const outOfDebt = (p) => p.money >= (p.borrowed && p.borrowed.debt ? early(p, p.borrowed.owes) : 0);

  // Starts a day. today: for the summary in the evening. debt: see debtAge(), one more on the morning after the bills.
  // crash: what sent the player to hospital today and the order it happened on, null without it: a crash (crashBill) or a fight (upset).
  // cooked: the meal of this evening is eaten.
  function morning(p, random = Math.random) {
    const debt = p.money < 0 ? debtAge(p) + ((p.day - 1) % PRICES.billDays ? 0 : 1) : outOfDebt(p) ? 0 : debtAge(p);
    const orders = p.next ? serve(p, p.next, random) : makeOrders(p, random);
    Object.assign(p, { orders, next: null, trip: null, today: { trips: 0, market: 0, debt, crash: null, cooked: false, ...atHome() } });
    p.stock = makeStock(p, random);
    return Object.assign(p, { challenge: newChallenge(p) });
  }

  // A crash ends the day: the open orders are lost. An order the depot has nothing left for cannot be taken either.
  const soldOut = (p, order) => !Object.keys(offer(p, order)).length;
  const canTake = (p, i) => !p.today.crash && !!p.orders[i] && !p.orders[i].done && fits(LEVELS[p.orders[i].road], p.car) && !soldOut(p, p.orders[i]);
  // The first order the current vehicle can still take, or -1.
  const nextOrder = (p) => p.orders.findIndex((_, i) => canTake(p, i));
  // The part of the day follows from what is done, not from a clock: the first order is in the morning, the last one in the
  // afternoon, all between at noon. None left, or the day is lost: evening. It costs nothing and changes no number.
  // An order counts as open for as long as any vehicle can take it. Orders only close during a day, so it never runs back,
  // and a trip changes nothing here before it is closed, so it keeps its part.
  const PARTS = ['morning', 'noon', 'afternoon', 'evening'];
  function dayPart(p) {
    const open = p.orders.filter((o) => !o.done && !soldOut(p, o)).length;
    if (p.today.crash || !open) return 'evening';
    if (open === p.orders.length) return 'morning';
    return open === 1 ? 'afternoon' : 'noon';
  }

  // ---- the challenge of the day ----
  // Every one asks for orders that are delivered, so a day without a trip never meets it. What cannot go wrong any more is met.
  // need: how much of it, for the goods or the receiver `what` where the challenge has one. gives: what a trip that arrived
  // brings. left: the most the open orders can still bring.
  const unfined = (p) => p.orders.every((o) => !o.fine);
  const some = (list, test) => Number(list.some(test));
  const CHALLENGES = {
    // An order that lost goods on a trip stopped halfway does not count any more: `spilled` in the order.
    whole: { need: () => 2, gives: (p, trip, order) => Number(!order.spilled), left: (p, open) => open.filter((o) => !o.spilled).length },
    first: { need: () => 1, gives: (p, trip, order) => Number(trip.mood === 'vui' && p.orders.every((o) => o === order || !o.done)), left: (p, open) => some(open, () => p.orders.every((o) => !o.done)) },
    // The same goods for several receivers: one for each of them.
    goods: { whats: (p, open) => Object.keys(p.stock).filter((type) => CHALLENGES.goods.need(p, open, type) > 1),
      need: (p, open, type) => Math.min(p.stock[type], open.filter((o) => goodsOf(o).includes(type)).length),
      gives: (p, trip, order, type) => (trip.brought && trip.brought[type]) || 0, left: (p, open, type) => (open.some((o) => goodsOf(o).includes(type)) ? p.stock[type] || 0 : 0) },
    unfined: { need: (p) => p.orders.length, gives: (p) => Number(unfined(p)), left: (p, open) => (unfined(p) ? open.length : 0) },
    fast: { need: () => 1, gives: (p, trip) => Number(!!trip.early && trip.mood === 'vui'), left: (p, open) => some(open, (o) => o.clock < LEVELS[o.road].early) },
    who: { whats: (p, open) => open.map((o) => o.who), need: () => 1, gives: (p, trip, order, who) => Number(trip.mood === 'vui' && order.who === who), left: (p, open, who) => some(open, (o) => o.who === who) },
  };
  // What a met challenge brings in the evening: `first` on the first day of a row, `more` for every day after it, up to `most`.
  const DARE = { first: 10, more: 2, most: 16 };
  const dareMoney = (row) => Math.min(DARE.most, DARE.first + DARE.more * (row - 1));
  const openOrders = (p) => (p.today.crash ? [] : p.orders.filter((o) => !o.done && !soldOut(p, o)));
  // The challenge for the orders and the depot as they are now: { id, what, need, have }, or null when none is possible any more.
  // Never the one of the day before. It follows from the day and its orders and draws no luck, so it changes nothing else.
  function newChallenge(p) {
    const open = openOrders(p), luck = p.orders.reduce((n, o) => (n * 31 + o.road * 7 + Math.round(o.rate * 1000)) % 99991, p.day);
    const all = Object.entries(CHALLENGES).filter(([id]) => !p.challenge || p.challenge.id !== id).map(([id, c]) => {
      const whats = c.whats ? c.whats(p, open) : [null], what = whats[Math.floor(luck / 7) % whats.length];
      return what !== undefined && c.left(p, open, what) >= c.need(p, open, what) && { id, what, need: c.need(p, open, what), have: 0 };
    }).filter(Boolean);
    return all[luck % all.length] || null;
  }
  // How it stands: 'open', 'met' or 'missed'.
  function dareState(p) {
    const { id, what, need, have } = p.challenge;
    return have >= need ? 'met' : have + CHALLENGES[id].left(p, openOrders(p), what) < need ? 'missed' : 'open';
  }
  // Counts a trip that was just closed. One that ends in hospital brings nothing.
  function dare(p, trip) {
    const c = p.challenge, order = p.orders[trip.order];
    if (droppedOn(trip)) order.spilled = true;
    if (c && c.have < c.need && trip.over && trip.delivered && !p.today.crash) c.have = Math.min(c.need, c.have + CHALLENGES[c.id].gives(p, trip, order, c.what));
  }
  // The evening: pays a met challenge. A missed one costs nothing and ends the row, but a day in hospital only stops it.
  function settleDare(p) {
    const c = p.challenge;
    if (!c) return null;
    const met = c.have >= c.need, before = p.row;
    p.row = met ? before + 1 : p.today.crash ? before : 0;
    const paid = met ? dareMoney(p.row) : 0;
    p.money += paid;
    return { ...c, met, paid, row: p.row, before };
  }

  // The most an order can bring, tips aside: all goods that are offered to the current vehicle.
  function orderValue(p, order) {
    return Object.entries(offer(p, order)).reduce((sum, [type, n]) => sum + n * Math.round(S.ITEMS[type].price * order.rate), 0);
  }

  // What tipping over costs. speed: m/s before the crash. The faster, the longer the player stays in hospital.
  // back: it reared up, instead of going over the front wheel.
  function crashBill(p, speed, back) {
    const { slow, fast } = PRICES.hospital, share = Math.min(1, speed / VEHICLES[p.car].maxSpeed);
    const hospital = Math.round((slow + (fast - slow) * share) / 10) * 10; // no odd thousands on the bill
    return { speed, back, helmet: p.helmet, hospital: p.helmet ? hospital / 2 : hospital, repair: PRICES.repair * CARS[p.car].tuning };
  }

  // ---- happiness ----
  // Moves the happiness for one of MOODS and writes it down for the summary of the day. → by how much, 0 at the end of the scale.
  function feel(p, cause, by = MOODS[cause]) {
    const now = Math.max(0, Math.min(HAPPY.most, p.happy + by)), moved = now - p.happy;
    p.happy = now;
    if (moved) p.today.moods[cause] = (p.today.moods[cause] || 0) + moved;
    return moved;
  }
  // -1 for the unhappiest player, 0 at the start, 1 for the happiest.
  const spirits = (p) => (p.happy - HAPPY.start) / (p.happy < HAPPY.start ? HAPPY.start : HAPPY.most - HAPPY.start);
  // What it does to the tips, as a factor, and to the energy in the morning.
  const tipFactor = (p) => 1 + HAPPY.tips * spirits(p);
  const cheerEnergy = (p) => HAPPY.energy * spirits(p);
  // What a day takes, whatever happens.
  const dayTakes = (p) => HAPPY.day + Math.round(p.happy * HAPPY.share);
  // Goods that did not arrive on a trip. Stopped halfway: only what fell off.
  const droppedOn = (trip) => (trip.over ? trip.loaded - trip.delivered : Object.values(trip.used).reduce((sum, n) => sum + n, 0));
  // How a trip feels. A trip that ends in hospital is only that, not the goods on top.
  function feelTrip(p, trip, crash) {
    if (trip.fine) feel(p, 'fine');
    if (crash) { feel(p, crash.by ? 'fight' : 'crash'); return; }
    const dropped = droppedOn(trip);
    if (dropped) feel(p, 'drop', MOODS.drop * Math.min(HAPPY.drops, dropped));
    if (trip.late) feel(p, 'late');
    if (trip.over && trip.mood === 'vui') { feel(p, 'order'); p.good++; }
  }

  // ---- the bath ----
  // Once a day, free, and none of the ACTIVITIES of the evening. Also between two orders: the next trip makes dusty again.
  const canBathe = (p) => !p.today.washed && !p.today.crash;
  function bathe(p) {
    if (!canBathe(p)) return false;
    p.today.washed = true;
    p.today.dust = 0;
    feel(p, 'bath');
    return true;
  }
  // The hospital bill of the last fight, while it is still in the account book, or null.
  const fightBill = (p) => (p.beaten && p.day - p.beaten.day <= BILL_DAYS ? p.beaten : null);

  // ---- the anger of the receivers ----
  const warns = (p, who) => p.anger[who] === ANGER.limit - 1;
  // 'calm', 'annoyed' or 'furious'. Furious is the warning: the next trip that drops anything ends in a fight.
  const temper = (p, who) => (warns(p, who) ? 'furious' : p.anger[who] >= ANGER.annoyed ? 'annoyed' : 'calm');
  // What a trip does to its receiver: every dropped good makes them angrier, a trip that is complete and on time calms them down.
  // One trip never takes them past the warning, however much it drops: nobody is hit without having been warned.
  // → the fight that sends the player to hospital, in the shape of a crash (crashBill) with `by`, or null.
  // There is none on a trip that tipped over, that player is on the way to hospital already, or that stopped halfway.
  function upset(p, trip) {
    const { who } = p.orders[trip.order], warned = warns(p, who);
    const dropped = droppedOn(trip);
    if (trip.over) p.sorry = p.sorry.filter((id) => id !== who);
    if (warned && dropped && trip.over && !trip.crash) {
      p.anger[who] = 0;
      p.sorry.push(who);
      return { by: who, speed: 0, back: false, helmet: false, hospital: PRICES.beaten, repair: 0 };
    }
    if (dropped) p.anger[who] = Math.min(ANGER.limit - 1, p.anger[who] + dropped);
    else if (trip.over && trip.mood === 'vui') p.anger[who] = Math.max(0, p.anger[who] - 1);
    return null;
  }

  const checkChance = (over) => CHECK.most * Math.min(1, over / CHECK.full);

  // Starts the trip and settles whether the police wait on it. Returns what sim.start() returns.
  // An order draws its luck once and keeps it: starting again, or closing the page, never draws another one. The luck
  // is drawn for a small load too, so nobody can try with one and come back with more. One fine per order.
  function setOff(p, i, sim, random = Math.random) {
    const stack = sim.start(), order = p.orders[i];
    if (!stack) return null;
    if (order.luck === null) order.luck = random();
    if (!order.fine && order.luck < checkChance(sim.bulky())) sim.meetCheck();
    return stack;
  }

  // What the check of a trip costs so far. From the signal of the officer on the fine is due: ending the trip
  // before the vehicle stands is no way out. Goods that still fall off can change that, tipping over too.
  function fineOf(p, sim) {
    const { check } = sim;
    return check && (check.fined || (sim.checking() && !sim.tipping() && sim.bulky())) ? CARS[p.car].fine : 0;
  }

  // Writes down how far a trip has come, from its start until it is over. It is saved with the purse,
  // so a page that closes on the way cannot undo what has happened.
  function trackTrip(p, order, sim) {
    p.cars[p.car].fuel = sim.fuel;
    p.energy = sim.energy;
    p.water = sim.water;
    // The straps of the customer snap first, the bought ones after.
    const snapped = Math.max(0, sim.snapped - sim.level.straps);
    p.straps = sim.kit.straps - snapped;
    const over = sim.over(), { flipped, total, dropFee, delivered, loaded, onTime } = sim.result();
    // Stopped halfway: only what fell off is paid for. pay is about the goods, a crash and a fine are extra.
    const fine = fineOf(p, sim), late = fine && !sim.check.fined ? S.TUNE.checkTime : 0;
    // Everything on a trip that is over is gone from the depot. Stopped halfway, the player brings back what is still on.
    const used = count((sim.cargo || []).filter((i) => i.body && (over || i.fallen || i.broken)).map((i) => i.type));
    p.trip = { order, over, used, clock: sim.time + late, pay: over ? total : -dropFee, fine, snapped, delivered, loaded, brought: flipped ? {} : count((sim.cargo || []).filter((i) => i.body && !i.fallen && !i.broken).map((i) => i.type)), early: sim.result().early, mood: R.mood(sim.result()), late: over && !flipped && !onTime,
      crash: flipped ? crashBill(p, sim.crashSpeed, sim.rearedUp()) : null };
  }

  // Closes the trip that was tracked: pays it once and returns it, or null when there is none.
  // An order that is over is done, whatever it brought. After a stop halfway the order stays open.
  function closeTrip(p) {
    const { trip } = p;
    if (!trip) return null;
    const order = p.orders[trip.order];
    p.trip = null;
    for (const [type, n] of Object.entries(trip.used)) p.stock[type] = Math.max(0, (p.stock[type] || 0) - n);
    p.money += trip.pay - trip.fine;
    order.fine += trip.fine;
    p.today.trips += trip.pay;
    p.today.snapped += trip.snapped;
    const crash = upset(p, trip) || trip.crash;
    if (crash) {
      p.money -= crash.hospital + crash.repair;
      p.today.crash = { ...crash, order: trip.order };
      if (crash.by) p.beaten = { who: crash.by, day: p.day, cost: crash.hospital };
    }
    p.today.dust++;
    feelTrip(p, trip, crash);
    if (outOfDebt(p)) p.today.debt = 0;
    order.clock = trip.clock;
    if (trip.over) order.done = { pay: trip.pay, delivered: trip.delivered, loaded: trip.loaded, mood: trip.mood };
    dare(p, trip);
    return trip;
  }

  // The ways on for a vehicle without fuel or a rider without energy, the first one is what most players want.
  // Nobody is left on the road: a rest is free, and fuel is given on credit when the wallet is empty.
  function rescues(p, sim) {
    const spent = sim.spent();
    if (spent === 'fuel') {
      const fuel = sim.car.tank * RESCUE.can, price = Math.ceil(fuel * PRICES.fuel);
      return [{ id: 'walk', price, seconds: RESCUE.walk, fuel },
        { id: 'call', price: price + RESCUE.fee * CARS[p.car].tuning, seconds: RESCUE.call, fuel }];
    }
    if (!spent) return [];
    const rest = { id: 'rest', price: 0, seconds: RESCUE.rest, energy: RESCUE.energy };
    return sim.water ? [{ id: 'drink', price: 0, seconds: 0, energy: S.TUNE.waterEnergy }, rest] : [rest];
  }

  // Takes one of them, on the road or before the start of order number i.
  function rescue(p, i, sim, id) {
    const way = rescues(p, sim).find((w) => w.id === id);
    if (!way) return false;
    if (id === 'drink') sim.water--;
    sim.refill(way);
    p.money -= way.price;
    p.today.market += way.price;
    p.cars[p.car].fuel = sim.fuel;
    p.energy = sim.energy;
    p.water = sim.water;
    p.orders[i].clock = sim.time;
    return true;
  }

  // The part of a purse that all versions of the save have (see save.js).
  function isWallet(p) {
    if (!p || !p.cars) return false;
    const numbers = [p.day, p.money, p.energy, p.water, p.straps, p.workers];
    return numbers.every(Number.isFinite) && !!p.cars[p.car]
      && Object.entries(p.cars).every(([id, c]) => CARS[id] && c && c.count >= 1 && Number.isFinite(c.fuel));
  }
  const isCrash = (c) => c === null || (!!c && [c.speed, c.hospital, c.repair].every(Number.isFinite) && (c.by === undefined || !!RECEIVERS[c.by]));
  const isPeace = ({ anger, sorry }) => !!anger && Object.keys(anger).length === Object.keys(RECEIVERS).length
    && Object.keys(RECEIVERS).every((id) => isCount(anger[id]) && anger[id] < ANGER.limit) && areOf(sorry, Object.keys(RECEIVERS));
  const isHome = (h) => !!h && !!HOMES[h.id] && Number.isInteger(h.left) && h.left >= 0 && h.left <= (HOMES[h.id].price ? LOAN.parts : 0);
  const isDressed = (p) => Array.isArray(p.clothes) && p.clothes.every((id) => KINDS.some((kind) => CLOTHES[kind][id]))
    && !!p.worn && KINDS.every((kind) => p.worn[kind] === START[kind] || (p.clothes.includes(p.worn[kind]) && CLOTHES[kind][p.worn[kind]] > 0));
  const isCompany = (c) => c === null || (!!c && typeof c.name === 'string' && nameFits(c.name) && cleanName(c.name) === c.name
    && (c.delivered === null || (Number.isInteger(c.delivered) && c.delivered >= 0 && c.delivered <= ORDERS.perDay * PRICES.billDays)));
  const isFamily = ({ family: f, day, home }) => !!f && (f.spouse === null || RIDERS.includes(f.spouse)) && typeof f.dog === 'boolean' && typeof f.cat === 'boolean'
    && (f.born === null || (Number.isInteger(f.born) && f.born >= 1 && f.born <= day && !!f.spouse && ownsHome(home)));
  const isOrder = (o) => !!o && !!LEVELS[o.road] && !!RECEIVERS[o.who] && Number.isFinite(o.rate) && Number.isFinite(o.clock)
    && (o.luck === null || Number.isFinite(o.luck)) && Number.isFinite(o.fine)
    && Array.isArray(o.cargo) && o.cargo.length === LEVELS[o.road].cargo.length && o.cargo.every((type) => Object.hasOwn(S.ITEMS, type));
  const isOrders = (list) => Array.isArray(list) && list.length > 0 && list.every(isOrder);
  const isCredit = ({ good, borrowed: b, day }) => isCount(good) && (b === null || (!!b && Object.hasOwn(LENDERS, b.from) && isCount(b.owes) && b.owes >= 1
    && b.owes <= LENDERS[b.from].most && isCount(b.left) && b.left >= 1 && b.left <= LENDERS[b.from].parts && isCount(b.day) && b.day >= 1 && b.day <= day
    && typeof b.debt === 'boolean'));
  const isCount = (n) => Number.isInteger(n) && n >= 0;
  const areOf = (list, ids) => Array.isArray(list) && new Set(list).size === list.length && list.every((id) => ids.includes(id));
  const isHomely = ({ furniture, next, care, today }) => areOf(furniture, Object.keys(FURNITURE)) && (next === null || isOrders(next))
    && (care === null || (!!care && !!CARS[care.car] && isCount(care.day)))
    && typeof today.nap === 'boolean' && isCount(today.snapped) && isCount(today.out) && areOf(today.evening, [...ACTIVITIES, ...Object.keys(OUTINGS)])
    && today.evening.length <= EVENING.room && today.evening.filter((id) => OUTINGS[id]).length <= 1;
  const isTraveller = ({ visits, day }) => !!visits && typeof visits === 'object' && !Array.isArray(visits)
    && Object.entries(visits).every(([id, on]) => Object.hasOwn(OUTINGS, id) && isCount(on) && on >= 1 && on <= day);
  const isCheer = ({ happy, beaten, day, today }) => isCount(happy) && happy <= HAPPY.most && typeof today.washed === 'boolean' && isCount(today.dust)
    && !!today.moods && !Array.isArray(today.moods) && Object.entries(today.moods).every(([id, by]) => (id in MOODS || id === 'day') && Number.isInteger(by))
    && (beaten === null || (!!beaten && !!RECEIVERS[beaten.who] && isCount(beaten.day) && beaten.day <= day && Number.isFinite(beaten.cost)));
  const isDared = ({ challenge: c, row, day }) => isCount(row) && row < day && (c === null || (!!c && Object.hasOwn(CHALLENGES, c.id) && isCount(c.need) && c.need > 0
    && isCount(c.have) && c.have <= c.need && (c.id === 'goods' ? Object.hasOwn(S.ITEMS, c.what) : c.id === 'who' ? Object.hasOwn(RECEIVERS, c.what) : c.what === null)));
  const isStock = (s) => !!s && typeof s === 'object' && !Array.isArray(s) && Object.entries(s).every(([type, n]) => S.ITEMS[type] && Number.isInteger(n) && n >= 0);
  // Tells a purse the game can run on from a missing or damaged one.
  function isPurse(p) {
    return isWallet(p) && (p.rider === null || RIDERS.includes(p.rider)) && isDressed(p) && typeof p.helmet === 'boolean' && isHome(p.home) && isCompany(p.company) && isFamily(p)
      && isStock(p.stock) && Number.isInteger(p.ingredients) && p.ingredients >= 0 && isOrders(p.orders)
      && !!p.today && Number.isFinite(p.today.trips) && Number.isFinite(p.today.market) && typeof p.today.cooked === 'boolean' && isHomely(p) && isPeace(p) && isCheer(p) && isCredit(p) && isTraveller(p) && isDared(p)
      && isCrash(p.today.crash) && (!p.today.crash || !!(p.orders[p.today.crash.order] || {}).done)
      && (p.trip === null || (!!p.trip && !!p.orders[p.trip.order] && Number.isFinite(p.trip.pay) && Number.isFinite(p.trip.clock) && Number.isFinite(p.trip.fine) && isCount(p.trip.snapped) && isStock(p.trip.used) && isCrash(p.trip.crash)));
  }

  // What the current vehicle and rider take on a trip (see KIT in sim.js), for one of the orders.
  function kit(p, order) {
    const { fuel, engine, shocks, brakes } = p.cars[p.car];
    return { vehicle: p.car, stock: p.stock, fuel, engine, shocks, brakes, straps: p.straps, energy: p.energy, water: p.water, tips: tipFactor(p),
      burn: p.care && p.care.car === p.car && p.care.day === p.day ? 1 - EVENING.fuel : 1,
      ...(order && { rate: order.rate, clock: order.clock, cargo: goodsOf(order) }) };
  }

  // What the player looks like: the names of the pictures, see drawRider in art.js.
  const look = (p) => ({ who: p.rider, ...p.worn, hat: p.helmet ? p.worn.hat : null });

  // Vehicles nobody drives, the best earner first.
  function idleCars(p) {
    return ORDER.flatMap((id) => Array(p.cars[id] ? p.cars[id].count - (id === p.car ? 1 : 0) : 0).fill(id)).reverse();
  }

  // ---- the company ----
  // The name as the game keeps it, '' when it is none. The player types it, so: composed letters (an accent typed apart from
  // its letter becomes one with it), no characters nobody sees, single spaces, and at least one letter or digit.
  function cleanName(typed) {
    const name = String(typed).replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ').replace(/[\p{Cf}\p{Cs}]/gu, '').normalize('NFC').replace(/\s+/g, ' ').trim();
    return /[\p{L}\p{N}]/u.test(name) ? name : '';
  }
  const nameFits = (name) => !!name && [...name].length <= COMPANY.name;
  // What it takes to open one, and how much of it the player has.
  const companyNeeds = (p) => [['cars', idleCars(p).length, COMPANY.cars], ['workers', p.workers, COMPANY.workers], ['money', p.money, COMPANY.price]]
    .map(([what, have, need]) => ({ what, have, need, ok: have >= need }));
  const canOpen = (p) => !p.company && companyNeeds(p).every((n) => n.ok);
  // It stays open whatever happens later, also with fewer workers.
  function openCompany(p, typed) {
    const name = cleanName(typed);
    if (!nameFits(name) || !canOpen(p)) return false;
    p.money -= COMPANY.price;
    p.today.market += COMPANY.price;
    // A contract runs from the first day of a week to its bills. Opened later in the week, the first one starts with the next week.
    p.company = { name, delivered: (p.day - 1) % PRICES.billDays ? null : 0 };
    return true;
  }
  const deliveredOf = (orders) => orders.filter((o) => o.done && o.done.delivered > 0).length;
  // The contract of this week, or null without a company. due: its last day. done: orders the player delivered for it, those of
  // today too, null while it has not started. What the workers do does not count.
  function contract(p) {
    if (!p.company) return null;
    const { delivered } = p.company, { goal, bonus } = COMPANY;
    return { goal, bonus, due: bills(p).due, done: delivered === null ? null : delivered + deliveredOf(p.orders) };
  }
  // What a worker brings back with a vehicle on a normal day.
  const crewEarns = (p, id) => Math.round(CARS[id].earns * (p.company ? COMPANY.earns : 1));
  // How many workers the player may have, vehicles aside. Older games may have more: they stay.
  const maxWorkers = (p) => (p.company ? Infinity : COMPANY.workers);

  // ---- the family ----
  const ownsHome = (home) => HOMES[home.id].price > 0;
  // Who is there already. id: a key of FAMILY.
  const has = (p, id) => (id === 'baby' ? p.family.born !== null : !!p.family[id]);
  // What it takes, and how much of it the player has. Pets take only money.
  function familyNeeds(p, id) {
    const needs = { spouse: [['day', p.day, FAMILY.spouse.day]], baby: [['spouse', +has(p, 'spouse'), 1], ['home', +ownsHome(p.home), 1]] }[id] || [];
    return [...needs, ['money', p.money, FAMILY[id].price]].map(([what, have, need]) => ({ what, have, need, ok: have >= need }));
  }
  const canJoin = (p, id) => !has(p, id) && familyNeeds(p, id).every((n) => n.ok);
  // One more in the family, for good. who: the character to marry, whatever the player's own is.
  function join(p, id, who) {
    if (!canJoin(p, id) || (id === 'spouse' && !RIDERS.includes(who))) return false;
    p.money -= FAMILY[id].price;
    p.today.market += FAMILY[id].price;
    if (id === 'spouse') p.family.spouse = who;
    else if (id === 'baby') p.family.born = p.day;
    else p.family[id] = true;
    feel(p, id);
    return true;
  }

  // The first day at school of the child that is there, and whether it has come.
  const schoolDay = (p) => p.family.born + SCHOOL.after;
  const atSchool = (p) => has(p, 'baby') && p.day >= schoolDay(p);
  // The school fee on the bills of the day `due`, 0 when school has not started by then.
  function schoolFee(p, due) {
    if (!has(p, 'baby') || due < schoolDay(p)) return 0;
    return Math.min(SCHOOL.most, SCHOOL.fee + SCHOOL.rise * Math.floor((due - schoolDay(p)) / PRICES.billDays));
  }
  // What the doctor costs this night, 0 when the child is well. Draws luck only when there is a child, from the day after its birth on.
  function doctorBill(p, random) {
    if (!has(p, 'baby') || p.day <= p.family.born) return 0;
    if (random() >= DOCTOR.chance * (p.today.cooked ? DOCTOR.cooked : 1)) return 0;
    const { from, to, step } = DOCTOR;
    return from + step * Math.floor(random() * ((to - from) / step + 1));
  }

  // The next bills, seen from `day`. due: the day they are paid in the evening. items: what for, without the ones that cost
  // nothing. A new weekly cost is one more item here, and a text `bill.<name>`.
  function bills(p, day = p.day) {
    const { rent, fees } = HOMES[p.home.id], due = Math.ceil(day / PRICES.billDays) * PRICES.billDays;
    const items = Object.fromEntries(Object.entries({ rent, fees, loan: p.home.left ? weeklyPart(p.home.id) : 0, office: p.company ? COMPANY.office : 0,
      ...Object.fromEntries(Object.keys(FAMILY).map((id) => [id, has(p, id) ? FAMILY[id].cost : 0])), school: schoolFee(p, due), ...lentPart(p, due) }).filter(([, cost]) => cost));
    return { due, items, total: Object.values(items).reduce((a, b) => a + b, 0) };
  }

  // ---- borrowing money ----
  // One part of a loan. Every part pays back the same and has the same interest.
  const interest = ({ from, owes, left }) => Math.round((owes * LENDERS[from].parts * LENDERS[from].rate) / left);
  const payBack = ({ owes, left }) => Math.ceil(owes / left);
  const partOf = (loan) => payBack(loan) + interest(loan);
  const afterPart = (loan) => { const owes = loan.owes - payBack(loan); return owes > 0 ? { ...loan, owes, left: loan.left - 1 } : null; };
  // The part in the bills of the day `due`. The first one is never due on the day the money was taken.
  const lentPart = ({ borrowed: b }, due) => (b && due > b.day ? { [b.from]: partOf(b) } : {});
  // A loan until its end: the next part, the day of it and of the last one, how many parts, and what they cost together.
  function outlook(loan, day) {
    const { billDays } = PRICES, first = Math.ceil(Math.max(day, loan.day + 1) / billDays) * billDays;
    let total = 0, parts = 0;
    for (let l = loan; l; l = afterPart(l)) { total += partOf(l); parts++; }
    return { part: partOf(loan), parts, first, last: first + billDays * (parts - 1), total, interest: total - loan.owes };
  }
  // The most one of the LENDERS gives this player.
  const lendMost = (p, from) => { const { most, order } = LENDERS[from]; return Math.min(most, order ? Math.floor((p.good * order) / LEND_STEP) * LEND_STEP : most); };
  // Why nobody lends money now, or null: 'open' (one loan at a time, so a loan never pays a loan), 'debt' (the bank wants a
  // wallet that is not below zero), 'old' (a debt that saw two bills: the neighbour does not believe in it either), 'new' (the
  // bank does not know the player yet).
  function whyNoLoan(p, from) {
    if (p.borrowed) return 'open';
    if (debtAge(p) >= PRICES.debtBills) return 'old';
    if (from === 'bank' && (p.money < 0 || debtAge(p))) return 'debt';
    return lendMost(p, from) < LEND_STEP ? 'new' : null;
  }
  const newLoan = (p, from, amount) => ({ from, owes: amount, left: LENDERS[from].parts, day: p.day, debt: p.money < 0 || debtAge(p) > 0 });
  // What the player sees before saying yes.
  const terms = (p, from, amount) => outlook(newLoan(p, from, amount), p.day);
  function borrow(p, from, amount) {
    if (!LENDERS[from] || whyNoLoan(p, from) || !Number.isInteger(amount) || amount < LEND_STEP || amount % LEND_STEP || amount > lendMost(p, from)) return false;
    p.borrowed = newLoan(p, from, amount);
    p.money += amount;
    return true;
  }
  // What it costs to pay `amount` of the loan back today: the interest of this week for it is due, the one of later weeks is not.
  const early = ({ borrowed: b }, amount) => amount + Math.ceil((interest(b) * amount) / b.owes);
  // Pays back a part of the loan, or all of it. The last day stays, the parts get smaller.
  function repay(p, amount) {
    const b = p.borrowed;
    if (!b || !Number.isInteger(amount) || amount < 1 || amount > b.owes || early(p, amount) > p.money) return false;
    p.money -= early(p, amount);
    b.owes -= amount;
    if (!b.owes) p.borrowed = null;
    if (outOfDebt(p)) p.today.debt = 0;
    return true;
  }

  // How many people eat a meal cooked at home. The family is counted here and nowhere else.
  // The food of a baby is part of its weekly cost.
  const eaters = (p) => (p.family.spouse ? 2 : 1);
  // The ingredients of one meal for everybody at home.
  const mealPrice = (p) => PRICES.ingredients + PRICES.eater * (eaters(p) - 1);

  // ---- the evening at home ----
  // Why an activity cannot be done now, or null when it can: 'crash' (in hospital), 'spouse' (cooks already), 'done' (once an
  // evening each), 'full' (no room left), 'empty' (nothing to cook), 'whole' (no strap to mend).
  function whyNot(p, id) {
    const { crash, evening, cooked, snapped } = p.today;
    if (crash) return 'crash';
    if (id === 'cook' && p.family.spouse) return 'spouse';
    if (evening.includes(id) || (id === 'cook' && cooked)) return 'done';
    if (evening.length >= EVENING.room) return 'full';
    if (id === 'cook' && !p.ingredients) return 'empty';
    if (id === 'mend' && (!snapped || p.straps >= PRICES.maxStraps)) return 'whole';
    return null;
  }
  // Does one of ACTIVITIES. None of them costs money, and each takes one of the places of the evening.
  function spend(p, id) {
    if (!ACTIVITIES.includes(id) || whyNot(p, id)) return false;
    p.today.evening.push(id);
    if (id === 'cook') { p.ingredients--; p.today.cooked = true; feel(p, 'meal'); }
    if (id === 'time') feel(p, hasKin(p) ? 'time' : 'parents');
    if (id === 'care') p.care = { car: p.car, day: p.day + 1 };
    if (id === 'mend') { p.straps++; p.today.snapped--; }
    return true; // the energy of `time`: see wakeUp()
  }

  // ---- going out ----
  // Where the player is or has been today: one of OUTINGS, or null.
  const wentOut = (p) => p.today.evening.find((id) => OUTINGS[id]) || null;
  // Who comes along: ids of FAMILY. A baby is too small for some places until it goes to school.
  const companions = (p, id) => OUTINGS[id].kin.filter((kin) => has(p, kin) && (kin !== 'baby' || !OUTINGS[id].school || atSchool(p)));
  // How much of its happiness a place gives today, from 0 to 1.
  const freshness = (p, id) => (id in p.visits ? Math.min(1, (p.day - p.visits[id]) / OUTINGS[id].rest) : 1);
  // What must stay in the wallet for tonight: the dinner of the spouse and the bills, so that going out never makes a debt.
  function tonight(p) {
    const { due, total } = bills(p), meal = dinner(p);
    return (meal ? meal.price : 0) + (due === p.day ? total : 0);
  }
  // One of OUTINGS, today: { price, happy, energy, kin, fresh, again, stop }. again: the day it is as good as new.
  // stop: why the player cannot go now, or null: 'crash' (in hospital), 'out' (was out today), 'full' (no room left in the
  // evening), 'closed' (another part of the day), 'tired' (not enough energy), 'money', 'tonight' (the money is for tonight).
  function outing(p, id) {
    const o = OUTINGS[id], kin = companions(p, id), fresh = freshness(p, id);
    const price = o.price + o.each * kin.filter((k) => k === 'spouse' || k === 'baby').length;
    const energy = o.energy > 0 ? Math.max(0, Math.min(o.energy, sleepEnergy(p) - p.energy)) : o.energy;
    const stop = p.today.crash ? 'crash' : wentOut(p) ? 'out' : p.today.evening.length >= EVENING.room ? 'full'
      : !o.when.includes(dayPart(p)) ? 'closed' : p.energy + o.energy < 0 ? 'tired'
        : p.money < price ? 'money' : p.money - price < tonight(p) ? 'tonight' : null;
    return { price, happy: Math.round((o.happy + TOGETHER * kin.length) * fresh), energy, kin, fresh, again: id in p.visits ? p.visits[id] + o.rest : p.day, stop };
  }
  // → what it gave, or null when it is not possible.
  function goOut(p, id) {
    if (!Object.hasOwn(OUTINGS, id)) return null;
    const trip = outing(p, id);
    if (trip.stop) return null;
    p.money -= trip.price;
    p.today.out += trip.price;
    p.energy += trip.energy;
    p.today.evening.push(id);
    p.visits[id] = p.day;
    feel(p, id, trip.happy);
    return trip;
  }
  const activitiesLeft = (p) => EVENING.room - p.today.evening.length;
  // One cooked meal an evening. After a crash the player sleeps in hospital, not at home. Married, the spouse cooks: see dinner().
  const canCook = (p) => !whyNot(p, 'cook');
  const cook = (p) => spend(p, 'cook');

  const owns = (p, id) => p.furniture.includes(id);
  // What all the furniture together adds to one thing.
  const comfort = (p, what) => p.furniture.reduce((sum, id) => sum + (FURNITURE[id][what] || 0), 0);
  function furnish(p, id) {
    if (!FURNITURE[id] || owns(p, id) || FURNITURE[id].price > p.money) return false;
    p.money -= FURNITURE[id].price;
    p.today.market += FURNITURE[id].price;
    p.furniture.push(id);
    feel(p, 'furniture');
    return true;
  }

  // The energy of a nap, 0 when there is none: once a day, between two orders, and never over what a night in this home gives.
  function napEnergy(p) {
    if (p.today.nap || p.today.crash || p.orders.every((o) => o.done || soldOut(p, o))) return 0;
    return Math.max(0, Math.min(EVENING.nap + comfort(p, 'nap'), sleepEnergy(p) - p.energy));
  }
  function nap(p) {
    const energy = napEnergy(p);
    if (!energy) return false;
    p.energy += energy;
    p.today.nap = true;
    return true;
  }

  // Someone to spend the evening with at home. Without anybody the player calls the parents.
  const hasKin = (p) => Object.keys(FAMILY).some((id) => has(p, id));
  // The energy it gives the next morning.
  const timeEnergy = (p) => (hasKin(p) ? EVENING.family : EVENING.parents) + comfort(p, 'time');

  // The dinner the spouse makes this evening, or null. price: what it takes from the wallet when the player goes to sleep.
  // Ingredients still at home are used first. No money for it: no dinner, never a debt.
  function dinner(p) {
    if (!p.family.spouse || p.today.cooked || p.today.crash) return null;
    const price = p.ingredients ? 0 : mealPrice(p);
    return price > Math.max(0, p.money) ? null : { price };
  }
  // The energy a night without dinner gives back up to.
  const sleepEnergy = (p) => Math.min(1, HOMES[p.home.id].sleep + (p.family.cat ? FAMILY.cat.sleep : 0) + comfort(p, 'sleep'));
  // The energy on the next morning. A night never takes any, only the hospital does. Time with the family and happiness come
  // on top of that, over 100% too, but they do not add up from day to day. An unhappy player rests a little worse.
  // It counts how happy the player goes to bed, before the night moves it: so home can show the number.
  function wakeUp(p, cooked = p.today.cooked || !!dinner(p)) {
    const happy = cheerEnergy(p), slept = Math.max(p.energy, (cooked ? 1 : sleepEnergy(p)) + Math.min(0, happy));
    const extra = (p.today.evening.includes('time') ? timeEnergy(p) : 0) + Math.max(0, happy);
    const rested = Math.max(slept, Math.min(slept, 1) + extra);
    return p.today.crash ? Math.min(rested, HOSPITAL_ENERGY) : rested;
  }

  // Everything on sale. `stop` says why it cannot be bought now, money aside.
  function goods(p) {
    const car = p.cars[p.car], { name, tank } = VEHICLES[p.car];
    const room = tank - car.fuel, full = Math.ceil(room * PRICES.fuel);
    // Not enough money for a full tank: fill what the money buys.
    const paid = Math.max(0, Math.min(full, p.money));
    const list = [
      { id: 'fuel', group: t('group.trip'), name: t('fuel'), price: paid || full, stop: room < 0.05 && t('fuel.stop'),
        note: t('fuel.note', { car: name, fuel: one(car.fuel), tank }),
        give: () => { car.fuel = paid === full ? tank : car.fuel + paid / PRICES.fuel; } },
      { id: 'food', group: t('group.trip'), name: t('food'), price: PRICES.food, stop: p.energy > 0.95 && t('food.stop'),
        note: t('food.note', { energy: percent(p.energy), tired: percent(S.TUNE.tiredBelow) }),
        give: () => { p.energy = 1; } },
      { id: 'ingredients', group: t('group.trip'), name: t('ingredients'), price: mealPrice(p), stop: p.family.spouse ? t(`ingredients.${p.family.spouse}`) : p.ingredients >= PRICES.maxIngredients && t('ingredients.stop'),
        note: t('ingredients.note', { n: p.ingredients }),
        give: () => { p.ingredients++; } },
      { id: 'water', group: t('group.trip'), name: t('water'), price: PRICES.water, stop: p.water >= PRICES.maxWater && t('water.stop'),
        note: t('water.note', { energy: percent(S.TUNE.waterEnergy), n: p.water }),
        give: () => { p.water++; } },
      { id: 'strap', group: t('group.trip'), name: t('straps'), price: PRICES.strap, stop: p.straps >= PRICES.maxStraps && t('straps.stop'),
        note: t('straps.note', { n: p.straps }),
        give: () => { p.straps++; } },
      { id: 'helmet', group: t('group.safety'), name: t('helmet'), price: PRICES.helmet, stop: p.helmet && t('helmet.stop'),
        note: t('helmet.note'),
        give: () => { p.helmet = true; } },
    ];
    for (const id of Object.keys(PRICES.tuning)) {
      list.push({ id, group: t('group.tuning', { car: name.toLowerCase() }), name: t(id), note: t(`${id}.note`), price: PRICES.tuning[id] * CARS[p.car].tuning,
        stop: car[id] && t('tuning.stop'), give: () => { car[id] = true; } });
    }
    for (const id of ORDER) {
      const own = p.cars[id] ? p.cars[id].count : 0, v = VEHICLES[id];
      const what = v.loads === 1 ? t('buy.anywhere') : t(LEVELS.every((l) => fits(l, id)) ? 'buy.loads' : 'buy.loadsNoAlley', { n: v.loads });
      list.push({ id: 'buy-' + id, group: t('group.cars'), name: v.name, price: CARS[id].price, stop: false,
        note: t('buy.note', { what, money: money(crewEarns(p, id)), n: own }),
        give: () => { if (own) p.cars[id].count++; else p.cars[id] = newCar(id); } });
    }
    return list.concat(homes(p), clothes(p));
  }

  // The clothes for sale. What is bought is put on at once. own and on: bought, and worn right now.
  function clothes(p) {
    return KINDS.flatMap((kind) => Object.keys(CLOTHES[kind]).filter((id) => CLOTHES[kind][id]).map((id) => {
      const own = p.clothes.includes(id);
      return { id, kind, own, on: p.worn[kind] === id, group: t('group.clothes'), name: t(`clothes.${id}`), price: CLOTHES[kind][id],
        stop: own ? t('clothes.own') : kind === 'hat' && !p.helmet && t('clothes.helmet'),
        give: () => { p.clothes.push(id); p.worn[kind] = id; feel(p, 'clothes'); } };
    }));
  }
  // Puts on something bought, or takes it off again: then what everybody starts with is on. Free, as often as you like.
  function wear(p, id) {
    const kind = KINDS.find((k) => CLOTHES[k][id]);
    if (!kind || !p.clothes.includes(id)) return false;
    p.worn[kind] = p.worn[kind] === id ? START[kind] : id;
    return true;
  }

  // The home of the player, and every better one: paid at once, or in parts. Never a smaller one.
  // One loan at a time. The old home is left behind, nothing in this game can be sold.
  function homes(p) {
    const ids = Object.keys(HOMES), { id: now, left } = p.home, group = t('group.homes');
    const about = (id) => t('homes.sleep', { energy: percent(HOMES[id].sleep) }) + ' '
      + (HOMES[id].rent ? t('homes.rent', { money: money(HOMES[id].rent) }) : HOMES[id].fees ? t('homes.fees', { money: money(HOMES[id].fees) }) : t('homes.free'));
    const list = [{ id: 'home', group, name: HOMES[now].name, price: 0, stop: t('homes.stop'),
      note: about(now) + (left ? ' ' + t('homes.left', { n: left, money: money(weeklyPart(now)) }) : ''), give() {} }];
    for (const id of ids.slice(ids.indexOf(now) + 1)) {
      const stop = left > 0 && t('homes.loan.stop'), { name, price } = HOMES[id];
      const leave = HOMES[now].price ? ' ' + t('homes.leave', { home: HOMES[now].name.toLowerCase() }) : '';
      list.push({ id: 'buy-' + id, group, name, price, stop, note: about(id) + leave, give: () => { p.home = homeOf(id); feel(p, 'home'); } });
      list.push({ id: 'loan-' + id, group, name: t('homes.loan', { home: name }), price: downPayment(id), stop,
        note: t('homes.loan.note', { down: percent(LOAN.down), n: LOAN.parts, money: money(weeklyPart(id)) }),
        give: () => { p.home = homeOf(id, LOAN.parts); feel(p, 'home'); } });
    }
    return list;
  }

  function buy(p, id) {
    const g = goods(p).find((x) => x.id === id);
    if (!g || g.stop || g.price > p.money) return false;
    p.money -= g.price;
    p.today.market += g.price;
    g.give();
    return true;
  }

  // What the worker number n costs a day. In a company the ones after the first few want more and more.
  const wage = (p, n) => PRICES.wage + (p.company ? COMPANY.raise * Math.max(0, n - COMPANY.workers) : 0);
  const canHire = (p) => p.workers < Math.min(idleCars(p).length, maxWorkers(p));
  function hire(p) { if (!canHire(p)) return false; p.workers++; return true; }
  function fire(p) { if (!p.workers) return false; p.workers--; return true; }
  function ride(p, id) { if (!p.cars[id]) return false; p.car = id; return true; }
  const fits = (level, car) => !level.cars || level.cars.includes(car);

  // The best pay of a road at the full price list (rate 1), never below zero even when the trip cost money.
  const bestPay = (best, pay) => Math.max(0, best, pay);

  // The player goes home to sleep: dinner, the income of the spouse, workers, then the contract and the bills when the week is over, the doctor, how the day felt, then the next morning.
  // Money below zero is debt. It may last over `debtBills` evenings with bills. Still in debt on the next ones, before they
  // are paid: the game is lost. A wallet back at zero ends the debt, a later one starts from the beginning.
  function endDay(p, random = Math.random) {
    closeTrip(p); // never on the road here, but a trip must not get lost
    const { day, orders, today } = p;
    const meal = dinner(p); // before the income, so it is the dinner the player saw at home
    if (meal) {
      p.money -= meal.price;
      if (!meal.price) p.ingredients--;
      today.cooked = true;
    }
    const spouse = p.family.spouse && { who: p.family.spouse, earned: FAMILY.spouse.earns };
    if (spouse) p.money += spouse.earned;
    const breaks = p.family.dog ? FAMILY.dog.breaks : BREAKS;
    const crew = idleCars(p).slice(0, p.workers).map((id, i) => {
      const luck = random(); // on a bad day something breaks and nothing comes in
      const earned = luck < breaks ? 0 : Math.round(crewEarns(p, id) * (0.7 + luck * 0.6));
      return { name: VEHICLES[id].name, earned, wage: wage(p, i + 1) };
    });
    p.money += crew.reduce((sum, c) => sum + c.earned - c.wage, 0);
    const { due, items, total } = bills(p, day), deal = contract(p), delivered = deliveredOf(orders);
    // The bonus comes before the bills, so it helps to pay them.
    const bonus = deal && day === due && deal.done >= deal.goal ? deal.bonus : 0;
    p.money += bonus;
    const challenge = settleDare(p); // before the bills too
    if (deal) p.company.delivered = day === due ? 0 : deal.done;
    const paid = day === due ? items : null; // empty for a home that costs nothing
    if (outOfDebt(p)) today.debt = 0; // paid back before these bills: what they leave open is a new debt
    const lost = !!paid && debtAge(p) >= PRICES.debtBills && p.money < 0;
    if (paid) {
      p.money -= total;
      if (p.home.left) p.home.left--;
    }
    // The neighbour got his part from an empty wallet. The bank only writes it down.
    const late = paid && paid.lender && p.money < 0 ? LENDERS.lender.late : 0;
    p.money -= late;
    if (paid && p.borrowed && paid[p.borrowed.from]) p.borrowed = afterPart(p.borrowed);
    const doctor = doctorBill(p, random); // after `lost`: a child that falls ill never loses the game this evening
    p.money -= doctor;
    p.energy = wakeUp(p, today.cooked); // the income came after dinner time
    // What the evening does to the happiness. In hospital there is dinner and a bath.
    if (meal) feel(p, 'meal');
    if (!today.crash && !today.cooked) feel(p, 'hungry');
    if (!today.crash && today.dust) feel(p, 'dusty');
    if (doctor) feel(p, 'sick');
    if (p.money < 0) feel(p, 'debt');
    if (late) feel(p, 'lender');
    feel(p, 'day', -dayTakes(p));
    p.water = Math.max(p.water, Math.min(PRICES.maxWater, p.water + comfort(p, 'water'))); // cold from the fridge
    p.day++;
    morning(p, random);
    return { day, delivered, orders: orders.length, trips: today.trips, market: today.market, out: today.out, crash: today.crash,
      fines: orders.reduce((sum, o) => sum + o.fine, 0), meal, spouse, crew, doctor, contract: deal && { ...deal, bonus }, challenge, paid, late, lost, money: p.money, moods: today.moods, happy: p.happy };
  }

  return { CHALLENGES, DARE, dareMoney, undared, newChallenge, dareState, OUTINGS, TOGETHER, unseen, wentOut, companions, freshness, tonight, outing, goOut, LENDERS, LEND_STEP, credit, lendMost, whyNoLoan, terms, outlook, borrow, early, repay, HAPPY, MOODS, cheer, feel, tipFactor, cheerEnergy, dayTakes, canBathe, bathe, fightBill, ANGER, peace, temper, PRICES, CARS, COMPANY, FAMILY, SCHOOL, DOCTOR, BREAKS, single, has, schoolDay, atSchool, familyNeeds, canJoin, join, dinner, sleepEnergy, RIDERS, CLOTHES, wardrobe, wear, ORDERS, SWAPS, FROM, goodsOf, STOCK, SCARCE, PLENTY, makeStock, stockNews, stockLeft, offer, soldOut, PARTS, dayPart, HOMES, LOAN, HOSPITAL_ENERGY, downPayment, weeklyPart, rentedRoom, newPurse, morning, isWallet, isPurse, canTake, nextOrder, orderValue, crashBill, trackTrip, closeTrip,
    cleanName, nameFits, companyNeeds, canOpen, openCompany, contract, maxWorkers, wage, canHire, debtDay, kit, look, goods, buy, hire, fire, ride, fits, idleCars, bills, bestPay, eaters, mealPrice, canCook, cook, wakeUp, endDay, EVENING, ACTIVITIES, FURNITURE, bare, atHome, tomorrow, whyNot, spend, activitiesLeft, owns, furnish, napEnergy, nap, hasKin, timeEnergy, CHECK, checkChance, RESCUE, rescues, rescue, setOff };
});
