// The home: one room to be in, before the last order or for the evening. What each thing does and costs lives in shop.js.
// What stands where, and what the panel under the room says, also runs in Node (test/).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sim.js'), require('./shop.js'), require('./text.js'), require('./receivers.js'), require('./market.js'));
  else root.Home = factory(root.Sim, root.Shop, root.Texts, root.Receivers, root.Market);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Sim, Shop, Texts, Receivers, Market) {
  'use strict';
  const { t, percent, money } = Texts, { EVENING, FURNITURE } = Shop, { el } = Market;

  // Everything is in metres. The room picture starts 0.65 m in front of the wall, and its things stand on y = 0 or nearer.
  const ROOM = { width: 11.2, height: 3.65, front: 0.65 };
  const ROOMS = { phongtro: 'buongtro', canho: 'buongcanho', nharieng: 'buongnha' };
  // The pictures: how far below its foot one starts, its width and height.
  const SIZE = {
    bepnho: [0.12, 1.26, 1.5], beplon: [0.12, 1.36, 2.5], chieu: [0.14, 2.12, 1.15], nemgiuong: [0.14, 2.12, 1.15], tuao: [0.1, 1.02, 2.56],
    bannho: [0.12, 1.22, 1.2], dienthoai: [0.03, 0.26, 0.36], sotay: [0.05, 0.4, 0.22], dungcu: [0.1, 0.6, 0.52],
    quat: [0.1, 0.6, 1.42], tulanh: [0.12, 0.76, 2.02], tivi: [0.12, 1.24, 1.36], chaucay: [0.1, 0.92, 1.62], tranh: [0.37, 1, 0.76],
    vo: [0, 0.8, 1.75], chong: [0, 0.8, 1.87], be: [0, 0.7, 0.75], hocsinh: [0, 0.7, 1.3], cho: [0, 0.8, 0.77], meo: [0, 0.76, 0.57],
  };
  // The middle and the foot of each thing, from the door on the left to the television.
  const PLACES = {
    door: [0.6, 0.14], vehicle: [2.05, 0], tools: [2.55, -0.46], stove: [3.95, 0], tulanh: [5.05, 0], phone: [5.95, 0.74], book: [6.5, 0.76],
    wardrobe: [7.4, 0], bed: [9.05, 0], tranh: [9.1, 2.15], quat: [7.95, -0.4], tivi: [10.5, 0], chaucay: [0.55, -0.42],
    spouse: [4.45, -0.3], baby: [5.4, -0.45], dog: [1.5, -0.5], cat: [9.45, 0.5],
  };
  const TABLE = [6.15, 0];
  const ON_MAT = 0.32; // the height of the cat on the bed with only a mat
  const IN_ROOM = ['xemay', 'bagac']; // the others are parked outside
  // Where the player sits for each panel; elsewhere on the stool beside the table.
  const SEATS = { stove: 2.95, garage: 3.45, bed: 8.6 }, SEAT = 6.95, TURNED = ['garage', 'phone', 'book', 'wardrobe', 'time', 'shop']; // facing left
  
  // The buttons along the bottom, in the order of the room. icon: a picture. does: the activities that are still open there.
  const CHIPS = [
    { id: 'garage', icon: 'dungcu', does: ['care', 'mend'] },
    { id: 'stove', icon: 'comtam', does: ['cook'] },
    { id: 'phone', icon: 'dienthoai' },
    { id: 'book', icon: 'sotay' },
    { id: 'wardrobe', icon: 'tuao' },
    { id: 'time', does: ['time'] },
    { id: 'bed', icon: 'nemgiuong' },
    { id: 'shop', icon: 'tulanh' },
  ];

  const kinPicture = (p, id) => ({ spouse: Market.SPOUSE[p.family.spouse], baby: Shop.atSchool(p) ? 'hocsinh' : 'be', dog: 'cho', cat: 'meo' }[id]);
  const kin = (p) => Object.keys(Shop.FAMILY).filter((id) => Shop.has(p, id));
  const openOrders = (p) => p.orders.filter((_, i) => Shop.canTake(p, i)).length;

  // What is in the room: {id, picture, x, y, w, h, panel, name, ghost}. panel: what a tap opens. ghost: not bought yet, only to show its place.
  function things(p, panel) {
    const at = (id, picture, opens, name, more) => ({ id, picture, x: PLACES[id][0], y: PLACES[id][1], panel: opens, name, ...more });
    const list = [
      at('door', null, 'leave', t('home.leave')),
      at('tools', 'dungcu', 'garage', t('home.garage')),
      at('stove', p.home.id === 'phongtro' ? 'bepnho' : 'beplon', 'stove', t('home.stove')),
      { id: 'table', picture: 'bannho', x: TABLE[0], y: TABLE[1] },
      at('phone', 'dienthoai', 'phone', t('home.phone')),
      at('book', 'sotay', 'book', t('home.book')),
      at('wardrobe', 'tuao', 'wardrobe', t('home.wardrobe')),
      at('bed', Shop.owns(p, 'nem') || panel === 'shop' ? 'nemgiuong' : 'chieu', 'bed', t('home.bed')),
    ];
    if (IN_ROOM.includes(p.car)) list.push(at('vehicle', null, 'garage', t('home.garage'), { car: p.car }));
    for (const id of Object.keys(FURNITURE)) {
      if (PLACES[id] && (Shop.owns(p, id) || panel === 'shop')) list.push(at(id, id, id === 'tivi' && Shop.owns(p, id) ? 'time' : 'shop', t(`furniture.${id}`), { ghost: !Shop.owns(p, id) }));
    }
    for (const id of kin(p)) list.push(at(id, kinPicture(p, id), 'time', t(id === 'spouse' ? `spouse.${p.family.spouse}` : `home.kin.${kinPicture(p, id)}`)));
    const cat = list.find((e) => e.id === 'cat');
    if (cat && list.find((e) => e.id === 'bed').picture === 'chieu') cat.y = ON_MAT; // it lies lower without a mattress
    return list.map((e) => (e.picture ? { ...e, foot: SIZE[e.picture][0], w: SIZE[e.picture][1], h: SIZE[e.picture][2] } : e));
  }

  // ---- the panel under the room ----
  // {title, lines, rows, faces, clothes, wares, buttons}. rows: [label, amount in k]. faces: [picture, name, road].
  // A button: {key, label, act, go, stop, main}. act returns whether anything changed; go leads somewhere else.
  const full = (p) => (p.today.evening.length >= EVENING.room ? [t('home.full', { n: EVENING.room })] : []);
  const activity = (p, id, label) => ({ key: id, label, act: () => Shop.spend(p, id), stop: !!Shop.whyNot(p, id), main: true });
  const shopping = (host) => ({ key: 'market', label: t('market'), go: host.market });

  // What dinner does to the next morning.
  function foodLine(p) {
    const { spouse } = p.family, dinner = Shop.dinner(p), energy = percent(Shop.sleepEnergy(p));
    if (p.today.cooked) return t('home.eaten');
    if (dinner) return t(dinner.price ? `home.dinner.${spouse}` : `home.leftover.${spouse}`, { money: money(dinner.price) });
    if (spouse) return t('home.noDinner', { money: money(Shop.mealPrice(p)), energy });
    if (Shop.sleepEnergy(p) >= 1) return t('home.rested');
    return p.ingredients ? t('home.canCook', { n: p.ingredients, energy }) : t('home.noFood', { energy, money: money(Shop.mealPrice(p)) });
  }

  const PANELS = {
    bed(p, host) {
      const left = openOrders(p), energy = Shop.napEnergy(p), rest = Math.max(0, Shop.activitiesLeft(p));
      const lines = left ? [t('home.note', { n: left })] : [t(rest ? 'home.room' : 'home.night', { n: rest })];
      if (energy) lines.push(t('home.napNote', { energy: percent(energy) }));
      else if (left && p.today.nap) lines.push(t('home.napped'));
      lines.push(t('home.wake', { energy: percent(Shop.wakeUp(p)) }));
      const sleep = { key: 'sleep', label: t('home.sleep'), go: host.sleep, main: !left };
      const nap = energy && { key: 'nap', label: t('home.nap'), act: () => Shop.nap(p), main: true };
      return { title: t(left ? 'home.pause' : 'home.title'), lines, buttons: [left && nap, sleep].filter(Boolean) };
    },
    stove(p, host) {
      const alone = !p.family.spouse, buttons = [];
      if (alone && !p.today.cooked) buttons.push(p.ingredients ? activity(p, 'cook', t('home.cook')) : shopping(host));
      return { title: t('home.stove'), lines: [foodLine(p), ...(alone && !p.today.cooked ? full(p) : [])], buttons };
    },
    garage(p) {
      const { evening, snapped } = p.today, car = Sim.VEHICLES[p.car].name.toLowerCase();
      const tended = evening.includes('care'), mended = evening.includes('mend'), why = Shop.whyNot(p, 'mend');
      return { title: t('home.garage'), lines: [
        t(tended ? 'home.done.care' : 'home.careNote', { fuel: percent(EVENING.fuel), car }),
        t(mended ? 'home.done.mend' : !snapped ? 'home.noMend' : why === 'whole' ? 'home.fullMend' : 'home.mendNote', { n: snapped, straps: p.straps }),
        ...(tended && (mended || !snapped) ? [] : full(p))],
      buttons: [!tended && activity(p, 'care', t('home.care')), !mended && snapped && activity(p, 'mend', t('home.mend'))].filter(Boolean) };
    },
    time(p) {
      const done = p.today.evening.includes('time'), near = kin(p), energy = percent(Shop.timeEnergy(p)), who = near.length ? kinPicture(p, near[0]) : 'parents';
      return { title: t(near.length ? 'home.time' : 'home.call'),
        lines: [t(`home.${done ? 'glad' : 'says'}.${who}`), t(done ? 'home.done.time' : 'home.timeNote', { energy }), ...(done ? [] : full(p))],
        buttons: done ? [] : [activity(p, 'time', t(near.length ? 'home.join' : 'home.dial'))] };
    },
    phone(p) {
      return { title: t('home.phone'), lines: [t('home.tomorrow', { day: p.day + 1 })],
        faces: Shop.tomorrow(p).map(({ road, who }) => [`${who}cho`, Receivers.RECEIVERS[who].name, t(`road.${road}`)]), buttons: [] };
    },
    book(p) {
      const { due, items, total } = Shop.bills(p), days = due - p.day;
      return { title: t('home.book'), rows: [[t('wallet'), p.money], ...Object.entries(items).map(([id, cost]) => [t(`bill.${id}`), -cost])],
        lines: [total ? t(days ? 'day.billsIn' : 'home.billsTonight', { days, money: money(total) }) : t('home.noBills'),
          p.money < 0 ? t('debt', { day: Shop.debtDay(p) }) : p.home.left ? t('home.loan', { n: p.home.left }) : ''].filter(Boolean), buttons: [] };
    },
    wardrobe(p, host) {
      const clothes = Object.keys(Shop.CLOTHES).flatMap((kind) => p.clothes.filter((id) => id in Shop.CLOTHES[kind])
        .map((id) => ({ key: id, kind, name: t(`clothes.${id}`), on: p.worn[kind] === id, act: () => Shop.wear(p, id) })));
      return { title: t('home.wardrobe'), lines: [t(clothes.length ? 'home.dress' : 'home.noClothes')], clothes, buttons: clothes.length ? [] : [shopping(host)] };
    },
    shop(p) {
      const values = { nap: percent(FURNITURE.quat.nap), sleep: percent(FURNITURE.nem.sleep), time: percent(FURNITURE.tivi.time) };
      return { title: t('home.shop'), lines: [t('home.shopNote')], buttons: [], wares: Object.entries(FURNITURE).map(([id, { price }]) => {
        const own = Shop.owns(p, id), short = !own && price > p.money ? price - p.money : 0;
        return { key: id, picture: id === 'nem' ? 'nemgiuong' : id, name: t(`furniture.${id}`), note: t(`furniture.${id}.note`, values), own, short, label: own ? t('market.yours') : money(price), act: () => Shop.furnish(p, id) };
      }) };
    },
  };
  const panel = (id, p, host) => PANELS[id](p, host);

  // ---- on screen ----
  // host: what the home needs from the game: purse(), save(), status(), picture(name), drawFigure and drawCar as in market.js,
  // drawSeated(canvas, look), market(), leave(), sleep().
  function create(host) {
    const $ = (id) => document.getElementById(id);
    const strip = $('h-strip'), room = $('h-room'), box = $('h-panel'), player = el('canvas', 'seated');
    const status = Market.statusLine(host, $('h-status'), $('h-said'));
    let inside = 'bed';    // the panel on screen
    let drawings = [];     // canvases still waiting for their pictures
    let fresh = null;      // the thing just bought, or the activity just done
    let asleep = 0;        // timer: the light is going out

    function img(name, className = '') {
      const e = el('img', className);
      e.src = host.picture(name);
      e.alt = '';
      e.draggable = false;
      return e;
    }
    function drawn(draw, className = '') {
      const canvas = el('canvas', className);
      drawings.push([canvas, draw]);
      return canvas;
    }
    function put(e, { x, y, w, h, foot = 0 }) {
      for (const [name, value] of Object.entries({ x: x - w / 2, y: ROOM.front + y - foot, w, h, foot })) e.style.setProperty(`--${name}`, value.toFixed(3));
      e.style.zIndex = Math.round(y > 0 ? 21 : 20 - y * 10); // nearer things in front
      return e;
    }

    const chips = CHIPS.map(({ id, icon }) => {
      const b = el('button', '', img(icon || 'dienthoai'), el('span', ''));
      b.onclick = () => enter(id);
      return b;
    });
    $('h-jump').append(...chips);
    Market.draggable(strip);
    $('h-close').onclick = host.leave;

    function enter(id) {
      if (asleep) return;
      if (id === 'leave') { host.leave(); return; }
      inside = id;
      fresh = null;
      draw();
      box.scrollTop = 0;
      look();
    }
    // The part of the room that belongs to the panel comes into view.
    function look(smooth = true) {
      const seat = { garage: 2.4, stove: 3.7, wardrobe: 6.6, bed: 8.8, shop: ROOM.width / 2 }[inside] || 5.9;
      strip.scrollTo({ left: (seat / ROOM.width) * room.offsetWidth - strip.clientWidth / 2, behavior: smooth && !Market.calm() ? 'smooth' : 'instant' });
    }

    // The light goes out, then the day is over.
    function sleep() {
      if (asleep) return;
      $('room').classList.add('dark');
      asleep = setTimeout(() => { asleep = 0; $('room').classList.remove('dark'); host.sleep(); }, Market.calm() ? 0 : 900);
    }

    function draw() {
      const p = host.purse(), active = document.activeElement, focused = active && active.dataset.key, busy = Shop.activitiesLeft(p);
      drawings = [];
      $('h-title').textContent = t(`place.${p.home.id}`);
      room.style.backgroundImage = `url(${host.picture(ROOMS[p.home.id])})`;
      room.classList.toggle('day', openOrders(p) > 0);
      const list = things(p, inside).sort((a, b) => a.x - b.x);
      room.replaceChildren(el('i', 'sky'), ...list.map((e) => {
        const b = el(e.panel ? 'button' : 'div', 'thing');
        if (e.panel) {
          b.setAttribute('aria-label', e.ghost ? `${e.name}, ${money(FURNITURE[e.id].price)}` : e.name);
          b.dataset.key = `at-${e.id}`;
          b.onclick = () => enter(e.panel);
          b.onfocus = () => { if (b.matches(':focus-visible')) b.scrollIntoView({ inline: 'center', block: 'nearest' }); };
        }
        b.classList.toggle('here', !!e.panel && e.panel === inside && inside !== 'shop');
        b.classList.toggle('ghost', !!e.ghost);
        if (e.id === fresh) b.classList.add('arrives');
        if (e.id === 'door') return put(b, { ...e, w: 1.1, h: 2.35 });
        if (e.car) {
          b.append(drawn((canvas) => host.drawCar(canvas, e.car)));
          if (p.today.evening.includes('care')) b.append(el('i', 'shines', '✦'));
          return put(b, { ...e, w: 1.95, h: 1.3 });
        }
        b.append(img(e.picture));
        if (e.ghost) b.append(el('b', 'tag', money(FURNITURE[e.id].price)));
        if (e.id === 'table' && p.today.cooked) b.append(img('comtam', 'meal'));
        if (kin(p).includes(e.id) && p.today.evening.includes('time')) b.append(el('i', 'loves', '♥'));
        return put(b, e);
      }));
      // The player takes the stool along, and sits on the edge of the bed.
      const holds = inside === 'bed' ? 'nuoc' : inside === 'stove' && p.today.cooked ? 'comtam' : inside === 'time' && !Shop.hasKin(p) ? 'dienthoai' : '';
      const seat = put(el('div', `thing player ${TURNED.includes(inside) ? 'turned' : ''}`, ...(inside === 'bed' ? [] : [img('ghenhua')]), player, ...(holds ? [img(holds, 'held')] : [])), { x: SEATS[inside] || SEAT, y: -0.45, w: 1.1, h: 1.75 });
      if (fresh === 'cook') seat.append(el('i', 'steams', '♨'));
      if (fresh === 'time' && !Shop.hasKin(p)) seat.append(el('i', 'loves', '♥'));
      room.append(seat);
      // Hat and mask come off at home, except in front of the wardrobe.
      drawings.push([player, (canvas) => host.drawSeated(canvas, inside === 'wardrobe' ? Shop.look(p) : { ...Shop.look(p), hat: null, mask: null })]);

      $('h-left').textContent = busy > 0 ? t('home.left', { n: busy }) : t('home.full', { n: EVENING.room });
      $('h-left').dataset.n = busy;
      $('h-jump').setAttribute('aria-label', t('home.jump'));
      const near = kin(p);
      CHIPS.forEach(({ id, icon, does = [] }, i) => {
        chips[i].lastChild.textContent = t(id === 'time' && !near.length ? 'home.chip.call' : `home.chip.${id}`);
        if (!icon) chips[i].firstChild.src = host.picture(near.length ? kinPicture(p, near[0]) : 'dienthoai');
        chips[i].classList.toggle('open', does.some((a) => !Shop.whyNot(p, a)));
        if (id === inside) chips[i].setAttribute('aria-current', true); else chips[i].removeAttribute('aria-current');
      });
      drawPanel(panel(inside, p, { ...host, sleep }));
      status.draw();
      if (inside === 'phone') host.save(); // tomorrow's orders are drawn by looking at them
      const again = focused && $('room').querySelector(`[data-key="${focused}"]:enabled`);
      if (again) again.focus({ preventScroll: true }); else if (focused) focusFirst();
    }
    const focusFirst = () => (box.querySelector('.main:enabled') || $('h-close')).focus({ preventScroll: true });

    function drawPanel({ title, lines, rows = [], faces = [], clothes = [], wares = [], buttons }) {
      const words = el('div', 'words', el('h2', '', title), ...lines.map((line) => el('p', '', line)));
      if (rows.length) words.append(el('dl', '', ...rows.map(([label, amount]) => el('div', amount < 0 ? 'bad' : '', el('dt', '', label), el('dd', '', money(amount))))));
      if (faces.length) words.append(el('ul', 'faces', ...faces.map(([picture, name, road]) => el('li', '', img(picture), el('span', '', el('b', '', name), road)))));
      const act = (key, what) => () => {
        if (asleep || !what()) return;
        fresh = key;
        host.save();
        draw();
        const done = box.querySelector('p');
        if (done && !FURNITURE[key]) $('h-said').textContent = done.textContent;
      };
      const tiles = [...clothes.map(({ key, kind, name, on, act: wear }) => {
        const b = el('button', 'ware', drawn((canvas) => host.drawFigure(canvas, { ...Shop.look(host.purse()), [kind]: key }, Market.CLOSE_UP[kind])), el('span', '', name));
        b.setAttribute('aria-pressed', on);
        b.dataset.key = key;
        b.onclick = act(key, wear);
        return b;
      }), ...wares.map(({ key, picture, name, note, own, short, label, act: buy }) => {
        const b = el('button', 'ware', img(picture), el('span', '', name), el('small', '', note), el('small', 'bad', short ? t('market.short', { money: money(short) }) : ''), el('b', own ? 'tag muted' : short ? 'tag dear' : 'tag', label));
        b.dataset.key = key;
        b.disabled = own || !!short;
        b.onclick = act(key === 'nem' ? 'bed' : key, buy);
        return b;
      })];
      if (tiles.length) words.append(el('div', 'wares', ...tiles));
      box.replaceChildren(words, ...(buttons.length ? [el('div', 'buy', ...buttons.map(({ key, label, act: does, go, stop, main }) => {
        const b = el('button', main && !stop ? 'main' : '', label);
        b.dataset.key = key;
        b.disabled = !!stop;
        b.onclick = go || act(key, does);
        return b;
      }))] : []));
    }

    return {
      open(id = 'bed') {
        inside = id;
        fresh = null;
        status.forget();
        draw();
        look(false);
        focusFirst();
      },
      draw,
      frame() { drawings = drawings.filter(([canvas, paint]) => !canvas.offsetWidth || !paint(canvas)); },
      resized() { draw(); look(false); },
      // Which panel is open: the market comes back to it.
      get at() { return inside; },
      key(e) {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.code];
        if (!step) return;
        e.preventDefault();
        const row = [...room.querySelectorAll('button')], now = row.indexOf(document.activeElement);
        const from = now >= 0 ? now : row.findIndex((b) => b.classList.contains('here')) - (step > 0 ? 1 : -1);
        const next = row[Math.max(0, Math.min(row.length - 1, from + step))];
        next.focus({ preventScroll: true });
        next.scrollIntoView({ inline: 'center', block: 'nearest' });
      },
    };
  }

  return { ROOM, SIZE, PLACES, CHIPS, things, panel, create };
});
