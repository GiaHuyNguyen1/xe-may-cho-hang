// The market: a street to walk along, and the counter of the stall the player steps up to. Prices and rules live in shop.js.
// Which stall sells what also runs in Node (test/).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./shop.js'), require('./text.js'));
  else root.Market = factory(root.Shop, root.Texts);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Shop, Texts) {
  'use strict';
  const { t, percent, money } = Texts;

  // In the order of the street. The id is also the picture of the stall. icon: on the button that leads there.
  // passer: someone walking by, with their height in metres.
  const STALLS = [
    { id: 'xang', keeper: 'banxang', icon: 'canxang' },
    { id: 'com', keeper: 'bancom', icon: 'comtam', passer: ['anhdatvui', 2.1] },
    { id: 'taphoa', keeper: 'cotuvui', icon: 'nuoc' },
    { id: 'rau', keeper: 'banrau', icon: 'raucu', passer: ['cho', 0.82] },
    { id: 'quanao', keeper: 'banao', icon: 'mutot', passer: ['linhvui', 2.1] },
    { id: 'suaxe', keeper: 'thomay', icon: 'phuoc' },
    { id: 'banxe', keeper: 'banoto', icon: 'banh', passer: ['chubayvui', 2.1] },
    { id: 'nhadat', keeper: 'bannha', icon: 'nharieng', passer: ['meo', 0.62] },
    { id: 'tuyen', keeper: 'tuyennguoi', icon: 'capda' },
    { id: 'cuoi', keeper: 'bamai', icon: 'vo', passer: ['hocsinh', 1.35] },
  ];
  const SELLS = { fuel: 'xang', food: 'com', water: 'taphoa', strap: 'taphoa', ingredients: 'rau', helmet: 'quanao', home: 'nhadat' };
  // The stall that sells one of Shop.goods().
  function stallOf({ id, kind }) {
    if (kind) return 'quanao';
    if (SELLS[id]) return SELLS[id];
    if (Shop.PRICES.tuning[id]) return 'suaxe';
    const [, what] = id.split('-');
    return Shop.CARS[what] ? 'banxe' : Shop.HOMES[what] ? 'nhadat' : undefined;
  }

  const PICTURES = { fuel: 'canxang', food: 'comtam', water: 'nuoc', strap: 'daychun', ingredients: 'raucu', helmet: 'mutot', engine: 'dongco', shocks: 'phuoc', brakes: 'phanh' };
  const BASKET = ['com', 'taphoa', 'rau', 'quanao', 'suaxe']; // what is bought there is carried away
  const SPOUSE = { nu: 'vo', nam: 'chong' };
  // One piece of clothing: the player wearing it, close enough to see it.
  const CLOSE_UP = { outfit: { x: 0.2, y: -0.5, h: 1.75 }, hat: { x: 0.13, y: 0.66, h: 0.56 }, mask: { x: 0.13, y: 0.66, h: 0.56 }, shoes: { x: 0.03, y: -0.53, h: 0.45 } };

  // ---- what lies on a counter ----
  // A ware: {key, name, section, note, needs, picture, tag, muted, buttons}. picture: the name of one, or a function that draws on a canvas.
  // A button: {key, label, act, stop}. act returns whether anything changed.
  function wares(stall, purse, host) {
    const list = Shop.goods(purse).filter((g) => stallOf(g) === stall).map((g) => goodsWare(g, purse, host));
    if (stall === 'tuyen') list.push(workersWare(purse), companyWare(purse, host));
    if (stall === 'cuoi') list.push(...Object.keys(Shop.FAMILY).map((id) => familyWare(id, purse, host)));
    return list;
  }

  function goodsWare(g, purse, host) {
    const { id, name, note, price, stop } = g, short = !stop && !g.own && price > purse.money;
    const buy = { key: id, label: stop || money(price), act: () => Shop.buy(purse, id), stop: stop || short };
    const ware = { key: id, name, note, section: g.group, tag: stop || money(price), muted: !!stop, short: short && price - purse.money, buttons: [buy] };
    if (SELLS[id] && id !== 'helmet') ware.section = '';
    if (g.kind) {
      ware.section = t(`kind.${g.kind}`);
      ware.note = t('clothes.note');
      ware.picture = (canvas) => host.drawFigure(canvas, { ...Shop.look(purse), [g.kind]: id }, CLOSE_UP[g.kind]);
      if (g.own) {
        ware.tag = t(g.on ? 'market.on' : 'market.yours');
        ware.muted = true;
        ware.buttons = [{ key: id, label: t(g.on ? 'clothes.off' : 'clothes.wear'), act: () => Shop.wear(purse, id) }];
      }
      return ware;
    }
    const [, what] = id.split('-');
    if (Shop.CARS[what]) {
      ware.picture = (canvas) => host.drawCar(canvas, what);
      if (purse.cars[what]) {
        const now = what === purse.car;
        ware.buttons.unshift({ key: 'ride-' + what, label: t(now ? 'ride.now' : 'ride'), act: () => Shop.ride(purse, what), stop: now });
      }
    } else ware.picture = PICTURES[id] || (id === 'home' ? purse.home.id : what);
    return ware;
  }

  const raiseNote = () => t('workers.raise', { n: Shop.COMPANY.workers + 1, raise: money(Shop.COMPANY.raise) });

  function workersWare(purse) {
    const idle = Shop.idleCars(purse).length, most = Shop.maxWorkers(purse), next = money(Shop.wage(purse, purse.workers + 1));
    return { key: 'workers', name: t('workers', { n: purse.workers }), section: t('group.workers'), picture: 'anhdatvui', tag: money(Shop.PRICES.wage),
      note: t('workers.note', { wage: money(Shop.PRICES.wage), idle }) + (purse.company ? `. ${raiseNote()} ${t('workers.next', { wage: next })}` : '')
        + (most < Infinity ? `. ${t('workers.limit', { n: most })}` : ''),
      buttons: [{ key: 'hire', label: t('workers.hire'), act: () => Shop.hire(purse), stop: !Shop.canHire(purse) },
        { key: 'fire', label: t('workers.fire'), act: () => Shop.fire(purse), stop: !purse.workers }] };
  }

  // What is needed for a thing, and whether it is there. group: of the texts.
  const needLines = (group, needs) => needs.map(({ what, have, need, ok }) => {
    const show = what === 'money' ? money : String;
    return { ok, text: t(`${group}.${what}`, { have: show(have), need: show(need) }) };
  });

  function companyWare(purse, host) {
    const { price, earns, office, bonus } = Shop.COMPANY, deal = Shop.contract(purse), cost = t('company.office', { office: money(office) });
    const ware = { key: 'company', section: t('group.company'), picture: 'capda' };
    if (deal) {
      return { ...ware, name: purse.company.name, tag: t('market.yours'), muted: true, buttons: [],
        note: `${deal.done === null ? t('company.later', { day: deal.due + 1, goal: deal.goal, bonus: money(deal.bonus) })
          : t('company.contract', { ...deal, bonus: money(deal.bonus) })} ${cost}` };
    }
    return { ...ware, name: t('company.new'), tag: money(price), needs: needLines('company', Shop.companyNeeds(purse)),
      note: t('company.gives', { more: percent(earns - 1), bonus: money(bonus), office: money(office), raise: raiseNote() }),
      buttons: [{ key: 'company', label: money(price), act: host.openCompany, stop: !Shop.canOpen(purse) }] };
  }

  function familyWare(id, purse, host) {
    const { spouse, dog, cat } = Shop.FAMILY, { price, cost } = Shop.FAMILY[id], { family } = purse;
    const values = { cost: money(cost), earns: money(spouse.earns), meal: money(Shop.mealPrice({ ...purse, family: { ...family, spouse: true } })),
      from: percent(Shop.BREAKS), to: percent(dog.breaks), sleep: percent(cat.sleep) };
    const full = id === 'cat' && Shop.HOMES[purse.home.id].sleep >= 1 ? ` ${t('cat.full')}` : '';
    const pupil = Shop.atSchool(purse), other = Shop.RIDERS.find((who) => who !== Shop.look(purse).who);
    const ware = { key: id, section: t('group.family'), note: id === 'baby' ? babyNote(values, purse) : t(`${id}.gives`, values) + full,
      picture: { spouse: SPOUSE[family.spouse || other], baby: pupil ? 'hocsinh' : 'be', dog: 'cho', cat: 'meo' }[id] };
    if (Shop.has(purse, id)) {
      return { ...ware, tag: t('market.yours'), muted: true, buttons: [],
        name: id === 'spouse' ? t(`spouse.${family.spouse}`) : t(id === 'baby' && pupil ? 'baby.pupil' : id, { day: family.born }) };
    }
    return { ...ware, name: t(`${id}.new`), tag: money(price), needs: needLines('family', Shop.familyNeeds(purse, id)),
      buttons: [{ key: id, label: money(price), act: id === 'spouse' ? host.openWedding : () => Shop.join(purse, id), stop: !Shop.canJoin(purse, id) }] };
  }

  // What a child costs now and later: before it is there, until school starts, and at school.
  function babyNote(values, purse) {
    const { after, fee, rise, most } = Shop.SCHOOL, { chance, from, to } = Shop.DOCTOR, { due, items } = Shop.bills(purse);
    const school = !Shop.has(purse, 'baby') ? t('baby.later', { days: after, fee: money(fee), rise: money(rise), most: money(most) })
      : Shop.atSchool(purse) ? t('baby.fee', { fee: money(items.school), day: due })
        : t('baby.school', { day: Shop.schoolDay(purse), fee: money(fee) });
    return [t(Shop.atSchool(purse) ? 'baby.eats' : 'baby.gives', values), school, t('baby.doctor', { chance: percent(chance), from: money(from), to: money(to) })].join(' ');
  }

  // ---- shared with the home ----
  const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  function el(tag, className, ...children) {
    const e = document.createElement(tag);
    e.className = className;
    e.append(...children);
    return e;
  }
  // A mouse drags a wide strip and its wheel moves it; a finger scrolls it by itself.
  function draggable(strip) {
    let grip = null;
    strip.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) strip.scrollLeft += e.deltaY; }, { passive: true });
    strip.onpointerdown = (e) => { if (e.pointerType === 'mouse' && e.button === 0) grip = { x: e.clientX, left: strip.scrollLeft }; };
    strip.onpointermove = (e) => {
      if (!grip) return;
      if (!e.buttons) { grip = null; return; } // let go outside the window
      const dx = e.clientX - grip.x;
      if (Math.abs(dx) > 6 && !strip.hasPointerCapture(e.pointerId)) strip.setPointerCapture(e.pointerId); // from here on it is no click
      if (strip.hasPointerCapture(e.pointerId)) strip.scrollLeft = grip.left - dx;
    };
    strip.onpointerup = strip.onpointercancel = () => { grip = null; };
  }
  function statusPart(text, bad, act) {
    const e = el(act ? 'button' : 'span', [bad && 'bad', act && 'why'].filter(Boolean).join(' '), text);
    if (act) { e.dataset.key = 'why'; e.onclick = act; }
    return e;
  }
  // The four parts of the day with a marker on the one it is. from: where the marker starts, to be seen moving on.
  // names: with a word under each stop, else only the one it is beside them.
  function dayLine(part, { from = part, names = false } = {}) {
    const marker = el('i', 'marker'), at = (p) => `${12.5 + 25 * Shop.PARTS.indexOf(p)}%`, name = (p) => t(`part.${p}`);
    const track = el('span', 'track', ...Shop.PARTS.map((p, i) => el('span', i < Shop.PARTS.indexOf(part) ? 'past' : p === part ? 'now' : '', names ? name(p) : '')), marker);
    const e = el('div', names ? 'when named' : 'when', track, ...(names ? [] : [el('b', '', name(part))]));
    e.setAttribute('role', 'img');
    e.setAttribute('aria-label', t('part.label', { part: name(part) }));
    e.dataset.part = part;
    marker.style.left = at(part);
    if (from !== part && !calm()) marker.animate([{ left: at(from) }, { left: at(part) }], { duration: 1100, delay: 350, fill: 'backwards', easing: 'ease-in-out' });
    return e;
  }
  // The numbers on top. draw(): the ones that have just changed light up, and spent money falls out of the wallet.
  // said: where a screen reader hears what was paid. A part with an `act` is a button that explains the number.
  function statusLine(host, box, said) {
    let seen = null; // money and other numbers when they were last drawn
    return {
      forget() { seen = null; said.textContent = ''; },
      draw() {
        const parts = host.status(), wallet = host.purse().money, spent = seen ? seen.money - wallet : 0;
        box.replaceChildren(...parts.map(([text, bad, act], i) => {
          const e = statusPart(text, bad, act);
          if (seen && seen.parts[i] && seen.parts[i][0] !== text) e.classList.add('new');
          if (i === 1 && spent > 0) {
            e.append(el('i', 'spent', `−${money(spent)}`));
            e.lastChild.setAttribute('aria-hidden', true);
          }
          return e;
        }));
        if (spent > 0) said.textContent = t('market.paid', { money: money(spent), left: money(wallet) });
        seen = { money: wallet, parts };
      },
    };
  }

  // ---- on screen ----
  // host: what the market needs from the game: purse(), save(), status() → [[text, bad]], wanted() → the stalls the player should not pass,
  // picture(name) → its address, drawFigure and drawCar (true once drawn), openWedding(), openCompany().
  function create(host) {
    const $ = (id) => document.getElementById(id);
    const strip = $('m-strip'), street = $('m-street'), counter = $('m-counter'), player = $('m-player');
    const status = statusLine(host, $('m-status'), $('m-said'));
    let at = 0;            // the stall the player stands at
    let inside = null;     // the stall whose counter is on screen
    let chosen = null;     // key of the ware picked up from the counter
    let thanked = false;   // the keeper has just sold something
    let bag = 0;           // things bought on this visit
    let drawings = [];     // canvases still waiting for their pictures
    let resting = 0;       // timer: the player stops walking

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
    const show = (picture) => (typeof picture === 'function' ? drawn(picture) : img(picture));

    // ---- the street ----
    const places = STALLS.map(({ id, keeper, passer }, i) => {
      const button = el('button', 'place', img(id, 'house'), el('b', 'sign'), img(keeper, 'keeper'), el('span', 'bubble', el('q', ''), el('i', '')));
      if (id === 'banxe') button.firstChild.after(el('canvas', 'sample'));
      button.lastChild.setAttribute('aria-hidden', true); // it is in the name of the button
      button.onclick = () => enter(id);
      button.onfocus = () => { if (button.matches(':focus-visible')) walk(i); };
      const li = el('li', '', button);
      if (passer) {
        li.append(img(passer[0], 'passer'));
        li.lastChild.style.setProperty('--h', passer[1]);
      }
      return li;
    });
    strip.firstElementChild.append(...places);
    const chips = STALLS.map(({ id, icon }) => {
      const b = el('button', '', img(icon), el('span', ''));
      b.onclick = () => enter(id);
      return b;
    });
    $('m-jump').append(...chips);

    function walk(i, smooth = true) {
      at = Math.max(0, Math.min(STALLS.length - 1, i));
      strip.scrollTo({ left: at * places[0].offsetWidth, behavior: smooth && !calm() ? 'smooth' : 'instant' });
      mark();
    }
    function mark() {
      places.forEach((li, i) => li.classList.toggle('near', i === at));
      chips.forEach((b, i) => { if (i === at) b.setAttribute('aria-current', true); else b.removeAttribute('aria-current'); });
    }
    let left = 0;
    strip.onscroll = () => {
      const x = strip.scrollLeft;
      if (Math.abs(x - left) > 1) player.classList.toggle('back', x < left);
      left = x;
      street.style.setProperty('--x', `${-x}px`);
      player.classList.add('goes');
      clearTimeout(resting);
      resting = setTimeout(() => player.classList.remove('goes'), 160);
      const near = Math.round(x / places[0].offsetWidth);
      if (near !== at && places[near]) { at = near; mark(); }
    };
    draggable(strip);

    // ---- the counter ----
    function enter(id) {
      inside = id;
      chosen = null;
      thanked = false;
      at = STALLS.findIndex((s) => s.id === id);
      draw();
      $('m-shelf').scrollTop = 0;
      focusWare();
    }
    function leave() {
      inside = null;
      draw();
      walk(at, false);
      places[at].firstChild.focus({ preventScroll: true });
    }
    $('m-out').onclick = leave;
    const focusWare = () => { const e = $('m-shelf').querySelector('[aria-pressed="true"]'); if (e) e.focus(); };

    function tile(ware) {
      const b = el('button', 'ware', show(ware.picture), el('span', '', ware.name), el('b', ware.muted ? 'tag muted' : ware.short ? 'tag dear' : 'tag', ware.tag));
      b.dataset.ware = ware.key;
      b.setAttribute('aria-pressed', ware.key === chosen);
      b.onclick = () => { chosen = ware.key; draw(); };
      return b;
    }
    function detail(ware) {
      const words = el('div', '', el('b', '', ware.name), el('p', '', ware.note));
      for (const { ok, text } of ware.needs || []) words.append(el('small', ok ? 'need' : 'need bad', `${ok ? '✓' : '✗'} ${text}`));
      if (ware.short) words.append(el('small', 'need bad', t('market.short', { money: money(ware.short) })));
      const buttons = ware.buttons.map(({ key, label, act, stop }) => {
        const b = el('button', stop ? '' : 'main', label);
        b.dataset.key = key;
        b.disabled = !!stop;
        b.onclick = () => {
          const before = host.purse().money, from = $('m-shelf').querySelector('[aria-pressed="true"]').firstChild;
          if (!act()) return;
          host.save();
          if (host.purse().money < before) {
            thanked = true;
            if (BASKET.includes(inside)) { bag += 1; fly(from); }
          }
          draw();
        };
        return b;
      });
      return [words, el('div', 'buy', ...buttons)];
    }

    // The thing bought goes from the counter into the basket.
    function fly(picture) {
      if (calm()) return;
      const a = picture.getBoundingClientRect(), b = $('m-basket').getBoundingClientRect();
      let copy = picture.cloneNode();
      if (picture.width && picture.getContext) copy.getContext('2d').drawImage(picture, 0, 0);
      copy = el('div', 'flies', copy);
      Object.assign(copy.style, { left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px` });
      $('market').append(copy);
      const dx = b.left + b.width / 2 - a.left - a.width / 2, dy = b.top + b.height / 2 - a.top - a.height / 2;
      copy.animate([{ transform: 'none' }, { transform: `translate(${dx * 0.4}px, ${Math.min(dy, 0) - 30}px) scale(.8)`, offset: 0.5 },
        { transform: `translate(${dx}px, ${dy}px) scale(.15)` }], { duration: 650, easing: 'ease-in-out' }).onfinish = () => {
        copy.remove();
        $('m-basket').animate([{ transform: 'scale(1.35)' }, { transform: 'none' }], 250);
      };
    }

    function draw() {
      const active = document.activeElement, focused = active && (active.dataset.key || active.dataset.ware);
      drawings = [[player, (canvas) => host.drawFigure(canvas, Shop.look(host.purse()))]];
      $('market').dataset.part = Shop.dayPart(host.purse());
      street.hidden = !!inside;
      counter.hidden = !inside;
      $('m-jump').setAttribute('aria-label', t('market.jump'));
      const wanted = host.wanted();
      STALLS.forEach(({ id }, i) => {
        const name = t(`stall.${id}`), call = t(`stall.${id}.call`), bubble = places[i].querySelector('.bubble');
        places[i].querySelector('.sign').textContent = name;
        bubble.firstChild.textContent = call;
        bubble.lastChild.textContent = t('market.visit');
        places[i].firstChild.setAttribute('aria-label', `${name}. ${call}`);
        chips[i].lastChild.textContent = name;
        chips[i].classList.toggle('wanted', wanted.includes(id));
        if (wanted.includes(id)) chips[i].setAttribute('aria-label', t('market.wanted', { stall: name })); else chips[i].removeAttribute('aria-label');
      });
      drawings.push([places[STALLS.findIndex((s) => s.id === 'banxe')].querySelector('.sample'), (canvas) => host.drawCar(canvas, 'bagac')]);
      mark();
      if (inside) drawCounter();
      status.draw();
      $('m-basket').dataset.n = bag || '';
      if (!focused || !inside) return;
      const again = counter.querySelector(`[data-key="${focused}"]:enabled, [data-ware="${focused}"]`);
      if (again) again.focus({ preventScroll: true }); else focusWare();
    }
    function drawCounter() {
      const { id, keeper } = STALLS[at], list = wares(id, host.purse(), host);
      const picked = list.find((w) => w.key === chosen) || list.find((w) => w.buttons.some((b) => !b.stop)) || list[0];
      chosen = picked.key;
      $('m-scene').replaceChildren(el('div', 'view', img(id, 'house'), el('b', 'sign', t(`stall.${id}`)), img(keeper, 'keeper')),
        el('p', 'bubble', t(`stall.${id}.${thanked ? 'thanks' : 'call'}`)));
      const parts = [];
      let section = '';
      for (const ware of list) {
        if (ware.section !== section) parts.push(el('h2', '', section = ware.section));
        if (!parts.length || parts.at(-1).tagName === 'H2') parts.push(el('div', 'wares'));
        parts.at(-1).append(tile(ware));
      }
      $('m-shelf').replaceChildren(...parts);
      $('m-detail').replaceChildren(...detail(picked));
    }

    return {
      open() {
        inside = null; bag = 0; at = 0;
        status.forget();
        draw();
        walk(0, false);
        places[0].firstChild.focus({ preventScroll: true });
      },
      draw,
      // Back from the dialog that a button on the counter opened.
      back(key) {
        draw();
        const b = counter.querySelector(`[data-key="${key}"]:enabled`);
        if (b) b.focus(); else focusWare();
      },
      thank() { thanked = true; },
      frame() { drawings = drawings.filter(([canvas, paint]) => !canvas.offsetWidth || !paint(canvas)); },
      resized() { if (!inside) { drawings.push([player, (canvas) => host.drawFigure(canvas, Shop.look(host.purse()))]); walk(at, false); } },
      key(e) {
        const step = { ArrowRight: 1, ArrowLeft: -1 }[e.code];
        if (!step) return;
        e.preventDefault();
        if (!inside) {
          walk(at + step);
          places[at].firstChild.focus({ preventScroll: true });
          return;
        }
        const tiles = [...$('m-shelf').querySelectorAll('.ware')], next = tiles[tiles.findIndex((b) => b.dataset.ware === chosen) + step];
        if (!next) return;
        chosen = next.dataset.ware;
        draw();
        focusWare();
      },
    };
  }

  return { STALLS, SPOUSE, CLOSE_UP, stallOf, wares, create, el, calm, draggable, statusLine, statusPart, dayLine };
});
