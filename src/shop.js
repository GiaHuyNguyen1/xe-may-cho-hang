// The money side of the game: wallet, market, vehicles, workers and weekly bills. No drawing.
// Runs in the browser and in Node (test/). Money is in thousands of VND. One trip is one day.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sim.js'));
  else root.Shop = factory(root.Sim);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (S) {
  'use strict';
  const { VEHICLES } = S;

  // Every price is here.
  const PRICES = {
    startMoney: 100,
    fuel: 25,             // per litre
    strap: 30, maxStraps: 2,
    water: 10, maxWater: 3,
    food: 25,
    tuning: { engine: 600, shocks: 500, brakes: 350 }, // for the motorbike, others cost more
    wage: 90,             // per worker and day
    billDays: 7,
    rent: 500,
    school: 300, schoolRise: 100, // the school fee goes up every week
  };
  // price: to buy one. earns: what a worker brings back with it on a normal day, fuel paid.
  // tuning: how much more its upgrades cost than those of the motorbike.
  const CARS = {
    xemay: { price: 900, earns: 190, tuning: 1 },
    bagac: { price: 2000, earns: 350, tuning: 1.5 },
    tai: { price: 6000, earns: 750, tuning: 3 },
    ben: { price: 11000, earns: 1200, tuning: 4 },
  };
  const TUNING = {
    engine: ['Máy mạnh hơn', 'Chạy nhanh hơn 15%, leo dốc khoẻ hơn'],
    shocks: ['Phuộc êm', 'Bớt xóc, dây sờn chậm hơn 40%'],
    brakes: ['Thắng đĩa', 'Phanh ăn hơn 50%'],
  };
  const ORDER = Object.keys(CARS); // cheapest first

  const newCar = (id) => ({ count: 1, fuel: VEHICLES[id].tank, engine: false, shocks: false, brakes: false });

  function newPurse() {
    return { day: 1, money: PRICES.startMoney, energy: 1, water: 1, straps: 0, workers: 0, car: 'xemay', cars: { xemay: newCar('xemay') } };
  }

  // A saved purse, or a new one when the save is missing or damaged.
  function readPurse(text) {
    try {
      const p = JSON.parse(text);
      const numbers = [p.day, p.money, p.energy, p.water, p.straps, p.workers];
      const cars = Object.entries(p.cars);
      if (numbers.every(Number.isFinite) && p.cars[p.car]
        && cars.every(([id, c]) => CARS[id] && c.count >= 1 && Number.isFinite(c.fuel))) return p;
    } catch { /* fall through */ }
    return newPurse();
  }

  // What the current vehicle and rider take on a trip (see KIT in sim.js).
  function kit(p) {
    const { fuel, engine, shocks, brakes } = p.cars[p.car];
    return { vehicle: p.car, fuel, engine, shocks, brakes, straps: p.straps, energy: p.energy, water: p.water };
  }

  // Vehicles nobody drives, the best earner first.
  function idleCars(p) {
    return ORDER.flatMap((id) => Array(p.cars[id] ? p.cars[id].count - (id === p.car ? 1 : 0) : 0).fill(id)).reverse();
  }

  const bills = (day) => {
    const week = Math.ceil(day / PRICES.billDays);
    return { due: week * PRICES.billDays, rent: PRICES.rent, school: PRICES.school + PRICES.schoolRise * (week - 1) };
  };

  // Everything on sale. `stop` says why it cannot be bought now, money aside.
  function goods(p) {
    const car = p.cars[p.car], { name, tank } = VEHICLES[p.car];
    const room = tank - car.fuel, full = Math.ceil(room * PRICES.fuel);
    // Not enough money for a full tank: fill what the money buys.
    const paid = Math.max(0, Math.min(full, p.money));
    const list = [
      { id: 'fuel', group: 'Cho chuyến tới', name: 'Đổ xăng', price: paid || full, stop: room < 0.05 && 'Đầy bình',
        note: `${name}: còn ${car.fuel.toFixed(1).replace('.', ',')}/${tank} lít`,
        give: () => { car.fuel = paid === full ? tank : car.fuel + paid / PRICES.fuel; } },
      { id: 'food', group: 'Cho chuyến tới', name: 'Cơm tấm', price: PRICES.food, stop: p.energy > 0.95 && 'Đang no',
        note: `Hồi đầy sức. Sức bây giờ ${Math.round(p.energy * 100)}%, dưới ${S.TUNE.tiredBelow * 100}% thì phanh yếu`,
        give: () => { p.energy = 1; } },
      { id: 'water', group: 'Cho chuyến tới', name: 'Nước uống', price: PRICES.water, stop: p.water >= PRICES.maxWater && 'Đủ chai',
        note: `Uống lúc đang chạy, hồi ${S.TUNE.waterEnergy * 100}% sức. Đang có ${p.water}`,
        give: () => { p.water++; } },
      { id: 'strap', group: 'Cho chuyến tới', name: 'Dây ràng', price: PRICES.strap, stop: p.straps >= PRICES.maxStraps && 'Đủ dây',
        note: `Thêm một dây cho mọi tuyến, đứt thì mất. Đang có ${p.straps}`,
        give: () => { p.straps++; } },
    ];
    for (const [id, [title, note]] of Object.entries(TUNING)) {
      list.push({ id, group: `Độ ${name.toLowerCase()}`, name: title, note, price: PRICES.tuning[id] * CARS[p.car].tuning,
        stop: car[id] && 'Đã độ', give: () => { car[id] = true; } });
    }
    for (const id of ORDER) {
      const own = p.cars[id] ? p.cars[id].count : 0, v = VEHICLES[id];
      list.push({ id: 'buy-' + id, group: 'Mua xe', name: v.name, price: CARS[id].price, stop: false,
        note: `${v.loads > 1 ? `Hàng nhiều gấp ${v.loads}` : 'Vào được mọi hẻm'}${S.LEVELS.every((l) => fits(l, id)) ? '' : ', không vào được hẻm'}. `
          + `Người làm chạy được khoảng ${CARS[id].earns}k một ngày. Đang có ${own}`,
        give: () => { if (own) p.cars[id].count++; else p.cars[id] = newCar(id); } });
    }
    return list;
  }

  function buy(p, id) {
    const g = goods(p).find((x) => x.id === id);
    if (!g || g.stop || g.price > p.money) return false;
    p.money -= g.price;
    g.give();
    return true;
  }

  function hire(p) { if (p.workers >= idleCars(p).length) return false; p.workers++; return true; }
  function fire(p) { if (!p.workers) return false; p.workers--; return true; }
  function ride(p, id) { if (!p.cars[id]) return false; p.car = id; return true; }
  const fits = (level, car) => !level.cars || level.cars.includes(car);

  // Ends the day after a trip: pay, workers, then the bills when the week is over.
  // Money below zero is debt. Still in debt when the next bills come: the game is lost.
  function endDay(p, sim, random = Math.random) {
    const car = p.cars[p.car], day = p.day;
    car.fuel = sim.fuel;
    p.energy = sim.energy;
    p.water = sim.water;
    // The straps of the customer snap first, the bought ones after.
    p.straps -= Math.max(0, sim.snapped - sim.level.straps);
    const trip = sim.result().total;
    const crew = idleCars(p).slice(0, p.workers).map((id) => {
      const luck = random(); // one day in ten something breaks and nothing comes in
      const earned = luck < 0.1 ? 0 : Math.round(CARS[id].earns * (0.7 + luck * 0.6));
      return { name: VEHICLES[id].name, earned, wage: PRICES.wage };
    });
    p.money += trip + crew.reduce((sum, c) => sum + c.earned - c.wage, 0);
    const { due, rent, school } = bills(day);
    const paid = day === due ? { rent, school } : null;
    const lost = !!paid && p.money < 0;
    if (paid) p.money -= rent + school;
    p.day++;
    return { day, trip, crew, paid, lost, money: p.money };
  }

  return { PRICES, CARS, newPurse, readPurse, kit, goods, buy, hire, fire, ride, fits, idleCars, bills, endDay };
});
