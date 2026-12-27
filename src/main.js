// Screen, input and camera. Rules and physics live in sim.js.
(function () {
  'use strict';
  const { Sim: Game, LEVELS, TUNE, VEHICLES, START_X, DT, groundY, clearance } = window.Sim;
  const { Shop, Save, Art, Receivers, Texts } = window;
  const { t, one, two, percent, money, signed } = Texts;
  const $ = (id) => document.getElementById(id);
  const canvas = $('c'), ctx = canvas.getContext('2d');
  const INK = '#2b2320';
  const TOUCH_LIFT = 70; // px: keeps the held item visible above the finger

  let orderIndex = 0, levelIndex = 0, sim = null; // the order on screen, its road, and the trip
  const stacks = {};               // how the player loaded each vehicle for each road the last time
  let held = null;                 // id of the item the player is placing
  let heldAngle = 0;
  let tying = false;               // the next click on a stacked item ties or unties a strap
  let pointer = null;              // {x, y} in canvas px
  let pressed = null;              // where the pointer went down, to tell a tap from a drag
  const keys = { gas: false, brake: false };
  const touches = new Map();       // pointerId → 'gas' | 'brake'
  let floats = [];                 // texts drifting up next to the vehicle while loading
  let notes = [];                  // what happens on the way, above the rider, the newest one last
  let tracked = 0;                 // when the trip was last saved
  let shake = 0, now = 0;
  const cam = { x: START_X, y: 1, scale: 100, px: 0, py: 0 };
  const view = { w: 0, h: 0 };

  let purse = Shop.newPurse(), best = LEVELS.map(() => 0); // best pay per road, at the full price list
  try {
    const saved = Save.load(localStorage, LEVELS.length);
    ({ purse, best } = saved);
    $('newer').hidden = !saved.newer;
  } catch { /* private mode: nothing saved */ }
  function save() { try { Save.write(localStorage, { purse, best }); } catch { /* private mode */ } }

  // ---- language ----
  let chosen = null;
  try { chosen = localStorage.getItem(Texts.KEY); } catch { /* private mode: the language of the browser */ }
  Texts.use(Texts.pick(chosen, navigator.language));

  // The words of the page that do not change while playing. The rest is written when it is shown.
  function drawWords() {
    document.documentElement.lang = Texts.language();
    document.title = t('title');
    for (const el of document.querySelectorAll('[data-text]')) {
      if (el.dataset.hotkey) keyLabel(el.id, t(el.dataset.text), el.dataset.hotkey); else el.textContent = t(el.dataset.text);
    }
    $('keys').textContent = t(matchMedia('(pointer: coarse)').matches ? 'keys.touch' : 'keys.keyboard');
    $('languages').setAttribute('aria-label', t('language'));
    for (const b of $('languages').children) {
      const on = b.lang === Texts.language();
      b.className = on ? 'on' : '';
      b.setAttribute('aria-pressed', on);
      b.setAttribute('aria-label', t(`language.${b.lang}`));
    }
  }

  // Only while loading. Nothing but words is drawn again: the goods stay where they are.
  function setLanguage(lang) {
    Texts.use(lang);
    try { localStorage.setItem(Texts.KEY, lang); } catch { /* private mode: until the page is closed */ }
    floats = [];
    drawWords();
    drawTray();
    sizeMap();
  }

  // ---- phases ----
  const stackKey = () => `${levelIndex} ${sim.kit.vehicle}`;

  // Puts an order of the day on screen, loaded like the last time on its road.
  function open(index) {
    if (sim && sim.phase === 'load') stacks[stackKey()] = sim.snapshot();
    orderIndex = index;
    const order = purse.orders[index];
    levelIndex = order.road;
    sim = new Game(levelIndex, Shop.kit(purse, order));
    sim.restore(stacks[stackKey()] || []);
    heldAngle = 0;
    held = nextUnplaced();
    tying = false;
    floats = [];
    notes = [];
    keys.gas = keys.brake = false;
    touches.clear();
    $('result').hidden = true;
    afterMarket = openNext;
    snapCamera();
    refresh();
  }

  // The order on screen if it is still open, else the next one. None left: the evening.
  function openNext() {
    const next = Shop.canTake(purse, orderIndex) ? orderIndex : Shop.nextOrder(purse);
    open(next < 0 ? 0 : next);
    if (next < 0) showEvening();
  }

  function go() {
    if (sim.phase !== 'load' || !Shop.canTake(purse, orderIndex) || !sim.cargo.some((i) => i.body)) return;
    if (sim.spent()) { showSpent(); return; }
    stacks[stackKey()] = Shop.setOff(purse, orderIndex, sim);
    held = null;
    tying = false;
    track();
    refresh();
  }

  // The trip is saved while it runs: closing the page does not undo it.
  function track() { Shop.trackTrip(purse, orderIndex, sim); tracked = now; save(); }

  // Pays the tracked trip, once. → the trip, or null
  function closeTrip() {
    const trip = Shop.closeTrip(purse);
    if (trip && trip.over) {
      const { road, rate } = purse.orders[trip.order], before = best[road];
      best[road] = Shop.bestPay(before, Math.round(trip.pay / rate));
      trip.record = best[road] > before;
    }
    save();
    return trip;
  }

  // No fuel or no energy: the vehicle does not move until the player does something about it, before the start or on the road.
  function showSpent() {
    const spent = sim.spent(), loading = sim.phase === 'load', { name } = VEHICLES[purse.car];
    keys.gas = keys.brake = false;
    touches.clear();
    const ways = Shop.rescues(purse, sim).map((w) => [
      t(`spent.${w.id}`, { money: money(w.price), seconds: w.seconds, energy: percent(w.energy || 0) }), () => {
        Shop.rescue(purse, orderIndex, sim, w.id);
        $('result').hidden = true;
        if (loading) { save(); go(); } else { track(); refresh(); }
      }]);
    const back = () => { if (!loading) { track(); closeTrip(); } open(orderIndex); };
    showCard({
      title: t(`spent.${spent}`),
      note: [t(`spent.${spent}Note`, { car: name.toLowerCase(), fuel: one(sim.car.tank * Shop.RESCUE.can) }), loading ? '' : t('spent.backNote')].filter(Boolean).join(' '),
      rows: [[t('wallet'), purse.money]],
      buttons: [...(loading ? [[t('market'), openMarket]] : []), ...ways, [t(loading ? 'spent.close' : 'spent.back'), back]],
    });
  }

  // Starts the same order again, or ends the trip when nothing is left on the vehicle.
  // A trip that is lost anyway cannot be started again (Shop.closeTrip).
  function retry() {
    if (sim.phase !== 'drive' || sim.tipping() || sim.stuck) return;
    track();
    if (sim.over()) { sim.stop(); refresh(); return; }
    const { pay, fine } = closeTrip();
    open(orderIndex);
    go();
    if (pay) say(t('say.dropFee', { money: money(-pay) }), 2.5);
    if (fine) say(t('say.finePaid', { money: money(fine) }), 2.5);
  }

  function setTying(on) {
    tying = on && sim.phase === 'load' && sim.cargo.some((i) => i.body);
    drawTray();
  }

  // Straps the item, or takes its strap back. Stays in strap mode when nothing was hit.
  function toggleStrap(item) {
    if (!item) return;
    if (item.strap) sim.untie(item.id);
    else if (!sim.tie(item.id)) {
      floats.push({ text: t('float.noStraps'), x: START_X - 0.2, y: 2, life: 2, size: 0.14 });
      return;
    }
    tying = false;
  }

  // The next item to place: one more of the same kind if there is any.
  const nextUnplaced = (type) => {
    const free = sim.cargo.filter((c) => !c.body);
    const i = free.find((c) => c.type === type) || free[0];
    return i ? i.id : null;
  };

  // A message above the rider while driving. Drawn as a list, so they never cover each other.
  function say(str, life = 1.5) { notes.push({ text: str, life }); if (notes.length > 3) notes.shift(); }

  // ---- panels ----
  // The label of a button with its key, which small screens hide. Written only when it changed: the HUD asks every frame.
  function keyLabel(id, label, key, rest = '') {
    const full = `${label} (${key})${rest}`;
    if ($(id).textContent === full) return;
    const kbd = document.createElement('kbd');
    kbd.textContent = ` (${key})`;
    $(id).replaceChildren(label, kbd, rest);
  }

  function refresh() {
    const loading = sim.phase === 'load' && $('result').hidden, driving = sim.phase === 'drive' || sim.phase === 'settle';
    $('tray').hidden = $('orders').hidden = $('legend').hidden = !loading;
    $('hud').hidden = $('retry').hidden = $('keys').hidden = !driving;
    $('drink').hidden = !driving || !sim.water;
    $('map').hidden = !loading && !driving;
    if (loading) drawTray();
    if (loading || driving) sizeMap();
    if (sim.phase === 'done') showTrip();
  }

  function button(label, onclick) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = onclick;
    return b;
  }

  // What the player owns, one line. Red for what will hurt soon.
  function statusParts() {
    const car = purse.cars[purse.car], { name, tank } = VEHICLES[purse.car], { due, total } = Shop.bills(purse);
    const days = due - purse.day;
    return [
      [t('status.day', { day: purse.day })],
      [t('status.wallet', { money: money(purse.money) }), purse.money < 0],
      [t('status.fuel', { car: name, fuel: one(car.fuel), tank }), car.fuel < tank * 0.2],
      [t('status.energy', { energy: percent(purse.energy) }), purse.energy < TUNE.tiredBelow],
      [t('status.water', { water: purse.water })],
      ...(total ? [[t(days ? 'status.billsIn' : 'status.billsTonight', { days, money: money(total) }), days < 2 && purse.money < total]] : []),
    ];
  }
  function drawStatus() {
    for (const id of ['status', 'm-status']) {
      $(id).replaceChildren(...statusParts().map(([str, bad]) => {
        const el = document.createElement('span');
        el.textContent = str;
        el.className = bad ? 'bad' : '';
        return el;
      }));
    }
  }

  // ---- small map of the whole road ----
  const route = $('route'), map = route.getContext('2d');
  const MARKS = { bump: '▲', hole: '▼', gate: '⊓', hill: '' };
  const MAP_LINE = 33, MAP_HILL = 5; // px: height of the flat road from the top, and of one metre of hill

  // Only when the panel changes: sizing a canvas clears it.
  function sizeMap() {
    const dpr = window.devicePixelRatio || 1;
    route.width = route.clientWidth * dpr; route.height = route.clientHeight * dpr;
    const count = (type) => sim.level.road.filter((f) => f.type === type).length;
    const types = Object.keys(MARKS).filter(count), words = types.map((type) => t(`map.${type}`, { n: count(type) }));
    $('legend').replaceChildren(...types.map((type, i) => {
      const el = document.createElement('span');
      el.textContent = `${MARKS[type]} ${words[i]}`.trim();
      return el;
    }));
    route.setAttribute('aria-label', t('map', { length: sim.level.length, marks: words.join(', ') }));
  }

  function drawMap() {
    const dpr = window.devicePixelRatio || 1, w = route.width / dpr, left = 8, right = 14;
    const px = (x) => left + (x - START_X) / sim.level.length * (w - left - right);
    // Bumps and holes are too small to see at this size: only hills shape the line.
    const hills = { road: sim.level.road.filter((f) => f.type === 'hill') };
    const py = (x) => MAP_LINE - groundY(hills, x) * MAP_HILL;
    const here = Math.min(sim.finishX, Math.max(START_X, sim.chassis.getPosition().x));
    const trace = (from, to, width, color) => {
      map.beginPath();
      for (let x = from; x < to; x++) map.lineTo(px(x), py(x));
      map.lineTo(px(to), py(to));
      map.lineWidth = width; map.strokeStyle = color; map.stroke();
    };
    const triangle = (x, y, up, fill) => {
      map.beginPath(); map.moveTo(x - 5, y); map.lineTo(x + 5, y); map.lineTo(x, y - 8 * up); map.closePath();
      map.fillStyle = fill; map.fill(); map.lineWidth = 1; map.strokeStyle = INK; map.stroke();
    };
    map.setTransform(dpr, 0, 0, dpr, 0, 0);
    map.clearRect(0, 0, w, route.height / dpr);
    map.lineJoin = map.lineCap = 'round';
    trace(START_X, sim.finishX, 3, '#b9a994');
    if (here > START_X) trace(START_X, here, 3, INK);
    for (const f of sim.level.road) {
      const x = px(START_X + f.x), y = MAP_LINE;
      if (f.type === 'bump') triangle(x, y - 3, 1, '#f2c12e');
      if (f.type === 'hole') triangle(x, y + 3, -1, '#fff8ea');
      if (f.type === 'gate') {
        map.beginPath(); map.moveTo(x - 4, y - 2); map.lineTo(x - 4, y - 15); map.lineTo(x + 4, y - 15); map.lineTo(x + 4, y - 2);
        map.lineWidth = 2.5; map.strokeStyle = '#2f7f79'; map.stroke();
      }
    }
    const end = px(sim.finishX);
    map.beginPath(); map.moveTo(end, MAP_LINE); map.lineTo(end, 8); map.lineWidth = 2; map.strokeStyle = INK; map.stroke();
    map.fillStyle = '#e4572e'; map.fillRect(end + 1, 8, 11, 8);
    map.beginPath(); map.arc(px(here), py(here), 5.5, 0, Math.PI * 2);
    map.fillStyle = '#e4572e'; map.fill(); map.lineWidth = 2; map.strokeStyle = INK; map.stroke();
  }

  // One order of the day: who waits, where, what it pays, and whether it can be taken.
  function orderCard(order, i) {
    const who = Receivers.RECEIVERS[order.who], { done } = order, on = i === orderIndex;
    const b = button('', () => { if (i !== orderIndex) open(i); }), face = document.createElement('span');
    face.className = 'face';
    face.style.backgroundImage = `url(${Art.url(order.who + (done ? done.mood : 'cho'))})`;
    const lines = [['b', who.name], ['span', LEVELS[order.road].name],
      done ? ['strong', t('order.done', { delivered: done.delivered, loaded: done.loaded, pay: signed(done.pay) })]
        : Shop.canTake(purse, i) ? ['strong', t('order.pays', { money: money(Shop.orderValue(purse, order)) }) + (order.clock ? t('order.waited', { seconds: Math.ceil(order.clock) }) : '')]
          : ['strong', t('order.noAccess')]];
    if (on) lines.push(['q', who.lines.cho]);
    b.append(face, ...lines.map(([tag, str]) => { const el = document.createElement(tag); el.textContent = str; return el; }));
    b.className = on ? 'on' : done ? 'done' : '';
    b.disabled = !Shop.canTake(purse, i);
    b.setAttribute('aria-pressed', on);
    return b;
  }

  function drawTray() {
    $('orders').replaceChildren(...purse.orders.map(orderCard));
    const kinds = [...new Set(sim.cargo.map((i) => i.type))];
    $('items').replaceChildren(...kinds.map((type) => {
      const all = sim.cargo.filter((i) => i.type === type), free = all.filter((i) => !i.body);
      const { def } = all[0];
      const b = button(def.name, () => { held = free[0].id; heldAngle = 0; tying = false; drawTray(); });
      const s = document.createElement('small');
      s.textContent = t('item.info', { price: money(all[0].price), mass: def.mass, free: free.length, all: all.length });
      b.append(s);
      b.style.backgroundImage = `url(${Art.url(type)})`;
      b.disabled = !free.length;
      b.className = held !== null && sim.cargo[held].type === type && !tying ? 'on' : '';
      return b;
    }));
    drawStatus();
    drawHint();
    $('go').disabled = !sim.cargo.some((i) => i.body);
    $('clear').disabled = $('strap').disabled = $('go').disabled;
    keyLabel('strap', t('strap'), 'B', t('strap.left', { n: sim.strapsLeft() }));
    $('strap').className = tying ? 'on' : '';
    $('strap').setAttribute('aria-pressed', tying);
  }

  // What to do while loading, and whether the load is bulky. The goods still settle after they were placed,
  // so this is asked every frame and written only when it changed.
  function drawHint() {
    const { top, behind } = sim.car.limit, over = sim.bulky(), risk = { fine: money(Shop.CARS[purse.car].fine) };
    const police = !over ? t('hint.limit', { top: one(top), behind: one(behind) })
      : purse.orders[orderIndex].fine ? t('hint.bulkyPaid')
        : t('hint.bulky', { ...risk, chance: percent(Math.max(0.01, Shop.checkChance(over))) });
    const words = tying ? t('hint.strap', { speed: Math.round(TUNE.strapSafeSpeed * 3.6) })
      : t('hint.load', { value: money(sim.value()) }) + (clearance(sim.level) ? t('hint.gate') : '');
    if ($('hint').textContent !== words) $('hint').textContent = words;
    if ($('police').textContent !== police) $('police').textContent = police;
    $('police').className = over ? 'bulky' : '';
  }

  // ---- the panel after a trip, before bed and in the morning ----
  // who: [receiver, mood]. home: id of the home to show. player: the player stands in front of it. rows: [label, amount in k]. buttons: [label, what it does], the main one first.
  function showCard({ title, note = '', who, home, player = false, rows = [], buttons }) {
    $('r-title').textContent = title;
    $('r-note').textContent = note;
    $('r-who').hidden = !who;
    if (who) {
      const [id, mood] = who, { name, lines } = Receivers.RECEIVERS[id];
      $('r-face').style.backgroundImage = `url(${Art.url(id + mood)})`;
      $('r-name').textContent = name;
      $('r-line').textContent = lines[mood];
    }
    $('r-home').hidden = !home;
    if (home) {
      $('r-home').style.backgroundImage = `url(${Art.url(home)})`;
      $('r-home').setAttribute('aria-label', player ? t('home.scene', { home: Shop.HOMES[home].name }) : Shop.HOMES[home].name);
    }
    $('r-player').hidden = !player;
    portrait = player;
    $('r-rows').replaceChildren(...rows.map(([label, amount]) => {
      const tr = document.createElement('tr');
      for (const c of [label, money(amount)]) { const td = document.createElement('td'); td.textContent = c; tr.append(td); }
      return tr;
    }));
    $('r-buttons').replaceChildren(...buttons.map(([label, act], i) => {
      const b = button(label, act);
      b.className = i ? '' : 'main';
      return b;
    }));
    $('result').hidden = false;
    if (sim.phase !== 'done') refresh();
    $('card').scrollTop = 0;
    $('r-buttons').firstChild.focus({ preventScroll: true });
  }

  const toMarket = () => [t('market'), openMarket], toBed = () => [t('home'), goHome];
  // What can follow a trip.
  function nextSteps() {
    const next = Shop.nextOrder(purse);
    return next < 0 ? [toBed(), toMarket()] : [[t('next', { who: Receivers.RECEIVERS[purse.orders[next].who].name }), () => open(next)], toMarket(), toBed()];
  }

  // The trip is over: it is paid here.
  function showTrip() {
    track();
    const r = sim.result(), { record, fine } = closeTrip(), order = purse.orders[orderIndex];
    if (r.flipped) { showCrash(); return; }
    const rows = [[t('trip.goods'), r.base]];
    if (r.delivered && r.time !== null) {
      const time = one(r.time);
      if (r.lateFee) rows.push([t('trip.lateFee', { time }), -r.lateFee]);
      else rows.push([t(r.early ? 'trip.early' : r.onTime ? 'trip.onTime' : 'trip.late', { time }), r.tip]);
    }
    if (r.dropFee) rows.push([t('trip.dropFee', { n: r.loaded - r.delivered }), -r.dropFee]);
    if (fine) rows.push([t('trip.fine'), -fine]);
    rows.push([t('wallet'), purse.money]);
    showCard({
      title: t(r.time === null ? 'trip.allLost' : r.delivered === 0 ? 'trip.nothing'
        : r.delivered < r.loaded ? 'trip.some' : r.onTime ? 'trip.all' : 'trip.allLate', { delivered: r.delivered, loaded: r.loaded }),
      note: purse.money < 0 ? debtNote() : record ? t('trip.record')
          : best[levelIndex] ? t('trip.best', { money: money(Math.round(best[levelIndex] * order.rate)) }) : '',
      who: [order.who, Receivers.mood(r)], rows, buttons: nextSteps(),
    });
  }

  // The crash of the day: what it cost and why the day is over. It is paid already, so this can be shown
  // again after a reload. The only way on is the next morning.
  function showCrash() {
    const { crash } = purse.today, order = purse.orders[crash.order], { pay, mood } = order.done;
    const left = purse.orders.filter((o) => !o.done).length;
    showCard({
      title: t('crash.title'),
      note: [
        t(crash.back ? 'crash.back' : 'crash.front'), t('crash.speed', { speed: Math.round(crash.speed * 3.6) }),
        crash.helmet ? t('crash.helmet') : t('crash.noHelmet', { money: money(Shop.PRICES.helmet) }),
        t(left ? 'crash.dayLost' : 'crash.day', { n: left }), t('crash.tomorrow', { energy: percent(Shop.HOSPITAL_ENERGY) }),
        ...(purse.money < 0 ? [debtNote()] : []),
      ].join(' '),
      who: [order.who, mood],
      rows: [...(pay ? [[t('crash.goods'), pay]] : []), [t('crash.hospital'), -crash.hospital],
        [t('crash.repair', { car: VEHICLES[purse.car].name.toLowerCase() }), -crash.repair],
        ...(order.fine ? [[t('crash.fine'), -order.fine]] : []), [t('wallet'), purse.money]],
      buttons: [[t('crash.go'), sleep]],
    });
  }

  // The page was closed on the way: what became of that trip.
  function showStopped(trip) {
    if (trip.crash) { showCrash(); return; }
    const order = purse.orders[trip.order], who = Receivers.RECEIVERS[order.who].name;
    showCard({
      title: t(trip.over ? 'stopped.over' : 'stopped.halfway'),
      note: trip.over ? t('stopped.delivered', { delivered: trip.delivered, loaded: trip.loaded })
        : t('stopped.waiting', { who, seconds: Math.ceil(order.clock) }),
      rows: [...(trip.over ? [[t('stopped.pay'), trip.pay]] : trip.pay ? [[t('stopped.dropFee'), trip.pay]] : []),
        ...(trip.fine ? [[t('trip.fine'), -trip.fine]] : []), [t('wallet'), purse.money]],
      buttons: trip.over ? nextSteps() : [[t('stopped.again', { who }), openNext], toMarket(), toBed()],
    });
  }

  const debtNote = () => t('debt', { day: Shop.debtDay(purse) });

  function showEvening() {
    if (purse.today.crash) { showCrash(); return; }
    const left = purse.orders.filter((o) => !o.done).length;
    showCard({ title: t(left ? 'evening.stuck' : 'evening.done'),
      note: left ? t('evening.stuckNote', { n: left, car: VEHICLES[purse.car].name.toLowerCase() }) : t('evening.doneNote'),
      rows: [[t('wallet'), purse.money]], buttons: [toBed(), toMarket()] });
  }

  // The evening at home: cook, eat, sleep. Sleep loses the open orders, so the way back to work comes first while there are any.
  function goHome() {
    if (sim.phase === 'drive' || sim.phase === 'settle' || purse.today.crash) return; // the night of a crash is in the hospital
    const left = purse.orders.filter((_, i) => Shop.canTake(purse, i)).length;
    const { cooked } = purse.today, energy = Shop.wakeUp(purse), hungry = energy < 1, canCook = Shop.canCook(purse);
    const { spouse } = purse.family, dinner = Shop.dinner(purse);
    const food = cooked ? t('home.eaten')
      : dinner ? t(dinner.price ? `home.dinner.${spouse}` : `home.leftover.${spouse}`, { money: money(dinner.price) })
      : spouse ? t('home.noDinner', { money: money(Shop.mealPrice(purse)), energy: percent(energy) })
      : !hungry ? t('home.rested') : canCook ? t('home.canCook', { n: purse.ingredients, energy: percent(energy) })
      : t('home.noFood', { energy: percent(energy), money: money(Shop.mealPrice(purse)) });
    const bed = [t('home.sleep'), sleep], kitchen = canCook ? [t('home.cook'), cook] : hungry && !spouse && [t('market'), openMarket];
    showCard({ title: t('home.title'), note: [left ? t('home.note', { n: left }) : '', food].join(' ').trim(), home: purse.home.id, player: true,
      rows: [[t('wallet'), purse.money]],
      buttons: [left && [t('home.stay'), openNext], ...(canCook && hungry ? [kitchen, bed] : [bed, kitchen])].filter(Boolean) });
    afterMarket = goHome;
  }

  function cook() {
    Shop.cook(purse);
    save();
    goHome();
  }

  function sleep() {
    const day = Shop.endDay(purse), earned = day.crew.reduce((sum, c) => sum + c.earned, 0), wages = day.crew.reduce((sum, c) => sum + c.wage, 0);
    const rows = [[t('day.trips'), day.trips]];
    if (day.fines) rows.push([t('day.fines'), -day.fines]);
    if (day.crash) rows.push([t('crash.hospital'), -day.crash.hospital], [t('day.repair'), -day.crash.repair]);
    if (day.market) rows.push([t('day.market'), -day.market]);
    if (day.meal && day.meal.price) rows.push([t('day.meal'), -day.meal.price]);
    if (day.spouse) rows.push([t(`day.spouse.${day.spouse.who}`), day.spouse.earned]);
    if (day.crew.length) {
      const broken = day.crew.filter((c) => !c.earned).length;
      rows.push([t(broken ? 'day.crewBroken' : 'day.crew', { n: broken }), earned], [t('day.wages'), -wages]);
    }
    if (day.doctor) rows.push([t('day.doctor'), -day.doctor]);
    for (const [bill, cost] of Object.entries(day.paid || {})) rows.push([t(`bill.${bill}`), -cost]);
    if (day.contract && day.contract.bonus) rows.splice(-Object.keys(day.paid).length, 0, [t('day.bonus'), day.contract.bonus]);
    rows.push([t('wallet'), day.money]);
    if (day.lost) purse = Shop.newPurse();
    save();
    openNext();
    const { due, total } = Shop.bills(purse), days = due - purse.day, home = purse.home.id;
    const ahead = day.money < 0 ? debtNote() : total ? t(days ? 'day.billsIn' : 'day.billsTomorrow', { days, money: money(total) }) : '';
    showCard(day.lost ? { title: t('lost.title', { day: day.day }), rows, home, note: t('lost.note', { n: Shop.PRICES.debtBills }), buttons: [[t('lost.again'), () => { openNext(); askWho(); }]] }
      : { title: t('day.over', { day: day.day }), rows, home, buttons: [[t('day.next', { day: purse.day }), openNext], toMarket()],
        note: [t('day.delivered', { delivered: day.delivered, orders: day.orders }), day.doctor ? t('day.ill') : '', contractNote(day), ahead].filter(Boolean).join(' ') });
  }

  function contractNote({ contract: c, paid }) {
    if (!c || c.done === null) return '';
    return t(!paid ? 'day.contract' : c.bonus ? 'day.contractMet' : 'day.contractMissed', { done: c.done, goal: c.goal });
  }

  // ---- the character ----
  for (const who of Shop.RIDERS) {
    const b = button('', () => { purse.rider = who; save(); $('who').hidden = true; });
    b.dataset.who = who;
    b.append(document.createElement('canvas'), document.createElement('b'));
    b.lastChild.dataset.text = `rider.${who}`;
    $('w-riders').append(b);
  }

  // A new game, and once in a game from before there was a choice.
  function askWho() {
    $('who').hidden = !!purse.rider;
    if (!purse.rider) $('w-riders').firstChild.focus();
  }

  // The player on the motorbike. view: middle, bottom and height of what the canvas shows, in metres from the chassis.
  // False while a picture is loading.
  const FIGURE = { x: 0.25, y: -0.65, h: 2.15 }, AT_HOME = { x: -0.75, y: -0.68, h: 3.3 };
  const SPOUSE = { nu: 'vo', nam: 'chong' }; // the picture of each
  const PLACES = { spouse: -1.95, baby: -2.6, dog: -3.3, cat: 1.75 }; // of the family at home, on the ground beside the motorbike
  let portrait = false; // the player at home, still to be drawn: see frame()
  function drawFigure(canvas, look, view = FIGURE) {
    const { width, height } = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1, g = canvas.getContext('2d');
    const { r, rear, front } = VEHICLES.xemay.wheels, scale = height * dpr / view.h;
    canvas.width = width * dpr; canvas.height = height * dpr;
    g.translate(canvas.width / 2, canvas.height); g.scale(scale, -scale); g.translate(-view.x, -view.y);
    for (const x of [rear, front]) { g.save(); g.translate(x, r - 0.6); Art.draw(g, 'banh'); g.restore(); }
    const drawn = Art.draw(g, 'xemay');
    if (view !== AT_HOME) return drawn && Art.drawRider(g, 'xemay', look);
    if (purse.company) drawSign('xemay', purse.company.name, g); // the others look at the player, not at the motorbike
    let all = drawn && Art.drawRider(g, 'xemay', look);
    const pictures = { spouse: SPOUSE[purse.family.spouse], baby: Shop.atSchool(purse) ? 'hocsinh' : 'be', dog: 'cho', cat: 'meo' };
    for (const [id, x] of Object.entries(PLACES)) {
      if (!Shop.has(purse, id)) continue;
      g.save(); g.translate(x, -0.6);
      all = Art.draw(g, pictures[id]) && all;
      g.restore();
    }
    return all;
  }

  // ---- market ----
  let afterMarket = openNext; // where the player goes from there: home when they came from home
  function openMarket() {
    if (sim.phase === 'drive' || sim.phase === 'settle' || purse.today.crash) return; // no shopping from the hospital bed
    drawMarket();
    $('market').hidden = false;
    $('m-close').focus();
  }

  // Load again with what was bought.
  function closeMarket() {
    $('market').hidden = true;
    afterMarket();
  }

  // One piece of clothing: the player wearing it, close enough to see it.
  const CLOSE_UP = { outfit: { x: 0.2, y: -0.5, h: 1.75 }, hat: { x: 0.13, y: 0.66, h: 0.56 }, mask: { x: 0.13, y: 0.66, h: 0.56 }, shoes: { x: 0.03, y: -0.53, h: 0.45 } };
  let figures = []; // in the market, still to be drawn: see frame()
  function clothesTile(g, button) {
    const tile = document.createElement('div'), picture = document.createElement('canvas'), name = document.createElement('p');
    name.textContent = g.name;
    tile.append(picture, name, button);
    figures.push([picture, { ...Shop.look(purse), [g.kind]: g.id }, CLOSE_UP[g.kind]]);
    return tile;
  }

  function drawMarket() {
    const focused = document.activeElement && document.activeElement.dataset.key;
    const trade = (label, key, act, stop) => {
      const b = button(label, () => { if (act()) { save(); drawMarket(); } });
      b.dataset.key = key;
      b.disabled = !!stop;
      return b;
    };
    const row = (name, note, ...buttons) => {
      const div = document.createElement('div'), words = document.createElement('p'), small = document.createElement('small');
      div.className = 'row';
      words.append(name, small);
      small.textContent = note;
      div.append(words, ...buttons);
      return div;
    };
    const title = (str) => { const h = document.createElement('h2'); h.textContent = str; return h; };
    const parts = [];
    let group = null, kind = null;
    figures = [];
    for (const g of Shop.goods(purse)) {
      if (g.group !== group) parts.push(title(group = g.group));
      if (g.kind) {
        if (!kind) parts.push(Object.assign(document.createElement('small'), { textContent: t('clothes.note') }));
        if (g.kind !== kind) {
          parts.push(Object.assign(document.createElement('h3'), { textContent: t(`kind.${kind = g.kind}`) }), document.createElement('div'));
          parts.at(-1).className = 'clothes';
        }
        parts.at(-1).append(clothesTile(g, g.own ? trade(t(g.on ? 'clothes.off' : 'clothes.wear'), g.id, () => Shop.wear(purse, g.id))
          : trade(g.stop || money(g.price), g.id, () => Shop.buy(purse, g.id), g.stop || g.price > purse.money)));
        continue;
      }
      const buttons = [trade(g.stop || money(g.price), g.id, () => Shop.buy(purse, g.id), g.stop || g.price > purse.money)];
      const car = g.id.startsWith('buy-') && g.id.slice(4);
      if (car && purse.cars[car]) {
        buttons.unshift(trade(t(car === purse.car ? 'ride.now' : 'ride'), 'ride-' + car, () => Shop.ride(purse, car), car === purse.car));
      }
      parts.push(row(g.name, g.note, ...buttons));
    }
    const idle = Shop.idleCars(purse).length, most = Shop.maxWorkers(purse);
    parts.push(title(t('group.workers')), row(t('workers', { n: purse.workers }),
      t('workers.note', { wage: money(Shop.PRICES.wage), idle }) + (purse.company ? `. ${raiseNote()} ${t('workers.next', { wage: money(Shop.wage(purse, purse.workers + 1)) })}` : '') + (most < Infinity ? `. ${t('workers.limit', { n: most })}` : ''),
      trade(t('workers.fire'), 'fire', () => Shop.fire(purse), !purse.workers),
      trade(t('workers.hire'), 'hire', () => Shop.hire(purse), !Shop.canHire(purse))));
    parts.push(title(t('group.company')), companyRow(row));
    parts.push(title(t('group.family')), ...Object.keys(Shop.FAMILY).map((id) => familyRow(id, row, trade)));
    $('goods').replaceChildren(...parts);
    drawStatus();
    const again = focused && $('goods').querySelector(`[data-key="${focused}"]:enabled`);
    if (again) again.focus(); else if (focused) $('m-close').focus();
  }

  // What is needed for the thing in this row, the missing ones in red. group: of the texts.
  function addNeeds(div, group, needs) {
    for (const { what, have, need, ok } of needs) {
      const show = what === 'money' ? money : String, el = document.createElement('small');
      el.className = ok ? 'need' : 'need bad';
      el.textContent = `${ok ? '✓' : '✗'} ${t(`${group}.${what}`, { have: show(have), need: show(need) })}`;
      div.firstChild.append(el);
    }
    return div;
  }

  const raiseNote = () => t('workers.raise', { n: Shop.COMPANY.workers + 1, raise: money(Shop.COMPANY.raise) });

  function companyRow(row) {
    const { price, earns, office, bonus } = Shop.COMPANY, deal = Shop.contract(purse), cost = t('company.office', { office: money(office) });
    if (deal) {
      return row(purse.company.name, `${deal.done === null ? t('company.later', { day: deal.due + 1, goal: deal.goal, bonus: money(deal.bonus) })
        : t('company.contract', { ...deal, bonus: money(deal.bonus) })} ${cost}`);
    }
    const open = button(money(price), openCompany);
    open.dataset.key = 'company';
    open.disabled = !Shop.canOpen(purse);
    return addNeeds(row(t('company.new'), t('company.gives', { more: percent(earns - 1), bonus: money(bonus), office: money(office), raise: raiseNote() }), open),
      'company', Shop.companyNeeds(purse));
  }

  function familyRow(id, row, trade) {
    const { spouse, dog, cat } = Shop.FAMILY, { price, cost } = Shop.FAMILY[id], { family } = purse;
    const values = { cost: money(cost), earns: money(spouse.earns), meal: money(Shop.mealPrice({ ...purse, family: { ...family, spouse: true } })),
      from: percent(Shop.BREAKS), to: percent(dog.breaks), sleep: percent(cat.sleep) };
    const full = id === 'cat' && Shop.HOMES[purse.home.id].sleep >= 1 ? ` ${t('cat.full')}` : '', note = id === 'baby' ? babyNote(values) : t(`${id}.gives`, values) + full;
    if (Shop.has(purse, id)) return row(id === 'spouse' ? t(`spouse.${family.spouse}`) : t(id === 'baby' && Shop.atSchool(purse) ? 'baby.pupil' : id, { day: family.born }), note);
    const get = id === 'spouse' ? button(money(price), openWedding) : trade(money(price), id, () => Shop.join(purse, id));
    get.dataset.key = id;
    get.disabled = !Shop.canJoin(purse, id);
    return addNeeds(row(t(`${id}.new`), note, get), 'family', Shop.familyNeeds(purse, id));
  }

  // What a child costs now and later: before it is there, until school starts, and at school.
  function babyNote(values) {
    const { after, fee, rise, most } = Shop.SCHOOL, { chance, from, to } = Shop.DOCTOR, { due, items } = Shop.bills(purse);
    const school = !Shop.has(purse, 'baby') ? t('baby.later', { days: after, fee: money(fee), rise: money(rise), most: money(most) })
      : Shop.atSchool(purse) ? t('baby.fee', { fee: money(items.school), day: due })
        : t('baby.school', { day: Shop.schoolDay(purse), fee: money(fee) });
    return [t(Shop.atSchool(purse) ? 'baby.eats' : 'baby.gives', values), school, t('baby.doctor', { chance: percent(chance), from: money(from), to: money(to) })].join(' ');
  }

  // ---- the wedding ----
  for (const who of Shop.RIDERS) {
    const b = button('', () => { if (Shop.join(purse, 'spouse', who)) { save(); closeWedding(); } }), img = document.createElement('img');
    img.src = Art.url(SPOUSE[who]);
    img.alt = '';
    b.append(img, document.createElement('b'));
    b.lastChild.dataset.text = `wedding.${who}`;
    $('g-who').append(b);
  }
  function openWedding() {
    $('g-note').textContent = t('wedding.note', { money: money(Shop.FAMILY.spouse.price) });
    $('wedding').hidden = false;
    $('g-cancel').focus(); // the wedding is for good: no choice is ready to be pressed
  }
  function closeWedding() {
    $('wedding').hidden = true;
    drawMarket();
    ($('goods').querySelector('[data-key="spouse"]:enabled') || $('m-close')).focus();
  }
  $('g-cancel').onclick = closeWedding;

  // ---- the name of the company ----
  function openCompany() {
    $('f-name').value = '';
    $('f-note').textContent = t('company.name.note', { n: Shop.COMPANY.name });
    $('f-open').textContent = t('company.pay', { money: money(Shop.COMPANY.price) });
    $('f-error').hidden = true;
    $('company').hidden = false;
    $('f-name').focus();
  }
  function closeCompany() {
    $('company').hidden = true;
    drawMarket();
    ($('goods').querySelector('[data-key="company"]:enabled') || $('m-close')).focus();
  }
  $('f-cancel').onclick = closeCompany;
  $('f-name').oninput = () => { $('f-error').hidden = true; };
  $('company').firstElementChild.onsubmit = (e) => {
    e.preventDefault(); // no page load
    const name = Shop.cleanName($('f-name').value);
    if (Shop.openCompany(purse, name)) { save(); closeCompany(); return; }
    $('f-error').textContent = name ? t('company.long', { n: [...name].length, most: Shop.COMPANY.name }) : t('company.empty');
    $('f-error').hidden = false;
    $('f-name').focus();
  };

  function drawHud() {
    const time = sim.arriveTime ?? sim.time, { early, limit } = sim.level;
    const dist = Math.max(0, sim.finishX - sim.chassis.getPosition().x);
    const straps = sim.cargo.filter((i) => i.strap).map((i) => Math.ceil((1 - i.wear) * 100) + '%');
    $('hud').textContent = [
      t('hud.trip', { speed: Math.round(sim.speed() * 3.6), distance: Math.round(dist), value: money(sim.value()) }),
      time <= early ? t('hud.early', { tip: percent(TUNE.earlyTipRate), seconds: Math.ceil(early - time) })
        : time <= limit ? t('hud.onTime', { tip: percent(TUNE.tipRate), seconds: Math.ceil(limit - time) }) : t('hud.late', { fee: percent(TUNE.lateRate) }),
      t('hud.rider', { fuel: one(sim.fuel), energy: percent(sim.energy) }) + (straps.length ? t('hud.straps', { list: straps.join(', ') }) : ''),
    ].join('\n');
    keyLabel('retry', t(sim.over() && sim.phase === 'drive' && !sim.tipping() ? 'retry.empty' : 'retry'), 'R');
    keyLabel('drink', t('drink'), 'F', ` · ${sim.water}`);
    $('drink').hidden = !sim.water || sim.phase !== 'drive';
  }

  // ---- camera ----
  function cameraTarget() {
    const p = sim.chassis.getPosition();
    if (sim.phase === 'load') {
      const room = view.h - $('tray').offsetHeight - 60;
      const { r, rear, front } = sim.car.wheels, length = front - rear + 2 * r;
      const scale = Math.min(view.w / (length * 1.5 + 0.65), room / Math.max(3.1, length));
      return { x: p.x - 0.2, y: 0, scale, px: view.w / 2, py: 60 + room - scale * 0.35 };
    }
    const scale = Math.min(view.w / 12, view.h / 6);
    return { x: p.x, y: p.y - 0.6, scale, px: view.w * 0.4, py: view.h * 0.72 };
  }
  function snapCamera() { Object.assign(cam, cameraTarget()); }
  function moveCamera(dt) {
    const goal = cameraTarget();
    for (const k of ['scale', 'px', 'py']) cam[k] += (goal[k] - cam[k]) * Math.min(1, dt * 5);
    cam.x = goal.x;
    cam.y += (goal.y - cam.y) * Math.min(1, dt * 6);
  }
  const toScreen = (x, y) => ({ x: cam.px + (x - cam.x) * cam.scale, y: cam.py - (y - cam.y) * cam.scale });
  const toWorld = (p) => ({ x: cam.x + (p.x - cam.px) / cam.scale, y: cam.y + (cam.py - p.y) / cam.scale });

  // ---- drawing ----
  function at(body, draw) {
    const p = body.getPosition();
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(body.getAngle());
    draw();
    ctx.restore();
  }
  function rect(cx, cy, w, h, fill) {
    ctx.fillStyle = fill;
    ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
    ctx.strokeRect(cx - w / 2, cy - h / 2, w, h);
  }
  function disc(cx, cy, r, fill) {
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = fill; ctx.fill(); ctx.stroke();
  }
  function line(x1, y1, x2, y2) { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
  // Text inside the world transform, which has y pointing up.
  // halo: a light edge, for words that stand in front of the street.
  function text(str, x, y, size, fill, align = 'center', halo = false, g = ctx) {
    g.save(); g.translate(x, y); g.scale(0.01, -0.01);
    g.font = `700 ${size * 100}px system-ui, sans-serif`;
    g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = fill;
    if (halo) { g.lineWidth = size * 22; g.strokeStyle = '#fff8ea'; g.strokeText(str, 0, 0); }
    g.fillText(str, 0, 0); g.restore();
  }

  function drawItemShape(def) {
    if (def.r) { disc(0, 0, def.r, def.color); line(0, 0, def.r, 0); return; }
    rect(0, 0, def.w, def.h, def.color);
  }
  const drawItem = (item) => Art.draw(ctx, item.type) || drawItemShape(item.def);

  // The shapes of the physics, for the moment before the pictures are there.
  function drawCarShapes({ frame, rack, rider }) {
    rect(frame.x, 0, frame.hw * 2, frame.hh * 2, '#6b5f58');
    rect(rack.x, rack.top - 0.04, rack.half * 2, 0.08, '#a98f6b');
    rect(rider.x, rider.y, rider.hw * 2, rider.hh * 2, '#2f7f79');
  }

  // A soft round spot, for shadows and dust.
  function blob(x, y, rx, ry, rgb, alpha) {
    ctx.save(); ctx.translate(x, y); ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, `rgba(${rgb},${alpha})`); g.addColorStop(0.55, `rgba(${rgb},${alpha * 0.65})`); g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g; ctx.fillRect(-1, -1, 2, 2); ctx.restore();
  }
  const SHADE = '20,12,18', DUST = '226,202,170';
  const ground = (x) => groundY(sim.level, x);

  // Wheel picture, its radius in metres, and whether the front one is behind the body.
  const WHEELS = { xemay: ['banh', 0.3], bagac: ['lop', 0.48, true], tai: ['lop', 0.48], ben: ['lop', 0.48] };

  // The plate with the name of the company, below the goods and clear of the wheels: middle and size in metres from the chassis.
  const SIGNS = { xemay: [-0.72, -0.01, 1.2, 0.36], bagac: [-0.95, 0.13, 2.1, 0.32], tai: [0, 0.09, 1.64, 0.52], ben: [0.08, 0.17, 2.1, 0.58] };
  // A name on one line, or on two when the letters get larger that way.
  function layName(name, w, h) {
    ctx.font = '700 100px system-ui, sans-serif';
    const words = name.split(' '), splits = [[name], ...words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')])];
    const fit = (lines) => {
      const width = Math.max(...lines.map((l) => ctx.measureText(l).width));
      return { lines, width, size: Math.min(h * 0.8 / lines.length, 100 * w / width) };
    };
    return splits.map(fit).reduce((best, next) => (next.size > best.size || (next.size === best.size && next.width < best.width) ? next : best));
  }
  function drawSign(vehicle, name, g = ctx) {
    const [x, y, w, h] = SIGNS[vehicle], { lines, size } = layName(name, w - 0.16, h);
    g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, 0.05);
    g.fillStyle = '#fff8ea'; g.fill(); g.lineWidth = 0.03; g.strokeStyle = INK; g.stroke();
    lines.forEach((l, i) => text(l, x, y + ((lines.length - 1) / 2 - i) * size - size * 0.03, size, INK, 'center', false, g));
  }

  function drawVehicle() {
    const { vehicle } = sim.kit, { r, rear, front } = sim.car.wheels, [tyre, size, frontBehind] = WHEELS[vehicle];
    const p = sim.chassis.getPosition();
    ctx.save(); ctx.translate(p.x, ground(p.x)); ctx.rotate(sim.chassis.getAngle());
    blob((rear + front) / 2, -0.09, (front - rear) / 2 + 2.2 * r, 0.17, SHADE, 0.85); ctx.restore();
    const wheel = (w) => at(w.body, () => {
      ctx.scale(r / size, r / size);
      if (!Art.draw(ctx, tyre)) disc(0, 0, size, '#3a322e');
    });
    for (const w of [sim.rear, sim.front]) {
      const { x, y } = w.body.getPosition();
      if (y - ground(x) < r + 0.15) blob(x, ground(x) - 0.02, r, 0.06, SHADE, 0.8);
    }
    const behind = vehicle === 'xemay' ? [sim.rear, sim.front] : frontBehind ? [sim.front] : [];
    behind.forEach(wheel);
    at(sim.chassis, () => {
      const drawn = Art.draw(ctx, vehicle);
      if (!drawn) drawCarShapes(sim.car);
      if (purse.company) drawSign(vehicle, purse.company.name);
      if (drawn) Art.drawRider(ctx, vehicle, Shop.look(purse));
    });
    [sim.rear, sim.front].filter((w) => !behind.includes(w)).forEach(wheel);

    const speed = sim.chassis.getLinearVelocity().x, back = sim.rear.body.getPosition();
    if (speed > 2 && back.y - ground(back.x) < r + 0.1) for (let i = 0; i < 6; i++) {
      const age = (now * 1.5 + i / 6) % 1, puff = r * (0.35 + age * 0.8);
      blob(back.x - r - age * speed * 0.2, ground(back.x) + 0.02 + age * 0.2, puff, puff, DUST, 0.3 * (1 - age) * Math.min(1, speed / 7));
    }
  }

  // Lower goods first: the ones on top cover their lids.
  function drawCargo() {
    const placed = sim.cargo.filter((i) => i.body).sort((a, b) => a.body.getPosition().y - b.body.getPosition().y);
    for (const { body, def } of placed) {
      const { x, y } = body.getPosition(), low = (def.r || Math.min(def.w, def.h) / 2) + 0.12;
      if (y - ground(x) < low) blob(x, ground(x) - 0.03, (def.r || Math.max(def.w, def.h) / 2) * 1.2, 0.08, SHADE, 0.7);
    }
    for (const i of placed) at(i.body, () => drawItem(i));
  }

  function screenSpace() {
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function worldSpace() {
    screenSpace();
    ctx.translate(cam.px, cam.py + (shake > 0 ? Math.sin(now * 90) * shake * 10 : 0));
    ctx.scale(cam.scale, -cam.scale);
    ctx.translate(-cam.x, -cam.y);
  }
  // What the screen shows of the road, in metres.
  const viewLeft = () => cam.x - cam.px / cam.scale;
  const viewRight = () => cam.x + (view.w - cam.px) / cam.scale;

  // The street behind the road: it moves slower, and stays below a road that climbs.
  function drawBackdrop() {
    const look = Art.LOOKS[levelIndex % Art.LOOKS.length], left = viewLeft(), right = viewRight();
    screenSpace();
    const sky = ctx.createLinearGradient(0, 0, 0, cam.py);
    look.sky.forEach((c, i) => sky.addColorStop(i, c));
    ctx.fillStyle = sky; ctx.fillRect(0, 0, view.w, view.h);
    worldSpace();
    const hills = sim.level.road.filter((f) => f.type === 'hill');
    let low = Infinity;
    for (let x = left; x <= right + 0.5; x += 0.5) low = Math.min(low, hills.length ? groundY({ road: hills }, x) : 0);
    const foot = low * 0.6;
    const [, , length] = Art.BOX[look.street], row = (follow, size, y) => {
      for (let x = cam.x * follow + Math.floor((left - cam.x * follow) / (length * size)) * length * size; x < right; x += length * size) {
        ctx.save(); ctx.translate(x, y); ctx.scale(size * 1.004, size); Art.draw(ctx, look.street); ctx.restore(); // the extra width hides the seam
      }
    };
    row(0.6, 1, foot + 0.3);
    screenSpace(); ctx.fillStyle = look.haze; ctx.fillRect(0, 0, view.w, view.h); worldSpace();
    const verge = ctx.createLinearGradient(0, foot + 0.32, 0, foot);
    [0, 0.45, 0.5, 1].forEach((stop, i) => verge.addColorStop(stop, look.verge[i]));
    ctx.fillStyle = verge; ctx.fillRect(left, foot - 0.3, right - left, 0.62);
    if (look.tiles) {
      ctx.fillStyle = 'rgba(60,45,40,.35)';
      for (let x = Math.floor(left); x < right; x++) ctx.fillRect(x, foot + 0.02, 0.012, 0.14);
    }
  }

  // The road picture is cut into columns that follow the ground of the physics.
  function drawSurface(left, right) {
    const pts = sim.roadPoints, step = pts[1].x - pts[0].x;
    const first = Math.max(0, Math.floor((left - pts[0].x) / step)), last = Math.min(pts.length - 1, Math.ceil((right - pts[0].x) / step));
    const [, , length, deep] = Art.BOX.duong, image = Art.get('duong'), columns = Math.round(length / step);
    const under = ctx.createLinearGradient(0, cam.y - 3, 0, cam.y - 9);
    under.addColorStop(0, '#5a5352'); under.addColorStop(1, '#2a2426');
    ctx.beginPath(); ctx.moveTo(pts[first].x, -40);
    for (let i = first; i <= last; i++) ctx.lineTo(pts[i].x, pts[i].y - (image ? deep - 0.1 : 0));
    ctx.lineTo(pts[last].x, -40); ctx.closePath(); ctx.fillStyle = under; ctx.fill();
    if (!image) return;
    const px = image.naturalWidth / columns;
    for (let i = first; i < last;) {
      const u = i % columns;
      let n = 1;
      while (n < 5 && u + n < columns && i + n < last && pts[i + n].y === pts[i].y && pts[i + n + 1].y === pts[i].y) n++;
      ctx.save(); ctx.transform(1, (pts[i + n].y - pts[i].y) / (n * step), 0, 1, pts[i].x, pts[i].y); ctx.scale(1, -1);
      ctx.drawImage(image, u * px, 0, Math.min(n * px + 1, image.naturalWidth - u * px), image.naturalHeight, 0, 0, n * step + 0.012, deep);
      ctx.restore();
      i += n;
    }
  }

  function drawBump(a, w) {
    const band = (x0, x1, deep, fill) => {
      ctx.beginPath();
      for (let i = 0; i <= 6; i++) { const x = x0 + (x1 - x0) * i / 6; ctx.lineTo(x, ground(x)); }
      ctx.lineTo(x1 - 0.05, ground(x1) - deep); ctx.lineTo(x0 - 0.05, ground(x0) - deep); ctx.closePath();
      ctx.fillStyle = fill; ctx.fill();
    };
    for (let n = 0; n < 6; n++) band(a + w * n / 6, a + w * (n + 1) / 6, 0.3, n % 2 ? 'rgba(236,230,215,.85)' : 'rgba(214,150,36,.9)');
    const light = ctx.createLinearGradient(a, 0, a + w, 0);
    light.addColorStop(0, 'rgba(20,12,18,.5)'); light.addColorStop(0.55, 'rgba(255,240,210,.22)'); light.addColorStop(1, 'rgba(20,12,18,.1)');
    band(a, a + w, 0.3, light);
  }

  function drawRoad() {
    const left = viewLeft(), right = viewRight(), seen = (x) => x > left - 3 && x < right + 3;
    drawSurface(left, right);
    for (const f of sim.level.road) {
      const a = START_X + f.x, m = a + f.w / 2;
      if (f.type !== 'hole' && f.type !== 'bump') continue;
      if (seen(m) && f.type === 'bump') drawBump(a, f.w);
      if (seen(m) && f.type === 'hole') {
        const y = ground(m);
        blob(m, y - 0.1, f.w * 0.62, 0.2, SHADE, 0.95);
        ctx.beginPath(); ctx.ellipse(m + 0.03, y - 0.12, f.w * 0.3, 0.07, 0, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(166,196,214,.75)'; ctx.fill();
      }
      // Warning signs give the player time to brake.
      if (seen(a - 5)) { ctx.save(); ctx.translate(a - 5, ground(a - 5)); Art.draw(ctx, 'bien'); ctx.restore(); }
    }
    for (const g of sim.gates) if (seen(g.x)) drawGate(g);
    drawOfficer(seen);
    drawReceiver(Receivers.BY_ROAD[levelIndex], seen);
    if (seen(sim.finishX)) {
      ctx.save(); ctx.translate(sim.finishX, ground(sim.finishX));
      if (!Art.draw(ctx, 'dich')) text(t('sign.finish'), 0.75, 2.7, 0.36, INK);
      ctx.restore();
    }
  }

  // Metres after the finish line. The camera sees 7.2 m ahead of the vehicle: nearer than that, the player
  // still sees the receiver waiting before the finish; far enough that the reaction is not passed at once.
  const PLACE_X = 3.2, RECEIVER_X = 5.2;

  // The delivery place and the receiver in front of it. Drawn before the vehicle, so they never hide it.
  function drawReceiver(id, seen) {
    const who = Receivers.RECEIVERS[id], arrived = sim.phase === 'settle' || sim.phase === 'done';
    const at = (x, half, name) => {
      if (!seen(x + half)) return;
      ctx.save(); ctx.translate(x, ground(x)); Art.draw(ctx, name); ctx.restore();
    };
    at(sim.finishX + PLACE_X, Art.BOX[who.place][2] / 2, who.place);
    at(sim.finishX + RECEIVER_X, 0, id + Receivers.mood(arrived ? sim.result() : null));
  }

  // The officer stands where the front of the vehicle comes to a stop, also after the check.
  function drawOfficer(seen) {
    if (!sim.check) return;
    const { front, r } = sim.car.wheels, x = sim.check.x + front + r + 0.9;
    if (!seen(x)) return;
    ctx.save(); ctx.translate(x, ground(x)); Art.draw(ctx, 'canhsat'); ctx.restore();
  }

  function drawGate({ x, y, h }) {
    for (const side of [-0.8, 0.8]) {
      const foot = ground(x + side);
      ctx.save(); ctx.beginPath(); ctx.rect(x + side - 0.3, foot - 0.03, 0.6, y + h - foot + 0.1); ctx.clip();
      ctx.translate(x + side, y + h); Art.draw(ctx, 'cot'); ctx.restore();
    }
    ctx.save(); ctx.translate(x, y + h + 0.2);
    if (!Art.draw(ctx, 'xa')) rect(0, 0, 1.8, 0.4, '#2f7f79');
    text(t('sign.gate', { height: one(h) }), 0, 0, 0.24, '#fff8ea');
    ctx.restore();
  }

  // Darker towards the edges, so the eye stays on the vehicle.
  function drawVignette() {
    screenSpace();
    const g = ctx.createRadialGradient(cam.px, cam.py - 80, view.h * 0.4, cam.px, cam.py - 80, Math.max(view.w, view.h) * 0.8);
    g.addColorStop(0, 'rgba(40,20,20,0)'); g.addColorStop(1, 'rgba(40,20,20,.42)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, view.w, view.h);
    worldSpace();
  }

  function drawStrap(item) {
    const path = sim.strapPath(item);
    // Blue when new, red when about to snap.
    const mix = (a, b) => Math.round(a + (b - a) * Math.min(1, item.wear));
    const passes = [[0.06, 'rgba(20,12,18,.45)', -0.02], [0.045, `rgb(${mix(28, 226)},${mix(109, 40)},${mix(208, 40)})`, 0], [0.014, 'rgba(255,255,255,.45)', 0.007]];
    for (const [width, color, dy] of passes) {
      ctx.beginPath();
      for (const p of path) ctx.lineTo(p.x, p.y + dy);
      ctx.lineWidth = width; ctx.strokeStyle = color; ctx.stroke();
    }
    ctx.lineWidth = 0.025; ctx.strokeStyle = INK;
  }

  function drawHeld() {
    if (tying || sim.phase !== 'load' || held === null || !pointer) return;
    const w = toWorld(pointer), def = sim.cargo[held].def;
    if (sim.itemAt(w.x, w.y)) return;
    const spot = sim.findSpot(held, w.x, w.y, heldAngle);
    const pos = spot || w;
    ctx.save(); ctx.translate(pos.x, pos.y); ctx.rotate(heldAngle); ctx.globalAlpha = 0.65;
    drawItem(sim.cargo[held]);
    if (!spot) { ctx.globalAlpha = 0.5; drawItemShape({ ...def, color: '#e23b3b' }); }
    ctx.restore();
  }

  // The frame a load has to stay in to be left alone by the police.
  function drawLimit() {
    const { rack, limit, wheels } = sim.car, x = sim.chassis.getWorldPoint({ x: rack.x - rack.half, y: 0 }).x - limit.behind;
    ctx.save(); ctx.strokeStyle = '#1d4e9e'; ctx.setLineDash([0.05, 0.07]);
    line(x, 0.45, x, limit.top); line(x, limit.top, START_X + wheels.front + 0.5, limit.top); ctx.restore();
    // On a low screen the letters would be too small to read; the line under the vehicle says the same.
    if (cam.scale * 0.13 > 8) text(t('sign.limit', { height: one(limit.top) }), x, limit.top + 0.12, 0.13, '#1d4e9e', 'left', true);
  }

  function draw() {
    ctx.strokeStyle = INK; ctx.lineWidth = 0.025; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    drawBackdrop();
    drawRoad();
    drawVehicle();
    drawCargo();
    for (const i of sim.cargo) if (i.strap) drawStrap(i);
    drawVignette();
    if (tying && pointer) {
      const w = toWorld(pointer), target = sim.itemAt(w.x, w.y);
      if (target) at(target.body, () => {
        const { r, w: iw, h } = target.def;
        ctx.strokeStyle = '#1c6dd0'; ctx.lineWidth = 0.05;
        if (r) { ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke(); } else ctx.strokeRect(-iw / 2, -h / 2, iw, h);
      });
    }
    const max = clearance(sim.level);
    if (sim.phase === 'load' && max) {
      ctx.save(); ctx.strokeStyle = '#c81e1e'; ctx.setLineDash([0.12, 0.08]);
      const { rear, front } = sim.car.wheels;
      line(START_X + rear - 1.05, max, START_X + front + 0.5, max); ctx.restore();
      text(t('sign.maxHeight', { height: one(max) }), START_X + front + 0.5, max + 0.12, 0.13, '#c81e1e', 'right', true);
    }
    if (sim.phase === 'load' && !$('tray').hidden) drawLimit();
    drawHeld();
    const bike = sim.chassis.getPosition();
    for (const f of floats) { ctx.globalAlpha = Math.min(1, f.life); text(f.text, f.x, f.y, f.size, '#b3170f', 'center', true); }
    // Metres that make letters a phone can show, and a line that fits on it.
    const size = Math.max(0.3, 16 / cam.scale), { y, hh } = sim.car.rider;
    notes.forEach((n, i) => {
      const wide = n.text.length * size * 0.56, fit = Math.min(1, (view.w - 24) / cam.scale / wide), half = wide * fit / 2;
      const left = toWorld({ x: 12, y: 0 }).x + half, right = toWorld({ x: view.w - 12, y: 0 }).x - half;
      ctx.globalAlpha = Math.min(1, n.life * 2);
      text(n.text, Math.min(Math.max(bike.x, left), right), bike.y + y + hh + 0.3 + size * (0.5 + 1.35 * (notes.length - 1 - i)), size * fit, '#b3170f', 'center', true);
    });
    ctx.globalAlpha = 1;
  }

  // ---- loop ----
  const input = () => ({
    gas: keys.gas || [...touches.values()].includes('gas'),
    brake: keys.brake || [...touches.values()].includes('brake'),
  });

  function readEvents() {
    for (const e of sim.events) {
      if (e.type === 'fell') { say(t('say.fell', { item: e.item.def.name.toLowerCase(), money: money(Math.round(e.item.price * TUNE.dropRate)) }), 2); shake = 0.3; }
      else if (e.type === 'frayed') say(t('say.frayed', { left: Math.ceil((1 - e.item.wear) * 100) }), 1.2);
      else if (e.type === 'snapped') say(t('say.snapped'));
      else if (e.type === 'empty') say(t('say.empty'), 2.5);
      else if (e.type === 'tired') say(t('say.tired'), 2.5);
      else if (e.type === 'exhausted') say(t('say.exhausted'), 2.5);
      else if (e.type === 'stuck') showSpent();
      else if (e.type === 'signal') say(t('say.signal'), 3);
      else if (e.type === 'fined') {
        const { limit } = sim.car, high = e.size.top > limit.top, k = high ? 'top' : 'behind';
        say(t(high ? 'say.tooHigh' : 'say.tooLong', { size: two(e.size[k]), limit: two(limit[k]) }), 4);
        say(t('say.fined', { money: money(Shop.CARS[purse.car].fine), seconds: TUNE.checkTime }), 4);
      } else if (e.type === 'waved') say(t('say.waved'), 3);
      else if (e.type === 'released') say(t('say.released'), 2);
      else if (e.type === 'returned') {
        if (held === null) held = e.item.id;
        floats.push({ text: t('float.returned', { item: e.item.def.name }), x: START_X - 0.2, y: 2, life: 2, size: 0.14 });
        drawTray();
      }
    }
    if (sim.events.length && sim.phase === 'drive') track();
    sim.events.length = 0;
  }

  let last = 0, bank = 0;
  function frame(ms) {
    const dt = Math.min(0.1, (ms - last) / 1000 || 0);
    last = ms; now = ms / 1000; bank += dt;
    const before = sim.phase, tipping = sim.tipping();
    while (bank >= DT) { sim.step(input()); bank -= DT; }
    readEvents();
    shake = Math.max(0, shake - dt);
    floats = floats.filter((f) => { f.life -= dt; f.y += dt * 0.6; return f.life > 0; });
    notes = notes.filter((n) => (n.life -= dt) > 0);
    moveCamera(dt);
    if (sim.phase !== before) { if (sim.phase === 'settle') track(); refresh(); }
    // At once when the vehicle tips over, or gets back on its wheels: closing the page now changes nothing.
    if (sim.phase !== 'done' && sim.tipping() !== tipping) track();
    if (sim.phase === 'drive' && now - tracked > 1) track();
    if (sim.phase === 'drive' || sim.phase === 'settle') drawHud();
    if (sim.phase === 'load' && !$('tray').hidden) drawHint();
    draw();
    if (sim.phase !== 'done') drawMap();
    if (!$('who').hidden) for (const b of $('w-riders').children) drawFigure(b.firstChild, { ...Shop.look(purse), who: b.dataset.who, hat: null }); // the caps tell them apart
    if (portrait && !$('result').hidden) portrait = !drawFigure($('r-player'), Shop.look(purse), AT_HOME);
    if (!$('market').hidden) figures = figures.filter((f) => !drawFigure(...f));
    requestAnimationFrame(frame);
  }

  // ---- input ----
  function point(e) {
    const lift = e.pointerType === 'touch' && sim.phase === 'load' ? TOUCH_LIFT : 0;
    return { x: e.clientX, y: e.clientY - lift };
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (sim.phase === 'load') { pointer = point(e); pressed = { x: e.clientX, y: e.clientY }; return; }
    if (e.pointerType === 'touch') touches.set(e.pointerId, e.clientX > view.w / 2 ? 'gas' : 'brake');
  });
  canvas.addEventListener('pointermove', (e) => { if (sim.phase === 'load') pointer = point(e); });
  canvas.addEventListener('pointerup', (e) => {
    touches.delete(e.pointerId);
    if (sim.phase !== 'load' || e.button > 0) return;
    // A tap on a stacked item takes it off; a drag places the held one above the finger.
    const raw = toWorld({ x: e.clientX, y: e.clientY });
    const hit = sim.itemAt(raw.x, raw.y);
    const w = toWorld(point(e));
    const tapped = pressed && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) < 12;
    if (tying) {
      if (e.pointerType !== 'touch' || tapped) toggleStrap(hit);
    } else if (hit && (e.pointerType !== 'touch' || tapped)) {
      sim.unload(hit.id); held = hit.id; heldAngle = 0;
    } else if (held !== null) {
      const spot = sim.findSpot(held, w.x, w.y, heldAngle);
      if (spot && sim.place(held, spot.x, spot.y, heldAngle)) { held = nextUnplaced(sim.cargo[held].type); heldAngle = 0; }
    }
    if (e.pointerType === 'touch') pointer = null;
    drawTray();
  });
  canvas.addEventListener('pointercancel', (e) => touches.delete(e.pointerId));
  canvas.addEventListener('pointerleave', () => { pointer = null; });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  const turn = () => { heldAngle = heldAngle ? 0 : Math.PI / 2; };
  const DRIVE_KEYS = { ArrowRight: 'gas', KeyD: 'gas', ArrowLeft: 'brake', KeyA: 'brake' };
  addEventListener('keydown', (e) => {
    if (!$('company').hidden) { if (e.code === 'Escape' && !e.isComposing) closeCompany(); return; } // the rest is typing
    if (!$('wedding').hidden) { if (e.code === 'Escape') closeWedding(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey || !$('who').hidden) return;
    if (!$('market').hidden) {
      if (!e.repeat && (e.code === 'Escape' || e.code === 'KeyM')) closeMarket();
      return;
    }
    if (!$('result').hidden) { if (!e.repeat && e.code === 'KeyM') openMarket(); return; }
    const k = DRIVE_KEYS[e.code];
    if (k) { keys[k] = true; e.preventDefault(); return; }
    if (e.repeat) return;
    if (e.code === 'KeyB' && sim.phase === 'load') setTying(!tying);
    if (e.code === 'KeyR') { if (sim.phase === 'load') turn(); else retry(); }
    if (e.code === 'KeyF') sim.drink();
    if (e.code === 'KeyM') openMarket();
    // A focused button handles Enter by itself.
    if (e.code === 'Enter' && sim.phase === 'load' && e.target.tagName !== 'BUTTON') go();
  });
  addEventListener('keyup', (e) => { const k = DRIVE_KEYS[e.code]; if (k) keys[k] = false; });
  addEventListener('blur', () => { keys.gas = keys.brake = false; touches.clear(); });

  $('rotate').onclick = turn;
  $('clear').onclick = () => { for (const i of sim.cargo) sim.unload(i.id); held = nextUnplaced(); tying = false; drawTray(); };
  $('strap').onclick = () => setTying(!tying);
  $('go').onclick = go;
  $('retry').onclick = retry;
  $('drink').onclick = () => { sim.drink(); $('drink').blur(); };
  $('market-open').onclick = openMarket;
  $('m-close').onclick = closeMarket;
  $('go-home').onclick = goHome;
  $('reload').onclick = () => location.reload();
  for (const b of $('languages').children) b.onclick = () => setLanguage(b.lang);

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    view.w = innerWidth; view.h = innerHeight;
    canvas.width = view.w * dpr; canvas.height = view.h * dpr;
    portrait = !$('r-player').hidden;
    if (sim) { snapCamera(); if (sim.phase !== 'done') sizeMap(); }
  }
  addEventListener('resize', resize);
  // The last moment to write down a trip before the page goes away.
  addEventListener('pagehide', () => { if (sim.phase === 'drive' || sim.phase === 'settle') track(); });
  drawWords();
  resize();
  const stopped = closeTrip();
  if (stopped) orderIndex = stopped.order;
  openNext();
  if (stopped) showStopped(stopped);
  askWho();
  snapCamera(); // again, now that the tray has its height
  window.game = { get sim() { return sim; }, toScreen }; // for debugging in the console
  requestAnimationFrame(frame);
})();
