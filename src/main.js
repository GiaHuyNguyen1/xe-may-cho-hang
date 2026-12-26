// Screen, input and camera. Rules and physics live in sim.js.
(function () {
  'use strict';
  const { Sim: Game, LEVELS, TUNE, VEHICLES, START_X, DT, groundY, clearance } = window.Sim;
  const Shop = window.Shop;
  const $ = (id) => document.getElementById(id);
  const canvas = $('c'), ctx = canvas.getContext('2d');
  const INK = '#2b2320';
  const TOUCH_LIFT = 70; // px: keeps the held item visible above the finger

  let levelIndex = 0, sim = null, stack = [];
  let held = null;                 // id of the item the player is placing
  let heldAngle = 0;
  let tying = false;               // the next click on a stacked item ties or unties a strap
  let pointer = null;              // {x, y} in canvas px
  let pressed = null;              // where the pointer went down, to tell a tap from a drag
  const keys = { gas: false, brake: false };
  const touches = new Map();       // pointerId → 'gas' | 'brake'
  let floats = [];                 // texts drifting up when something falls
  let shake = 0, now = 0;
  const cam = { x: START_X, y: 1, scale: 100, px: 0, py: 0 };
  const view = { w: 0, h: 0 };

  const PURSE_KEY = 'cho-hang-purse';
  let purse = Shop.newPurse();
  try { purse = Shop.readPurse(localStorage.getItem(PURSE_KEY)); } catch { /* private mode: nothing saved */ }
  function savePurse() { try { localStorage.setItem(PURSE_KEY, JSON.stringify(purse)); } catch { /* private mode */ } }

  const one = (n) => n.toFixed(1).replace('.', ',');
  const percent = (n) => Math.round(n * 100) + '%';
  const money = (k) => k.toLocaleString('vi-VN') + 'k';
  const bestKey = (i) => 'cho-hang-best-' + i;
  function best(i) { try { return Number(localStorage.getItem(bestKey(i))) || 0; } catch { return 0; } }
  function saveBest(i, v) { try { localStorage.setItem(bestKey(i), v); } catch { /* private mode: no record */ } }

  // ---- phases ----
  function open(index, keepStack) {
    // A truck does not fit the alleys: take the first road it can use.
    levelIndex = Shop.fits(LEVELS[index], purse.car) ? index : LEVELS.findIndex((l) => Shop.fits(l, purse.car));
    if (!keepStack || levelIndex !== index) stack = [];
    sim = new Game(levelIndex, Shop.kit(purse));
    sim.restore(stack);
    heldAngle = 0;
    held = nextUnplaced();
    tying = false;
    floats = [];
    keys.gas = keys.brake = false;
    touches.clear();
    snapCamera();
    refresh();
  }

  function go() {
    if (sim.phase !== 'load' || !sim.cargo.some((i) => i.body)) return;
    stack = sim.start();
    held = null;
    tying = false;
    if (!sim.fuel) say('Hết xăng! Dắt bộ');
    refresh();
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
      floats.push({ text: 'Hết dây, tháo bớt một dây trước', x: START_X - 0.2, y: 2, life: 2, size: 0.14 });
      return;
    }
    tying = false;
  }

  function retry() { open(levelIndex, true); go(); }

  // The next item to place: one more of the same kind if there is any.
  const nextUnplaced = (type) => {
    const free = sim.cargo.filter((c) => !c.body);
    const i = free.find((c) => c.type === type) || free[0];
    return i ? i.id : null;
  };

  // Text above the vehicle while driving, below the ones already there.
  function say(str, life = 1.5, size = 0.3) {
    const { y, hh } = sim.car.rider;
    const shown = floats.filter((f) => f.follow).length;
    floats.push({ text: str, x: 0, y: 1.07 + y + hh + shown * 0.4, life, size, follow: true });
  }

  // ---- panels ----
  function refresh() {
    const loading = sim.phase === 'load', done = sim.phase === 'done';
    $('tray').hidden = !loading;
    $('levels').hidden = !loading;
    $('hud').hidden = loading || done;
    $('retry').hidden = loading || done;
    $('drink').hidden = loading || done || !sim.water;
    $('keys').hidden = loading || done;
    $('result').hidden = !done;
    $('map').hidden = done;
    $('legend').hidden = !loading;
    if (!done) sizeMap();
    if (loading) drawTray();
    if (done) endDay();
  }

  function button(label, onclick) {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = onclick;
    return b;
  }

  // What the player owns, one line. Red for what will hurt soon.
  function statusParts() {
    const car = purse.cars[purse.car], { name, tank } = VEHICLES[purse.car], due = Shop.bills(purse.day);
    const days = due.due - purse.day;
    return [
      [`Ngày ${purse.day}`],
      [`Ví ${money(purse.money)}`, purse.money < 0],
      [`${name}: xăng ${one(car.fuel)}/${tank} lít`, car.fuel < tank * 0.2],
      [`Sức ${percent(purse.energy)}`, purse.energy < TUNE.tiredBelow],
      [`Nước ${purse.water}`],
      [`${days ? `Còn ${days} ngày` : 'Hôm nay'} đóng nhà + học ${money(due.rent + due.school)}`, days < 2 && purse.money < due.rent + due.school],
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
  const MARKS = { bump: ['▲', 'gờ'], hole: ['▼', 'ổ gà'], gate: ['⊓', 'mái hiên'], hill: ['', 'dốc'] };
  const MAP_LINE = 33, MAP_HILL = 5; // px: height of the flat road from the top, and of one metre of hill

  // Only when the panel changes: sizing a canvas clears it.
  function sizeMap() {
    const dpr = window.devicePixelRatio || 1;
    route.width = route.clientWidth * dpr; route.height = route.clientHeight * dpr;
    const count = (type) => sim.level.road.filter((f) => f.type === type).length;
    const words = Object.keys(MARKS).filter(count).map((type) => `${count(type)} ${MARKS[type][1]}`);
    $('legend').replaceChildren(...Object.keys(MARKS).filter(count).map((type) => {
      const el = document.createElement('span');
      el.textContent = `${MARKS[type][0]} ${count(type)} ${MARKS[type][1]}`.trim();
      return el;
    }));
    route.setAttribute('aria-label', `Bản đồ tuyến ${sim.level.length} m: ${words.join(', ')}`);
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

  function drawTray() {
    $('levels').replaceChildren(...LEVELS.map((l, i) => {
      const top = best(i), fits = Shop.fits(l, purse.car);
      const b = button(`${i + 1}. ${l.name}${!fits ? ' · xe không vào được' : top ? ' · ' + money(top) : ''}`, () => open(i));
      b.className = i === levelIndex ? 'on' : '';
      b.disabled = !fits;
      return b;
    }));
    $('levels').children[levelIndex].scrollIntoView({ inline: 'nearest', block: 'nearest' }); // a swipeable row on phones
    const kinds = [...new Set(sim.cargo.map((i) => i.type))];
    $('items').replaceChildren(...kinds.map((type) => {
      const all = sim.cargo.filter((i) => i.type === type), free = all.filter((i) => !i.body);
      const { def } = all[0];
      const b = button(def.name, () => { held = free[0].id; heldAngle = 0; tying = false; drawTray(); });
      const s = document.createElement('small');
      s.textContent = `${money(def.price)} · ${def.mass} kg · còn ${free.length}/${all.length}`;
      b.append(s);
      b.style.borderLeftColor = def.color;
      b.disabled = !free.length;
      b.className = held !== null && sim.cargo[held].type === type && !tying ? 'on' : '';
      return b;
    }));
    drawStatus();
    const max = clearance(sim.level);
    $('hint').textContent = tying ? 'Bấm vào món trên xe để buộc dây. Dây ép luôn các món nằm dưới. Bấm món đã buộc để tháo. '
        + `Qua chỗ xóc trên ${Math.round(TUNE.strapSafeSpeed * 3.6)} km/h thì dây sờn, sờn hết là đứt.`
      : `Bấm lên yên sau để đặt hàng, bấm vào món đã xếp để lấy ra. Trên xe: ${money(sim.value())}.`
      + (max ? ' Đường có mái hiên thấp: xếp dưới vạch đỏ.' : '');
    $('go').disabled = !sim.cargo.some((i) => i.body);
    $('clear').disabled = $('strap').disabled = $('go').disabled;
    $('strap').textContent = `Buộc dây (B) · còn ${sim.strapsLeft()}`;
    $('strap').className = tying ? 'on' : '';
    $('strap').setAttribute('aria-pressed', tying);
  }

  // The trip is over: the day is paid once, here.
  function endDay() {
    const day = Shop.endDay(purse, sim);
    const r = sim.result();
    const record = r.total > best(levelIndex);
    if (record) saveBest(levelIndex, r.total);
    $('r-title').textContent = day.lost ? `Vỡ nợ ở ngày ${day.day}` : r.flipped ? 'Lật xe!' : r.delivered === 0 ? 'Tới nơi tay không'
      : r.delivered === r.loaded ? 'Giao đủ hàng!' : `Giao được ${r.delivered}/${r.loaded} món`;
    $('r-note').textContent = day.lost ? 'Đang nợ mà lại tới kỳ đóng tiền nhà, tiền học. Phải làm lại từ đầu.'
      : day.money < 0 ? `Đang nợ. Phải hết nợ trước kỳ đóng tiền ngày ${Shop.bills(purse.day).due}, không là vỡ nợ.`
      : r.flipped ? 'Hàng đổ hết ra đường, chuyến này không có tiền.'
      : record ? 'Kỷ lục mới của tuyến này.' : `Kỷ lục của tuyến: ${money(best(levelIndex))}.`;
    const rows = [['Tiền hàng', r.base]];
    if (!r.flipped) {
      const time = `(${one(r.time)}s)`;
      rows.push([r.early ? `Boa giao sớm ${time}` : r.onTime ? `Boa đúng giờ ${time}` : `Trễ giờ ${time}, không có boa`, r.tip]);
    }
    if (day.crew.length) {
      const broken = day.crew.filter((c) => !c.earned).length;
      rows.push([`Người làm mang về${broken ? ` (${broken} xe hư)` : ''}`, day.crew.reduce((t, c) => t + c.earned, 0)]);
      rows.push(['Trả công người làm', -day.crew.reduce((t, c) => t + c.wage, 0)]);
    }
    if (day.paid) rows.push(['Tiền nhà', -day.paid.rent], ['Tiền học cho con', -day.paid.school]);
    rows.push(['Trong ví', day.money]);
    $('r-rows').replaceChildren(...rows.map(([label, amount]) => {
      const tr = document.createElement('tr');
      for (const c of [label, money(amount)]) { const td = document.createElement('td'); td.textContent = c; tr.append(td); }
      return tr;
    }));
    if (day.lost) purse = Shop.newPurse();
    savePurse();
    $('restart').hidden = !day.lost;
    $('again').hidden = $('repack').hidden = $('r-market').hidden = day.lost;
    $('next').hidden = day.lost || levelIndex === LEVELS.length - 1;
    $(day.lost ? 'restart' : 'again').focus();
  }

  // ---- market ----
  function openMarket() {
    if (sim.phase === 'done') open(levelIndex, true);
    if (sim.phase !== 'load') return;
    drawMarket();
    $('market').hidden = false;
    $('m-close').focus();
  }

  function closeMarket() {
    $('market').hidden = true;
    // Load again with what was bought. The stack stays when the vehicle is the same.
    const same = sim.car === VEHICLES[purse.car];
    if (same) stack = sim.snapshot();
    open(levelIndex, same);
  }

  function drawMarket() {
    const focused = document.activeElement && document.activeElement.dataset.key;
    const trade = (label, key, act, stop) => {
      const b = button(label, () => { if (act()) { savePurse(); drawMarket(); } });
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
    let group = null;
    for (const g of Shop.goods(purse)) {
      if (g.group !== group) parts.push(title(group = g.group));
      const buttons = [trade(g.stop || money(g.price), g.id, () => Shop.buy(purse, g.id), g.stop || g.price > purse.money)];
      const car = g.id.startsWith('buy-') && g.id.slice(4);
      if (car && purse.cars[car]) {
        buttons.unshift(trade(car === purse.car ? 'Đang chạy' : 'Chạy xe này', 'ride-' + car, () => Shop.ride(purse, car), car === purse.car));
      }
      parts.push(row(g.name, g.note, ...buttons));
    }
    const idle = Shop.idleCars(purse).length;
    parts.push(title('Người làm'), row(`Đang có ${purse.workers} người`,
      `Công ${money(Shop.PRICES.wage)} một ngày mỗi người. Mỗi người cần một xe bạn không chạy, đang có ${idle} xe như vậy`,
      trade('Cho nghỉ', 'fire', () => Shop.fire(purse), !purse.workers),
      trade('Thuê', 'hire', () => Shop.hire(purse), purse.workers >= idle)));
    $('goods').replaceChildren(...parts);
    drawStatus();
    const again = focused && $('goods').querySelector(`[data-key="${focused}"]:enabled`);
    if (again) again.focus(); else if (focused) $('m-close').focus();
  }

  function drawHud() {
    const time = sim.arriveTime ?? sim.time, { early, limit } = sim.level;
    const dist = Math.max(0, sim.finishX - sim.chassis.getPosition().x);
    const straps = sim.cargo.filter((i) => i.strap).map((i) => Math.ceil((1 - i.wear) * 100) + '%');
    $('hud').textContent = [
      `${Math.round(sim.speed() * 3.6)} km/h · còn ${Math.round(dist)} m · hàng ${money(sim.value())}`,
      time <= early ? `Giao sớm boa ${percent(TUNE.earlyTipRate)}: còn ${Math.ceil(early - time)}s`
        : time <= limit ? `Đúng giờ boa ${percent(TUNE.tipRate)}: còn ${Math.ceil(limit - time)}s` : 'Trễ giờ, hết boa',
      `Xăng ${one(sim.fuel)} lít · sức ${percent(sim.energy)}${straps.length ? ` · dây ${straps.join(', ')}` : ''}`,
    ].join('\n');
    $('drink').textContent = `Uống nước (F) · ${sim.water}`;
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
    const t = cameraTarget();
    for (const k of ['scale', 'px', 'py']) cam[k] += (t[k] - cam[k]) * Math.min(1, dt * 5);
    cam.x = t.x;
    cam.y += (t.y - cam.y) * Math.min(1, dt * 6);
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
  function text(str, x, y, size, fill, align = 'center') {
    ctx.save(); ctx.translate(x, y); ctx.scale(0.01, -0.01);
    ctx.font = `700 ${size * 100}px system-ui, sans-serif`;
    ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillStyle = fill;
    ctx.fillText(str, 0, 0); ctx.restore();
  }

  function drawItemShape(def) {
    if (def.r) { disc(0, 0, def.r, def.color); line(0, 0, def.r, 0); return; }
    rect(0, 0, def.w, def.h, def.color);
    // Mark the top side, so a turned or rolling item is easy to read.
    ctx.fillStyle = 'rgba(43,35,32,.25)';
    ctx.fillRect(-def.w / 2, def.h / 2 - 0.05, def.w, 0.05);
  }

  function drawRider({ x, y, hw, hh }) {
    rect(x, y - 0.12, hw * 2, hh * 2 - 0.24, '#2f7f79');
    disc(x + 0.02, y + 0.3, 0.16, '#f0c39a');
    ctx.beginPath(); ctx.arc(x + 0.02, y + 0.32, 0.18, 0, Math.PI); ctx.closePath();
    ctx.fillStyle = '#f2c12e'; ctx.fill(); ctx.stroke();
  }

  // Floor and end walls of the place where cargo goes, as they are in the physics.
  function drawRack({ x, half, top, rear, front }, fill) {
    rect(x, top - 0.04, half * 2, 0.08, fill);
    if (rear) rect(x - half, top - 0.04 + rear / 2, 0.06, rear, fill);
    if (front) rect(x + half, top - 0.04 + front / 2, 0.06, front, fill);
  }

  const BODIES = {
    xemay({ rack, rider }) {
      ctx.lineWidth = 0.05;
      line(0.62, 0.5, 0.9, -0.28);
      line(-0.5, 0, -0.85, -0.28);
      ctx.lineWidth = 0.025;
      rect(0.05, 0, 1.5, 0.2, '#c0392b');
      rect(0.17, 0.16, 0.4, 0.12, INK);
      drawRack(rack, '#7a6a5f');
      rect(0.62, 0.35, 0.1, 0.5, '#c0392b');
      ctx.lineWidth = 0.07;
      line(rider.x + 0.05, 0.7, 0.62, 0.62);
      line(rider.x, 0.25, 0.45, 0.05);
      ctx.lineWidth = 0.025;
      drawRider(rider);
    },
    bagac({ frame, rack, rider, wheels }) {
      ctx.lineWidth = 0.05;
      line(0.9, 0.5, wheels.front, -0.28);
      ctx.lineWidth = 0.025;
      rect(frame.x, 0, frame.hw * 2, frame.hh * 2, '#2d6a9f');
      rect(rider.x, 0.16, 0.4, 0.12, INK);
      drawRack(rack, '#5b87ab');
      rect(0.9, 0.35, 0.1, 0.5, '#2d6a9f');
      ctx.lineWidth = 0.07;
      line(rider.x + 0.05, 0.7, 0.9, 0.62);
      line(rider.x, 0.25, 0.72, 0.05);
      ctx.lineWidth = 0.025;
      drawRider(rider);
    },
    tai: (car) => drawTruck(car, '#3f7d4e', '#86a98c'),
    ben: (car) => drawTruck(car, '#d9822b', '#c7a36b'),
  };

  function drawTruck({ frame, rack, rider: cab }, paint, bed) {
    rect(frame.x, 0, frame.hw * 2, frame.hh * 2, INK);
    rect(rack.x, (rack.top - 0.08 + frame.hh) / 2, rack.half * 1.7, rack.top - 0.08 - frame.hh, '#6b5f58');
    drawRack(rack, bed);
    rect(cab.x, cab.y, cab.hw * 2, cab.hh * 2, paint);
    rect(cab.x + cab.hw * 0.25, cab.y + cab.hh * 0.45, cab.hw * 1.2, cab.hh * 0.7, '#cfe6ee');
    disc(cab.x + cab.hw * 0.2, cab.y + cab.hh * 0.35, 0.14, '#f0c39a');
    rect(cab.x + cab.hw, cab.y - cab.hh * 0.6, 0.08, 0.16, '#f2c12e');
  }

  function drawVehicle() {
    at(sim.chassis, () => BODIES[sim.kit.vehicle](sim.car));
    const { r } = sim.car.wheels;
    for (const w of [sim.rear, sim.front]) at(w.body, () => {
      disc(0, 0, r, '#3a322e'); disc(0, 0, r * 0.55, '#cfc6bb');
      line(-r * 0.5, 0, r * 0.5, 0); line(0, -r * 0.5, 0, r * 0.5);
    });
  }

  function drawBackdrop() {
    ctx.fillStyle = '#f6d9a8'; ctx.fillRect(0, 0, view.w, view.h);
    // Tube houses, moving slower than the road.
    const colors = ['#eec58a', '#e9b98a', '#f0cf9c', '#e3b27f'];
    const unit = cam.scale * 0.5, offset = cam.x * 0.4;
    const base = cam.py + 4;
    for (let i = Math.floor(offset / 3) - 6; i < offset / 3 + view.w / (unit * 3) + 6; i++) {
      const n = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
      const h = (4 + n * 5) * unit, x = cam.px + (i * 3 - offset) * unit;
      ctx.fillStyle = colors[Math.floor(n * 4)];
      ctx.fillRect(x, base - h, 3 * unit + 1, h);
      ctx.fillStyle = 'rgba(43,35,32,.10)';
      for (let y = 1; y * 1.6 * unit < h - unit * 0.6; y++) ctx.fillRect(x + unit * 0.8, base - h + (y - 0.5) * 1.6 * unit, unit * 1.4, unit * 0.8);
    }
  }

  function drawRoad() {
    const span = view.w / cam.scale, x0 = cam.x - span, x1 = cam.x + span;
    const pts = sim.roadPoints.filter((p) => p.x > x0 && p.x < x1);
    if (!pts.length) return;
    ctx.beginPath(); ctx.moveTo(pts[0].x, -30);
    for (const p of pts) ctx.lineTo(p.x, p.y);
    ctx.lineTo(pts[pts.length - 1].x, -30); ctx.closePath();
    ctx.fillStyle = '#6b5f58'; ctx.fill();
    ctx.beginPath();
    for (const p of pts) ctx.lineTo(p.x, p.y);
    ctx.lineWidth = 0.07; ctx.stroke(); ctx.lineWidth = 0.025;

    for (const g of sim.gates) {
      line(g.x - 0.8, g.y, g.x - 0.8, g.y + g.h); line(g.x + 0.8, g.y, g.x + 0.8, g.y + g.h);
      rect(g.x, g.y + g.h + 0.2, 1.8, 0.4, '#2f7f79');
      text(`cao ${one(g.h)} m`, g.x, g.y + g.h + 0.2, 0.24, '#fff8ea');
    }
    // Warning signs give the player time to brake.
    for (const f of sim.level.road) {
      if (f.type !== 'hole' && f.type !== 'bump') continue;
      const x = START_X + f.x - 5;
      line(x, 0, x, 1.5);
      ctx.beginPath(); ctx.moveTo(x - 0.35, 1.35); ctx.lineTo(x + 0.35, 1.35); ctx.lineTo(x, 1.95); ctx.closePath();
      ctx.fillStyle = '#f2c12e'; ctx.fill(); ctx.stroke();
      text('!', x, 1.56, 0.36, INK);
    }
    line(sim.finishX, 0, sim.finishX, 3);
    rect(sim.finishX + 0.75, 2.7, 1.5, 0.6, '#e4572e');
    text('GIAO', sim.finishX + 0.75, 2.68, 0.36, '#fff');
  }

  function drawStrap(item) {
    const path = sim.strapPath(item);
    // Blue when new, red when about to snap.
    const mix = (a, b) => Math.round(a + (b - a) * Math.min(1, item.wear));
    for (const [width, color] of [[0.075, INK], [0.045, `rgb(${mix(28, 226)},${mix(109, 40)},${mix(208, 40)})`]]) {
      ctx.beginPath();
      for (const p of path) ctx.lineTo(p.x, p.y);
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
    drawItemShape(spot ? def : { ...def, color: '#e23b3b' });
    ctx.restore();
  }

  function draw() {
    const dpr = window.devicePixelRatio || 1;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBackdrop();
    const jolt = shake > 0 ? Math.sin(now * 90) * shake * 10 : 0;
    ctx.translate(cam.px, cam.py + jolt);
    ctx.scale(cam.scale, -cam.scale);
    ctx.translate(-cam.x, -cam.y);
    ctx.strokeStyle = INK; ctx.lineWidth = 0.025; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    drawRoad();
    drawVehicle();
    for (const i of sim.cargo) if (i.body) at(i.body, () => drawItemShape(i.def));
    for (const i of sim.cargo) if (i.strap) drawStrap(i);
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
      text(`mái hiên ${one(max)} m`, START_X + front + 0.5, max + 0.12, 0.13, '#c81e1e', 'right');
    }
    drawHeld();
    const bike = sim.chassis.getPosition();
    for (const f of floats) { ctx.globalAlpha = Math.min(1, f.life); text(f.text, f.x + (f.follow ? bike.x : 0), f.y + (f.follow ? bike.y - 0.6 : 0), f.size || 0.3, '#b3170f'); }
    ctx.globalAlpha = 1;
  }

  // ---- loop ----
  const input = () => ({
    gas: keys.gas || [...touches.values()].includes('gas'),
    brake: keys.brake || [...touches.values()].includes('brake'),
  });

  function readEvents() {
    for (const e of sim.events) {
      if (e.type === 'fell') { say(`Rớt ${e.item.def.name.toLowerCase()}! −${money(e.item.def.price)}`, 2); shake = 0.3; }
      else if (e.type === 'frayed') say(`Dây sờn, còn ${Math.ceil((1 - e.item.wear) * 100)}%`, 1.2, 0.24);
      else if (e.type === 'snapped') say('Đứt dây ràng!');
      else if (e.type === 'empty') say('Hết xăng! Dắt bộ', 2.5);
      else if (e.type === 'tired') say('Mệt rồi, phanh yếu đi', 2.5);
      else if (e.type === 'returned') {
        if (held === null) held = e.item.id;
        floats.push({ text: `${e.item.def.name} rơi xuống đất, xếp lại nhé`, x: START_X - 0.2, y: 2, life: 2, size: 0.14 });
        drawTray();
      }
    }
    sim.events.length = 0;
  }

  let last = 0, bank = 0;
  function frame(ms) {
    const dt = Math.min(0.1, (ms - last) / 1000 || 0);
    last = ms; now = ms / 1000; bank += dt;
    const before = sim.phase;
    while (bank >= DT) { sim.step(input()); bank -= DT; }
    readEvents();
    shake = Math.max(0, shake - dt);
    floats = floats.filter((f) => { f.life -= dt; f.y += dt * 0.6; return f.life > 0; });
    moveCamera(dt);
    if (sim.phase !== before) refresh();
    if (sim.phase === 'drive' || sim.phase === 'settle') drawHud();
    draw();
    if (sim.phase !== 'done') drawMap();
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
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (!$('market').hidden) {
      if (!e.repeat && (e.code === 'Escape' || e.code === 'KeyM')) closeMarket();
      return;
    }
    const k = DRIVE_KEYS[e.code];
    if (k) { keys[k] = true; e.preventDefault(); return; }
    if (e.repeat) return;
    if (e.code === 'KeyB' && sim.phase === 'load') setTying(!tying);
    if (e.code === 'KeyR') { if (sim.phase === 'load') turn(); else if (sim.phase !== 'done') retry(); }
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
  $('again').onclick = retry;
  $('market-open').onclick = $('r-market').onclick = openMarket;
  $('m-close').onclick = closeMarket;
  $('restart').onclick = () => open(0);
  $('repack').onclick = () => open(levelIndex, true);
  $('next').onclick = () => open(levelIndex + 1);
  $('keys').textContent = matchMedia('(pointer: coarse)').matches
    ? 'Giữ nửa phải màn hình: ga · nửa trái: phanh' : '→ hoặc D: ga · ← hoặc A: phanh · F: uống nước';

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    view.w = innerWidth; view.h = innerHeight;
    canvas.width = view.w * dpr; canvas.height = view.h * dpr;
    if (sim) { snapCamera(); if (sim.phase !== 'done') sizeMap(); }
  }
  addEventListener('resize', resize);
  resize();
  open(0);
  snapCamera(); // again, now that the tray has its height
  window.game = { get sim() { return sim; }, toScreen }; // for debugging in the console
  requestAnimationFrame(frame);
})();
