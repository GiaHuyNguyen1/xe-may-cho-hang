// The account on the page: the round button on the tray, the panel, the question which save to go on with, the invitation.
// Without a project in src/cloud-config.js all of it stays hidden and nothing is loaded.
window.Account = (() => {
  'use strict';
  const { t, money } = window.Texts;
  const $ = (id) => document.getElementById(id);
  // The save as the page found it, before the game writes it again.
  const before = (() => { try { return localStorage.getItem(window.Save.KEY); } catch { return null; } })();
  const cloud = window.CloudConfig ? window.Cloud.create(window.CloudConfig) : null;
  let keeper = null, from = null, sure = false; // from: where the focus was. sure: asking whether to delete

  const el = (tag, text, more = {}) => Object.assign(document.createElement(tag), { textContent: text }, more);
  const row = (...parts) => { const d = el('div', ''); d.append(...parts); return d; };
  const button = (text, act, main) => el('button', text, { onclick: act, className: main ? 'main' : '' });
  const link = (text, act) => el('button', text, { onclick: act, className: 'link' });
  const privacy = () => el('a', t('account.privacy'), { href: `privacy.html#${window.Texts.language()}`, target: '_blank', rel: 'noopener', className: 'link' });
  const stand = ({ day, money: k }) => t('account.stand', { day, money: money(k) });
  const isOpen = () => !$('account').hidden;

  const TROUBLE = { offline: 'account.offline', blocked: 'account.blocked', other: 'account.other' };
  const SAVED = { yes: 'account.saved', busy: 'account.saving', offline: 'account.waiting', failed: 'account.failed', newer: 'account.newer' };

  function open() {
    if (!isOpen()) from = document.activeElement;
    sure = false;
    $('account').hidden = false;
    draw();
    $('account').firstElementChild.focus({ preventScroll: true });
    keeper.start(); // the library is only needed from here on
  }

  function close() {
    if (keeper.state.ask) return; // the game needs an answer
    $('account').hidden = true;
    if (from && from.isConnected) from.focus({ preventScroll: true });
  }

  function draw() {
    const { state } = keeper, b = $('account-open');
    if (keeper.on) b.dataset.state = state.user ? state.saved : 'offline'; else delete b.dataset.state;
    if (state.ask && !isOpen()) { open(); return; }
    if (!isOpen()) return;
    const box = $('account').firstElementChild, focused = box.contains(document.activeElement);
    box.replaceChildren(...(state.ask ? question(state.ask) : sure ? farewell() : state.user || keeper.on ? member() : guest()));
    if (focused || !document.activeElement || document.activeElement === document.body) box.focus({ preventScroll: true });
  }

  const head = (title) => {
    const h = el('header', '');
    h.append(el('h1', title, { id: 'a-title' }), button(t('account.close'), close, true));
    return h;
  };
  const trouble = () => (keeper.state.error ? [el('p', t(TROUBLE[keeper.state.error] || 'account.trouble'), { className: 'bad', role: 'alert' })] : []);

  // The save that was not chosen, with a way back.
  function putAside() {
    const o = keeper.other();
    return o ? [el('p', t('account.aside', { stand: stand(o.about) })), row(button(t('account.restore'), () => keeper.restore()))] : [];
  }

  function guest() {
    const { ready, error } = keeper.state;
    const signIn = button(t(ready ? 'account.signIn' : error ? 'account.again' : 'account.loading'), () => (ready ? keeper.signIn() : keeper.start()), true);
    signIn.disabled = !ready && !error;
    return [head(t('account.guest')), el('p', stand(keeper.device())), el('p', t('account.onlyHere')), ...trouble(), row(signIn), ...putAside(), privacy()];
  }

  function member() {
    const { user, saved } = keeper.state;
    if (!user) return [head(t('account.title')), el('p', t(keeper.state.error ? 'account.waiting' : 'account.loading')), ...(keeper.state.error ? [row(button(t('account.again'), () => keeper.start()))] : []), privacy()];
    return [head(t('account.title')), el('p', user.email), el('p', t(SAVED[saved]), { className: saved === 'failed' || saved === 'newer' ? 'bad' : '', role: 'status' }), ...trouble(),
      row(button(t('account.signOut'), () => keeper.signOut())), ...putAside(), link(t('account.delete'), () => { sure = true; draw(); }), privacy()];
  }

  function farewell() {
    return [el('h1', t('account.deleteTitle'), { id: 'a-title' }), el('p', t('account.deleteNote')), ...trouble(),
      row(button(t('account.cancel'), () => { sure = false; draw(); }), button(t('account.deleteYes'), async () => { if (await keeper.remove()) { sure = false; draw(); } }))];
  }

  function question({ kind, device, cloud: there }) {
    const card = (title, text, which, label) => {
      const parts = [el('b', title)];
      if (text) {
        const { day, money: k, cars } = window.Sync.about(text);
        parts.push(el('span', t('account.day', { day })), el('span', t('account.wallet', { money: money(k), cars })));
      } else parts.push(el('span', t('account.fromStart')));
      return row(...parts, button(label, () => keeper.choose(which)));
    };
    const cards = row(card(t('account.here'), device, 'device', t('account.play')),
      there ? card(t('account.there'), there.save, 'cloud', t('account.play')) : card(t('account.newGame'), null, 'new', t('account.playNew')));
    cards.className = 'saves';
    return [el('h1', t('account.which'), { id: 'a-title' }), ...(kind === 'other' ? [el('p', t('account.stranger'))] : []), cards, ...trouble(), el('p', t('account.keeps'))];
  }

  // game.idle(): no trip is running. game.swap(): start again from the save in storage.
  function start(game) {
    if (!cloud) return;
    keeper = window.Keeper.create({ storage: localStorage, cloud, before, ...game, changed: draw });
    $('account-open').hidden = false;
    $('account-open').onclick = open;
    $('r-invite').onclick = open;
    $('account').onclick = (e) => { if (e.target === $('account')) close(); };
    // Before the keys of the game: while the panel is open they do nothing.
    addEventListener('keydown', (e) => {
      if (!isOpen()) return;
      e.stopPropagation();
      if (e.code === 'Escape' && !e.repeat) close();
    }, true);
    addEventListener('online', () => { if (keeper.on) { if (keeper.state.ready) keeper.flush(); else keeper.start(); } });
    document.addEventListener('visibilitychange', () => { if (document.hidden) keeper.flush(); else keeper.back(); });
    addEventListener('pagehide', () => keeper.flush());
    draw();
    if (keeper.on) keeper.start();
  }

  return {
    start,
    saved: () => { if (keeper) setTimeout(keeper.saved); }, // a trip or a day is over, the market is closed; the page finishes its turn first
    invite: () => !!keeper && keeper.invite(),      // whether to show the invitation now: once
  };
})();
