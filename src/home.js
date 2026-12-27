// The home: one room to be in, before the last order or for the evening. What each thing does and costs lives in shop.js.
// What stands where, and what the panel under the room says, also runs in Node (test/).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sim.js'), require('./shop.js'), require('./text.js'), require('./receivers.js'), require('./market.js'));
  else root.Home = factory(root.Sim, root.Shop, root.Texts, root.Receivers, root.Market);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Sim, Shop, Texts, Receivers, Market) {
  'use strict';
  const { t, percent, money } = Texts, { EVENING, FURNITURE } = Shop, { el } = Market;

  // Everything is in metres. The room picture starts 0.65 m in front of the wall, and its things stand on y = 0 or nearer.
  const ROOM = { width: 13.2, height: 3.65, front: 0.65 };
  const ROOMS = { phongtro: 'buongtro', canho: 'buongcanho', nharieng: 'buongnha' };
  // The pictures: how far below its foot one starts, its width and height.
  const SIZE = {
    bepnho: [0.12, 1.26, 1.5], beplon: [0.12, 1.36, 2.5], chieu: [0.14, 2.12, 1.15], nemgiuong: [0.14, 2.12, 1.15], tuao: [0.1, 1.02, 2.56],
    bannho: [0.12, 1.22, 1.2], dienthoai: [0.03, 0.26, 0.36], sotay: [0.05, 0.4, 0.22], dungcu: [0.1, 0.6, 0.52],
    quat: [0.1, 0.6, 1.42], tulanh: [0.12, 0.76, 2.02], tivi: [0.12, 1.24, 1.36], chaucay: [0.1, 0.92, 1.62], tranh: [0.37, 1, 0.76], lich: [0.47, 0.62, 0.94],
    tamgao: [0.14, 1.64, 2.6], tamgaokin: [0.14, 1.64, 2.6], tamsen: [0.14, 1.64, 2.6], tamsenkin: [0.14, 1.64, 2.6], // kin: with the curtain closed
    vo: [0, 0.8, 1.75], chong: [0, 0.8, 1.87], be: [0, 0.7, 0.75], hocsinh: [0, 0.7, 1.3], cho: [0, 0.8, 0.77], meo: [0, 0.76, 0.57],
  };
  // The middle and the foot of each thing, from the door on the left to the bathroom.
  const PLACES = {
    door: [0.6, 0.14], vehicle: [2.05, 0], tools: [2.55, -0.46], stove: [3.95, 0], tulanh: [5.05, 0], phone: [6.2, 0.74], book: [6.57, 0.76],
    wardrobe: [7.4, 0], bed: [9.05, 0], tranh: [9.1, 2.15], quat: [7.95, -0.4], tivi: [10.5, 0], chaucay: [0.55, -0.42], calendar: [8.26, 2.08], bath: [12.15, 0],
    spouse: [4.45, -0.3], baby: [5.4, -0.45], dog: [1.5, -0.5], cat: [9.45, 0.5],
  };
  const TABLE = [6.15, 0];
  const ON_MAT = 0.32; // the height of the cat on the bed with only a mat
  const IN_ROOM = ['xemay', 'bagac']; // the others are parked outside

  // The player. Each pose has its own pictures (tools/art/player.js): how far below the feet one starts, its width and height,
  // and where the raised hand and the shoulder with the towel are, from the middle and from the feet. Another pose is one more line here and one there.
  const POSES = {
    dung: { size: [0.05, 0.96, 1.9], hand: [0.1, 1.2], shoulder: [0.04, 1.5] },
    ngoi: { size: [0.05, 1.1, 1.66], hand: [0.25, 0.8], shoulder: [-0.02, 1.24] },
  };
  // One file per person, pose and outfit, with the first shoes on; below the picture `feet` metres of it again for each of the other shoes.
  // One file per person and bed for the sleep, with the whole bed once for each outfit.
  const SHEET = { feet: 0.42, shoes: ['bot', 'dep', 'thethao', 'ung'], outfits: ['vest', 'nang', 'baba', 'bong'] };
  // Where the player is for each panel, looking to the right; left: the other way round. stool: sits on it, at the table.
  const AT_TABLE = { x: 6.95, y: -0.45, pose: 'ngoi', left: true, stool: true };
  const SPOTS = {
    bed: { x: 8.75, y: -0.4, pose: 'ngoi', holds: 'nuoc' },
    stove: { x: 3.05, y: -0.4, pose: 'dung' },
    garage: { x: 3.3, y: -0.45, pose: 'dung', left: true },
    phone: { x: 6.95, y: -0.35, pose: 'dung', left: true, holds: 'dienthoai' },
    book: AT_TABLE,
    time: AT_TABLE,
    wardrobe: { x: 6.75, y: -0.4, pose: 'dung' },
    shop: { x: 6.95, y: -0.35, pose: 'dung', left: true },
    calendar: { x: 7.5, y: -0.45, pose: 'dung' },
    bath: { x: 11, y: -0.4, pose: 'dung' },
  };
  const STOOL = [6.15, -0.3]; // in front of the table while nobody sits on it
  function spot(p, panel) {
    if (panel === 'stove' && p.today.cooked) return { ...AT_TABLE, holds: 'comtam' };
    if (panel === 'time' && !Shop.hasKin(p)) return { ...AT_TABLE, holds: 'dienthoai' };
    return SPOTS[panel];
  }

  // The buttons along the bottom, in the order of the room. icon: a picture. does: the activities that are still open there.
  const CHIPS = [
    { id: 'garage', icon: 'dungcu', does: ['care', 'mend'] },
    { id: 'stove', icon: 'comtam', does: ['cook'] },
    { id: 'bath', icon: 'tamgao' },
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

  // The week of the calendar, from the day after the last bills to the next ones. bill: what is paid on that evening, in k.
  function week(p) {
    const { due, total } = Shop.bills(p), { billDays } = Shop.PRICES;
    return Array.from({ length: billDays }, (_, i) => due - billDays + 1 + i)
      .map((day) => ({ day, past: day < p.day, today: day === p.day, last: day === due, bill: day === due ? total : 0 }));
  }
  const billDay = (day) => day % Shop.PRICES.billDays === 0;
  const billLine = (p) => {
    const { due, total } = Shop.bills(p), days = due - p.day;
    return total ? t(days ? 'day.billsIn' : 'home.billsTonight', { days, money: money(total) }) : t('home.noBills');
  };

  // The open loan, for the account book.
  function lent(p) {
    const b = p.borrowed;
    if (!b) return [];
    const { last, total, parts } = Shop.outlook(b, p.day);
    return [t('home.lent', { name: t(`lend.name.${b.from}`), money: money(total), n: parts, day: last }), b.debt && p.today.debt && p.money >= 0 && p.money < Shop.early(p, b.owes) ? t('home.lentDebt', { day: Shop.debtDay(p) }) : ''];
  }

  // What the dialog of a loan shows for an amount, before the player says yes.
  // {title, lines, rows, amount, less, more, yes, act}. rows: [label, value]. less, more: the amounts next to this one, or null.
  // yes: the label of the button, null when it is not possible. bad: the last line says why not.
  const step = (amount, most) => ({ less: amount > Shop.LEND_STEP ? Math.ceil(amount / Shop.LEND_STEP - 1) * Shop.LEND_STEP : null,
    more: amount < most ? Math.min(most, Math.floor(amount / Shop.LEND_STEP + 1) * Shop.LEND_STEP) : null });
  function lending(p, from, wish) {
    const why = Shop.whyNoLoan(p, from), title = t('home.borrow'), words = t(`lend.words.${from}`);
    if (why) {
      const n = Math.ceil(Shop.LEND_STEP / Shop.LENDERS.bank.order) - p.good;
      return { title, lines: [words, t(`lend.why.${why}`, { n })], rows: [], amount: 0, less: null, more: null, yes: null, bad: true };
    }
    const most = Shop.lendMost(p, from), amount = Math.max(Shop.LEND_STEP, Math.min(most, wish)), o = Shop.terms(p, from, amount);
    return { title, amount, ...step(amount, most), lines: [words, t('lend.most', { money: money(most) }), t(`lend.late.${from}`, { money: money(Shop.LENDERS.lender.late) }),
      p.money < 0 || p.today.debt ? t('home.lentDebt', { day: Shop.debtDay(p) }) : ''].filter(Boolean),
      rows: [[t('lend.get'), money(amount)], [t('lend.interest'), money(o.interest)], [t('lend.part', { n: o.parts }), money(o.part)],
        [t('lend.first'), t('lend.day', { day: o.first })], [t('lend.last'), t('lend.day', { day: o.last })], [t('lend.total'), money(o.total)]],
      yes: t('lend.yes', { money: money(amount) }), act: () => Shop.borrow(p, from, amount) };
  }
  function repaying(p, wish) {
    const b = p.borrowed, amount = Math.min(b.owes, wish), cost = Shop.early(p, amount), rest = b.owes - amount, short = cost - p.money;
    return { title: t('lend.back', { name: t(`lend.name.${b.from}`) }), amount, ...step(amount, b.owes), all: b.owes, bad: short > 0,
      lines: [t('lend.backNote'), short > 0 ? t('lend.short', { money: money(short) }) : ''].filter(Boolean),
      rows: [[t('wallet'), money(p.money)], [t('lend.interest'), money(cost - amount)], [t('lend.pay'), money(cost)], [t('lend.owes'), money(rest)],
        ...(rest ? [[t('lend.newPart'), money(Shop.outlook({ ...b, owes: rest }, p.day).part)]] : [])],
      yes: short > 0 ? null : t('lend.give', { money: money(cost) }), act: () => Shop.repay(p, amount) };
  }

  // What is in the room: {id, picture, x, y, w, h, panel, name, ghost}. panel: what a tap opens. ghost: not bought yet, only to show its place.
  // bathing: the player is behind the curtain.
  function things(p, panel, bathing = false) {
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
      at('bath', (p.home.id === 'phongtro' ? 'tamgao' : 'tamsen') + (bathing ? 'kin' : ''), 'bath', t('home.bath')),
      at('calendar', 'lich', 'calendar', t('home.calendarOn', { day: p.day })),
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
  // {title, lines, rows, faces, days, clothes, wares, buttons}. rows: [label, amount in k]. faces: [picture, name, road]. days: see week().
  // A button: {key, label, act, go, stop, main}. act returns whether anything changed; go leads somewhere else.
  const full = (p) => (p.today.evening.length >= EVENING.room ? [t('home.full', { n: EVENING.room })] : []);
  const activity = (p, id, label) => ({ key: id, label, act: () => Shop.spend(p, id), stop: !!Shop.whyNot(p, id), main: true });
  const shopping = (host) => ({ key: 'market', label: t('market'), go: host.market });

  // What dinner does to the next morning.
  function foodLine(p) {
    const { spouse } = p.family, dinner = Shop.dinner(p), energy = percent(Shop.wakeUp(p));
    if (p.today.cooked) return t('home.eaten', { energy });
    if (dinner) return t(dinner.price ? `home.dinner.${spouse}` : `home.leftover.${spouse}`, { money: money(dinner.price), energy });
    if (spouse) return t('home.noDinner', { money: money(Shop.mealPrice(p)), energy });
    if (Shop.sleepEnergy(p) >= 1) return t('home.rested', { energy });
    const full = percent(Shop.wakeUp({ ...p, happy: Math.min(Shop.HAPPY.most, p.happy + Shop.MOODS.meal) }, true)); // a meal makes happy too
    if (energy === full) return t('home.rested', { energy });
    return p.ingredients ? t('home.canCook', { n: p.ingredients, energy, full }) : t('home.noFood', { energy, full, money: money(Shop.mealPrice(p)) });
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
    bath(p, host) {
      const { washed, dust } = p.today, title = t('home.bath');
      if (host.bathing) return { title, lines: [t(`home.bathing.${p.home.id === 'phongtro' ? 'phongtro' : 'canho'}`)], buttons: [] };
      if (washed) return { title, lines: [t(dust ? 'home.bathAgain' : 'home.done.bath')], buttons: [] };
      return { title, lines: [t(dust ? 'home.dusty' : 'home.clean', { n: dust }), t('home.bathNote', { n: EVENING.room })],
        buttons: [{ key: 'bathe', label: t('home.bathe'), go: host.bathe, main: true, stop: !Shop.canBathe(p) }] };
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
    book(p, host) {
      const { items } = Shop.bills(p), fight = Shop.fightBill(p);
      return { title: t('home.book'), rows: [[t('wallet'), p.money], ...(fight ? [[t('home.fightBill', { day: fight.day }), -fight.cost]] : []),
        ...Object.entries(items).map(([id, cost]) => [t(`bill.${id}`), -cost])],
        lines: [billLine(p),
          p.money < 0 ? t('debt', { day: Shop.debtDay(p) }) : p.home.left ? t('home.loan', { n: p.home.left }) : '', ...lent(p)].filter(Boolean),
        buttons: [p.borrowed ? { key: 'repay', label: t('home.repay'), go: host.openLend } : { key: 'borrow', label: t('home.borrow'), go: host.openLend }] };
    },
    calendar(p) {
      return { title: t('home.calendar'), lines: [t('home.week', { day: p.day, week: Math.ceil(p.day / Shop.PRICES.billDays) }), billLine(p)], days: week(p), buttons: [] };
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
  // The dust of the road on the picture of the player, more after every trip, up to three. → true, it is drawn.
  function dusty(canvas, trips) {
    if (!trips) return true;
    const g = canvas.getContext('2d'), { width, height } = canvas, much = Math.min(3, trips) / 3, tint = g.createLinearGradient(0, 0, 0, height);
    tint.addColorStop(0, `rgba(176,140,92,${0.18 * much})`);
    tint.addColorStop(1, `rgba(176,140,92,${0.62 * much})`);
    g.globalCompositeOperation = 'source-atop'; // only where the player is
    g.fillStyle = tint;
    g.fillRect(0, 0, width, height);
    g.fillStyle = `rgba(104,76,44,${0.4 + 0.2 * much})`;
    for (let i = 0; i < 130 * much; i++) { // smudges, always at the same places
      g.beginPath();
      g.arc(((i * 0.618) % 1) * width, Math.sqrt((i * 0.754 + 0.1) % 1) * height, (0.004 + 0.007 * ((i * 0.37) % 1)) * height, 0, 7);
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
    return true;
  }

  // host: what the home needs from the game: purse(), save(), status(), picture(name), drawFigure and drawCar as in market.js,
  // drawPlayer(canvas, look, pose), drawAsleep(canvas, look, bed), market(), out(), tempting(), leave(), sleep().
  // tempting(): whether this is a good moment to go out.
  function create(host) {
    const $ = (id) => document.getElementById(id);
    const strip = $('h-strip'), room = $('h-room'), box = $('h-panel'), figure = el('canvas'), player = el('div', 'thing player', figure);
    const status = Market.statusLine(host, $('h-status'), $('h-said'));
    let inside = 'bed';    // the panel on screen
    let drawings = [];     // canvases still waiting for their pictures
    let fresh = null;      // the thing just bought, or the activity just done
    let asleep = 0;        // timer: the player lies down and the light is going out
    let bathing = 0;       // timer: the player is behind the curtain
    let last = null;       // the spot where the player was drawn
    let walk = null;       // the way to the next one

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
    // Going out is no panel of the room: it has a scene of its own (outing.js).
    const outside = el('button', '', img('bongbay'), el('span', ''));
    outside.onclick = () => { if (!asleep && !bathing) host.out(); };
    $('h-jump').append(...chips, outside);
    Market.draggable(strip);
    $('h-close').onclick = host.leave;

    function enter(id) {
      if (asleep || (bathing && id !== 'leave')) return;
      if (id === 'leave') { host.leave(); return; }
      inside = id;
      fresh = null;
      draw();
      box.scrollTop = 0;
      look();
    }
    // The part of the room that belongs to the panel comes into view.
    function look(smooth = true) {
      const seat = { garage: 2.6, stove: host.purse().today.cooked ? 5.9 : 3.7, wardrobe: 7, calendar: 8, bed: 8.8, bath: 12, shop: ROOM.width / 2 }[inside] || 5.9;
      strip.scrollTo({ left: (seat / ROOM.width) * room.offsetWidth - strip.clientWidth / 2, behavior: smooth && !Market.calm() ? 'smooth' : 'instant' });
    }

    // The page of today comes off the calendar, the player lies down, the light goes out, then the day is over.
    function sleep() {
      if (asleep) return;
      asleep = setTimeout(() => { asleep = 0; $('room').classList.remove('dark'); host.sleep(); }, Market.calm() ? 0 : 1900);
      draw();
      look();
      $('room').classList.add('dark');
    }

    // The bath is taken and saved at once, what follows is only to look at: the curtain closes, and opens again on a fresh player.
    function bathe() {
      if (bathing || asleep || !Shop.bathe(host.purse())) return;
      host.save();
      fresh = null;
      bathing = setTimeout(() => { bathing = 0; draw(); say(); }, Market.calm() ? 1500 : 3200);
      draw();
      look();
      say();
    }
    // The first line of the panel, for a screen reader.
    const say = () => { const line = box.querySelector('p'); if (line) $('h-said').textContent = line.textContent; };

    // The player goes to the spot of the panel: always on foot, and sits down only there.
    const LYING = 'lying', BATHING = 'bathing';
    const seen = (at) => at && at !== LYING && at !== BATHING;
    function drawPlayer(p) {
      const look = Shop.look(p), to = asleep || fresh === 'nap' ? LYING : bathing ? BATHING : spot(p, inside), from = last;
      if (walk) { walk.onfinish = null; walk.cancel(); walk = null; }
      last = to;
      player.hidden = !seen(to);
      if (player.hidden) return;
      const show = ({ x, y, pose, left, stool, holds }) => {
        const [foot, w, h] = POSES[pose].size, [handX, handY] = POSES[pose].hand, [shoulderX, shoulderY] = POSES[pose].shoulder;
        put(player, { x, y, w, h, foot });
        player.classList.toggle('turned', !!left);
        const things = [];
        if (stool) things.push(img('ghenhua', 'stool'));
        if (holds) {
          const held = img(holds, 'held');
          held.style.left = `${50 + (handX / w) * 100}%`;
          held.style.bottom = `${((handY + foot) / h) * 100}%`;
          things.push(held);
        }
        if (p.today.washed && !p.today.dust) {
          const towel = img('khantam', 'towel');
          towel.style.left = `${50 + (shoulderX / w) * 100}%`;
          towel.style.top = `${(1 - (shoulderY + foot) / h) * 100}%`;
          things.push(towel);
        }
        if (fresh === 'cook') things.push(el('i', 'steams', '♨'));
        if (fresh === 'time' && !Shop.hasKin(p)) things.push(el('i', 'loves', '♥'));
        player.replaceChildren(...things.filter((e) => e.className === 'stool'), figure, ...things.filter((e) => e.className !== 'stool'));
        drawings = drawings.filter(([canvas]) => canvas !== figure);
        const paint = (canvas) => host.drawPlayer(canvas, look, pose) && dusty(canvas, p.today.dust);
        if (!paint(figure)) drawings.push([figure, paint]);
      };
      if (!seen(from) || Market.calm() || (from.x === to.x && from.y === to.y)) { show(to); return; }
      show({ ...to, pose: 'dung', left: to.x < from.x, stool: false, holds: '' });
      const place = ({ x, y }) => ({ left: `calc(${x - POSES.dung.size[1] / 2} * var(--u))`, bottom: `calc(${ROOM.front + y - POSES.dung.size[0]} * var(--u))` });
      walk = player.animate([place(from), place(to)], { duration: 350 + 130 * Math.abs(to.x - from.x), easing: 'ease-in-out' });
      player.classList.add('walks');
      walk.onfinish = () => { walk = null; player.classList.remove('walks'); show(to); };
    }

    // A page of the calendar: the number of the day, red when the bills are due.
    function page(day, className = '') {
      const e = el('b', `page ${className}`, day);
      e.style.setProperty('--digits', Math.max(2, String(day).length));
      e.classList.toggle('red', billDay(day));
      return e;
    }

    function draw() {
      const p = host.purse(), active = document.activeElement, focused = active && active.dataset.key, busy = Shop.activitiesLeft(p);
      drawings = [];
      $('h-title').textContent = t(`place.${p.home.id}`);
      room.style.backgroundImage = `url(${host.picture(ROOMS[p.home.id])})`;
      const part = asleep ? 'evening' : Shop.dayPart(p); // who goes to bed makes it evening
      $('room').dataset.part = part;
      room.dataset.home = p.home.id;
      $('h-time').replaceChildren(Market.dayLine(part, { from: asleep ? Shop.dayPart(p) : part }));
      const list = things(p, inside, !!bathing).sort((a, b) => a.x - b.x);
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
        if (e.id === 'calendar') b.append(...(asleep ? [page(p.day + 1), page(p.day, 'torn')] : [page(p.day)]));
        if (e.id === 'bed' && (asleep || fresh === 'nap')) b.append(drawn((canvas) => host.drawAsleep(canvas, Shop.look(p), e.picture)));
        if (e.ghost) b.append(el('b', 'tag', money(FURNITURE[e.id].price)));
        if (e.id === 'bath' && bathing) b.append(...[1, 2, 3].map(() => el('i', 'steams', '♨')), el('i', 'drops'), el('i', 'splash'));
        if (e.id === 'table' && p.today.cooked) b.append(img('comtam', 'meal'));
        b.classList.toggle('kin', kin(p).includes(e.id));
        if (kin(p).includes(e.id) && p.today.evening.includes('time')) b.append(el('i', 'loves', '♥'));
        return put(b, e);
      }));
      if (!spot(p, inside).stool || asleep) room.append(put(el('div', 'thing', img('ghenhua')), { x: STOOL[0], y: STOOL[1], w: 0.54, h: 0.6 }));
      room.append(player, el('i', 'light'), el('i', 'lamp'));
      player.classList.remove('walks');
      drawPlayer(p);

      $('h-left').textContent = busy > 0 ? t('home.left', { n: busy }) : t('home.full', { n: EVENING.room });
      $('h-left').dataset.n = busy;
      $('h-jump').setAttribute('aria-label', t('home.jump'));
      const near = kin(p);
      CHIPS.forEach(({ id, icon, does = [] }, i) => {
        chips[i].lastChild.textContent = t(id === 'time' && !near.length ? 'home.chip.call' : `home.chip.${id}`);
        if (!icon) chips[i].firstChild.src = host.picture(near.length ? kinPicture(p, near[0]) : 'dienthoai');
        chips[i].classList.toggle('open', (id === 'bath' ? Shop.canBathe(p) : does.some((a) => !Shop.whyNot(p, a))));
        if (id === inside) chips[i].setAttribute('aria-current', true); else chips[i].removeAttribute('aria-current');
      });
      outside.lastChild.textContent = t('out');
      outside.classList.toggle('open', host.tempting());
      drawPanel(panel(inside, p, { ...host, sleep, bathe, bathing: !!bathing }));
      status.draw();
      if (inside === 'phone') host.save(); // tomorrow's orders are drawn by looking at them
      const again = focused && $('room').querySelector(`[data-key="${focused}"]:enabled`);
      if (again) again.focus({ preventScroll: true }); else if (focused) focusFirst();
    }
    const focusFirst = () => (box.querySelector('.main:enabled') || $('h-close')).focus({ preventScroll: true });

    function drawPanel({ title, lines, rows = [], faces = [], days = [], clothes = [], wares = [], buttons }) {
      const words = el('div', 'words', el('h2', '', title), ...lines.map((line) => el('p', '', line)));
      if (rows.length) words.append(el('dl', '', ...rows.map(([label, amount]) => el('div', amount < 0 ? 'bad' : '', el('dt', '', label), el('dd', '', money(amount))))));
      if (faces.length) words.append(el('ul', 'faces', ...faces.map(([picture, name, road]) => el('li', '', img(picture), el('span', '', el('b', '', name), road)))));
      if (days.length) {
        words.append(el('ol', 'week', ...days.map(({ day, past, today, last, bill }) => {
          const e = el('li', [past && 'past', today && 'today', last && 'red'].filter(Boolean).join(' '), el(past ? 's' : 'b', '', day), el('small', '', bill ? money(bill) : today ? t('home.today') : ''));
          if (today) e.setAttribute('aria-current', 'date');
          return e;
        })));
      }
      const act = (key, what) => () => {
        if (asleep || bathing || !what()) return;
        fresh = key;
        host.save();
        draw();
        if (key === 'cook') look(); // the meal is eaten at the table
        if (!FURNITURE[key]) say();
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
        fresh = last = null;
        clearTimeout(bathing);
        bathing = 0;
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

  return { ROOM, SIZE, kinPicture, PLACES, CHIPS, POSES, SHEET, spot, week, things, panel, lending, repaying, create };
});
