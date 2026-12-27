// Going out: one place at a time to look at, a panel with what it costs and gives, and the way to the other places at the bottom.
// The rules and prices live in shop.js. Who stands where, and what the panel says, also runs in Node (test/).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./shop.js'), require('./text.js'), require('./market.js'), require('./home.js'));
  else root.Outing = factory(root.Shop, root.Texts, root.Market, root.Home);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Shop, Texts, Market, Home) {
  'use strict';
  const { t, percent, money } = Texts, { OUTINGS, EVENING, HAPPY } = Shop, { POSES, SIZE } = Home, { el } = Market;

  // Everything is in metres. x = 0 is the middle of the picture, y = 0 the ground line, nearer things stand below it.
  const STAGE = { width: 8.4, height: 4.2, front: 0.75 };
  // What the player holds: width, height, and where the hand is, from the left and from below.
  const HELD = {
    lytrada: [0.14, 0.26, 0.07, 0.1], bongbay: [0.5, 1.42, 0.12, 0.04], bapnuoc: [0.26, 0.34, 0.13, 0.1], micro: [0.14, 0.34, 0.07, 0.12], traidua: [0.27, 0.4, 0.135, 0.12],
  };
  // The places. picture: the scene. focus: what a narrow screen shows in its middle. player: the spot, and on a stool or on
  // foot. holds: in the hand, and the picture on the button. The others are where who comes along stands.
  // sign: the blank board of the picture, its middle and size, for the words of the game. keeper: who works there.
  const SCENES = {
    trada: { picture: 'choitrada', focus: 0.75, player: [0.05, -0.32, 'ngoi'], holds: 'lytrada', spouse: [-0.65, -0.2], dog: [0.85, -0.5],
      sign: [1.19, 2.5, 1.24, 0.72], keeper: ['cotuvui', 2.25, -0.02, 0.8, 1.6], open: true },
    congvien: { picture: 'choicongvien', focus: 0, player: [0.35, -0.3, 'dung'], holds: 'bongbay', spouse: [-0.4, -0.25], baby: [1.1, -0.42], dog: [-1.1, -0.5], open: true },
    phim: { picture: 'choiphim', focus: 0, player: [0.4, -0.3, 'dung'], holds: 'bapnuoc', spouse: [-0.35, -0.25], baby: [1.15, -0.42], sign: [-0.98, 2.97, 2.0, 0.45] },
    karaoke: { picture: 'choikaraoke', focus: 0.3, player: [0, -0.35, 'dung'], holds: 'micro', spouse: [-0.85, -0.25], sign: [2.42, 2.39, 1.22, 0.46] },
    bien: { picture: 'choibien', focus: 0, player: [0.2, -0.3, 'dung'], holds: 'traidua', spouse: [-0.6, -0.25], baby: [-1.25, -0.42], dog: [0.95, -0.5], open: true },
  };

  // The names of who comes along, as in a sentence.
  function names(p, kin) {
    const all = kin.map((id) => t(`out.kin.${Home.kinPicture(p, id)}`));
    return all.length > 1 ? all.slice(0, -1).join(', ') + t('list.and') + all[all.length - 1] : all[0] || t('out.alone');
  }
  const partNames = (parts) => parts.map((part) => t(`part.${part}`).toLowerCase()).join(', ');
  // Everybody in the scene: { id, picture, x, y, w, h, foot, pose }. Nobody of the family before the player is there.
  function cast(p, id) {
    const scene = SCENES[id], list = [];
    if (scene.keeper) { const [picture, x, y, w, h] = scene.keeper; list.push({ id: 'keeper', picture, x, y, w, h, foot: 0 }); }
    if (Shop.wentOut(p) !== id) return list;
    for (const kin of Shop.companions(p, id)) {
      const picture = Home.kinPicture(p, kin), [foot, w, h] = SIZE[picture], [x, y] = scene[kin];
      list.push({ id: kin, picture, x, y, w, h, foot });
    }
    const [x, y, pose] = scene.player, [foot, w, h] = POSES[pose].size;
    return [...list, { id: 'player', pose, x, y, w, h, foot, holds: scene.holds }];
  }

  // What the panel says: { title, lines, bad, rows, go }. bad: why the player cannot go. go: the button, or null.
  function panel(p, id) {
    const trip = Shop.outing(p, id), { when } = OUTINGS[id], left = HAPPY.most - p.happy;
    if (Shop.wentOut(p) === id) {
      const got = p.today.moods[id] || 0, kin = Shop.companions(p, id), spent = money(p.today.out);
      return { title: t(`out.${id}`), rows: [], bad: '', go: null,
        lines: [t(`out.fun.${id}`), ...(kin.length ? [t('out.together', { who: names(p, kin) })] : []), t(got ? 'out.got' : 'out.gotNone', { n: got, money: spent })] };
    }
    const bad = trip.stop ? t(`out.stop.${trip.stop}`, {
      n: EVENING.room, now: partNames([Shop.dayPart(p)]), when: partNames(when),
      money: money(trip.stop === 'tonight' ? Shop.tonight(p) : trip.price - p.money),
    }) : '';
    const lines = [t(`out.about.${id}`)];
    if (trip.fresh < 1) lines.push(t('out.stale', { day: p.visits[id], again: trip.again }));
    if (!left) lines.push(t('out.cheerful')); else if (left < trip.happy) lines.push(t('out.nearly', { n: left }));
    if (!trip.stop) lines.push(t('out.takes', { n: EVENING.room }));
    const rows = [['price', money(trip.price)], ['happy', `+${trip.happy}`], ['with', names(p, trip.kin)], ['when', partNames(when)]];
    if (trip.energy) rows.splice(2, 0, ['energy', `${trip.energy < 0 ? '−' : '+'}${percent(Math.abs(trip.energy))}`]);
    return { title: t(`out.${id}`), lines, bad, rows: rows.map(([name, value]) => [t(`out.row.${name}`), value]), go: t('out.go') };
  }
  // A good moment to go: possible, and nothing of it is wasted.
  const worthIt = (p, id) => { const { stop, happy, fresh } = Shop.outing(p, id); return !stop && fresh === 1 && p.happy + happy <= HAPPY.most; };
  // The place on screen first: where the player is, a good one, one that is possible, one that is open.
  function first(p) {
    const ids = Object.keys(OUTINGS);
    return Shop.wentOut(p) || ids.find((id) => worthIt(p, id)) || ids.find((id) => !Shop.outing(p, id).stop) || ids.find((id) => OUTINGS[id].when.includes(Shop.dayPart(p)));
  }

  // host: purse(), save(), status(), picture(name), drawPlayer(canvas, look, pose) as in home.js, leave().
  function create(host) {
    const $ = (id) => document.getElementById(id);
    const stage = $('o-stage'), box = $('o-panel'), status = Market.statusLine(host, $('o-status'), $('o-said'));
    let at = 'trada';    // the place on screen
    let drawings = [];   // canvases still waiting for their pictures

    function img(name, className = '') {
      const e = el('img', className);
      e.src = host.picture(name);
      e.alt = '';
      e.draggable = false;
      return e;
    }
    function put(e, { x, y, w, h, foot = 0 }) {
      for (const [name, value] of Object.entries({ x: x - w / 2 + STAGE.width / 2, y: STAGE.front + y - foot, w, h, foot })) e.style.setProperty(`--${name}`, value.toFixed(3));
      e.style.zIndex = Math.round(20 - y * 20); // nearer ones in front
      return e;
    }
    function person({ id, picture, pose, holds, ...place }) {
      const e = put(el('div', `thing ${id === 'player' ? 'player' : 'kin'}`), place);
      if (id !== 'player') e.append(img(picture));
      else {
        const canvas = el('canvas'), look = Shop.look(host.purse()), [handX, handY] = POSES[pose].hand, [w, h, gripX, gripY] = HELD[holds], held = img(holds, 'held');
        const paint = (figure) => host.drawPlayer(figure, look, pose);
        held.style.width = `calc(${w} * var(--u))`;
        held.style.height = `calc(${h} * var(--u))`;
        held.style.left = `${50 + ((handX - gripX + w / 2) / place.w) * 100}%`;
        held.style.bottom = `${((handY - gripY + place.foot) / place.h) * 100}%`;
        if (pose === 'ngoi') e.append(img('ghenhua', 'stool'));
        e.append(canvas, held);
        drawings.push([canvas, paint]);
      }
      if (id !== 'keeper') e.append(el('i', 'loves', '♥'));
      return e;
    }

    const chips = Object.keys(SCENES).map((id) => {
      const b = el('button', '', img(SCENES[id].holds), el('span', ''));
      b.onclick = () => { at = id; draw(); say(); };
      return b;
    });
    $('o-jump').append(...chips);
    $('o-close').onclick = host.leave;
    // The first line of the panel, for a screen reader.
    const say = () => { $('o-said').textContent = box.querySelector('p').textContent; };

    function go() {
      if (!Shop.goOut(host.purse(), at)) return;
      host.save();
      draw();
      say();
    }

    function draw() {
      const p = host.purse(), scene = SCENES[at], part = Shop.dayPart(p), focused = document.activeElement && document.activeElement.className;
      drawings = [];
      $('o-title').textContent = t('out');
      $('o-in').dataset.part = part;
      stage.dataset.place = at;
      stage.classList.toggle('outdoors', !!scene.open);
      stage.style.setProperty('--focus', scene.focus);
      stage.style.backgroundImage = `url(${host.picture(scene.picture)})`;
      stage.replaceChildren(...cast(p, at).map(person), el('i', 'light'));
      if (scene.sign) {
        const [x, y, w, h] = scene.sign, words = t(`out.sign.${at}`), sign = put(el('b', 'board', el('span', '', words)), { x, y: y - h / 2, w, h });
        sign.style.setProperty('--letters', words.length);
        sign.style.zIndex = 1;
        stage.append(sign);
      }
      $('o-time').replaceChildren(Market.dayLine(part));
      $('o-jump').setAttribute('aria-label', t('out.jump'));
      Object.keys(SCENES).forEach((id, i) => {
        chips[i].lastChild.textContent = t(`out.chip.${id}`);
        chips[i].classList.toggle('open', worthIt(p, id));
        if (id === at) chips[i].setAttribute('aria-current', true); else chips[i].removeAttribute('aria-current');
      });
      const { title, lines, bad, rows, go: label } = panel(p, at);
      const words = el('div', 'words', el('h2', '', title), ...lines.map((line) => el('p', '', line)));
      if (rows.length) words.append(el('dl', '', ...rows.map(([name, value]) => el('div', '', el('dt', '', name), el('dd', '', value)))));
      if (bad) words.append(el('p', 'bad', bad));
      const b = el('button', 'main', label || t('out.leave'));
      b.disabled = !!bad;
      b.onclick = label ? go : host.leave;
      box.replaceChildren(words, el('div', 'buy', b));
      box.scrollTop = 0;
      status.draw();
      if (focused === 'main') focusFirst();
    }
    const focusFirst = () => (box.querySelector('.main:enabled') || $('o-close')).focus({ preventScroll: true });

    return {
      open() {
        at = first(host.purse());
        status.forget();
        draw();
        focusFirst();
      },
      draw,
      frame() { drawings = drawings.filter(([canvas, paint]) => !canvas.offsetWidth || !paint(canvas)); },
      resized: draw,
      key(e) {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.code];
        if (!step) return;
        e.preventDefault();
        const ids = Object.keys(SCENES), next = Math.max(0, Math.min(ids.length - 1, ids.indexOf(at) + step));
        chips[next].click();
        chips[next].focus({ preventScroll: true });
      },
    };
  }

  return { STAGE, HELD, SCENES, names, cast, panel, worthIt, first, create };
});
