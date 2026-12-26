// Screen, input and camera. Rules and physics live in sim.js.
(function () {
  'use strict';
  const { Sim: Game, LEVELS, TUNE, VEHICLES, START_X, DT, groundY, clearance } = window.Sim;
  const { Shop, Save, Art } = window;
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

  let purse = Shop.newPurse(), best = LEVELS.map(() => 0); // best pay per road
  try {
    const saved = Save.load(localStorage, LEVELS.length);
    ({ purse, best } = saved);
    $('newer').hidden = !saved.newer;
  } catch { /* private mode: nothing saved */ }
  function save() { try { Save.write(localStorage, { purse, best }); } catch { /* private mode */ } }

  const one = (n) => n.toFixed(1).replace('.', ',');
  const percent = (n) => Math.round(n * 100) + '%';
  const money = (k) => k.toLocaleString('vi-VN') + 'k';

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
      const top = best[i], fits = Shop.fits(l, purse.car);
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
      b.style.backgroundImage = `url(${Art.url(type)})`;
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
    const record = r.total > best[levelIndex];
    if (record) best[levelIndex] = r.total;
    $('r-title').textContent = day.lost ? `Vỡ nợ ở ngày ${day.day}` : r.flipped ? 'Lật xe!' : r.delivered === 0 ? 'Tới nơi tay không'
      : r.delivered === r.loaded ? 'Giao đủ hàng!' : `Giao được ${r.delivered}/${r.loaded} món`;
    $('r-note').textContent = day.lost ? 'Đang nợ mà lại tới kỳ đóng tiền nhà, tiền học. Phải làm lại từ đầu.'
      : day.money < 0 ? `Đang nợ. Phải hết nợ trước kỳ đóng tiền ngày ${Shop.bills(purse.day).due}, không là vỡ nợ.`
      : r.flipped ? 'Hàng đổ hết ra đường, chuyến này không có tiền.'
      : record ? 'Kỷ lục mới của tuyến này.' : `Kỷ lục của tuyến: ${money(best[levelIndex])}.`;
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
    save();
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
  // halo: a light edge, for words that stand in front of the street.
  function text(str, x, y, size, fill, align = 'center', halo = false) {
    ctx.save(); ctx.translate(x, y); ctx.scale(0.01, -0.01);
    ctx.font = `700 ${size * 100}px system-ui, sans-serif`;
    ctx.textAlign = align; ctx.textBaseline = 'middle'; ctx.fillStyle = fill;
    if (halo) { ctx.lineWidth = size * 22; ctx.strokeStyle = '#fff8ea'; ctx.strokeText(str, 0, 0); }
    ctx.fillText(str, 0, 0); ctx.restore();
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
    at(sim.chassis, () => { if (!Art.draw(ctx, vehicle)) drawCarShapes(sim.car); });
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
    if (seen(sim.finishX)) {
      ctx.save(); ctx.translate(sim.finishX, ground(sim.finishX));
      if (!Art.draw(ctx, 'dich')) text('GIAO', 0.75, 2.7, 0.36, INK);
      ctx.restore();
    }
  }

  function drawGate({ x, y, h }) {
    for (const side of [-0.8, 0.8]) {
      const foot = ground(x + side);
      ctx.save(); ctx.beginPath(); ctx.rect(x + side - 0.3, foot - 0.03, 0.6, y + h - foot + 0.1); ctx.clip();
      ctx.translate(x + side, y + h); Art.draw(ctx, 'cot'); ctx.restore();
    }
    ctx.save(); ctx.translate(x, y + h + 0.2);
    if (!Art.draw(ctx, 'xa')) rect(0, 0, 1.8, 0.4, '#2f7f79');
    text(`cao ${one(h)} m`, 0, 0, 0.24, '#fff8ea');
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
      text(`mái hiên ${one(max)} m`, START_X + front + 0.5, max + 0.12, 0.13, '#c81e1e', 'right', true);
    }
    drawHeld();
    const bike = sim.chassis.getPosition();
    for (const f of floats) { ctx.globalAlpha = Math.min(1, f.life); text(f.text, f.x + (f.follow ? bike.x : 0), f.y + (f.follow ? bike.y - 0.6 : 0), f.size || 0.3, '#b3170f', 'center', true); }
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
  $('reload').onclick = () => location.reload();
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
