// Which progress counts: the one on this device or the one in the account. Only decisions, no network and no page.
// Runs in the browser and in Node (test/). A save is the text src/save.js writes; of its content only the day,
// the money, the vehicles, the running trip and the best pay per road are looked at.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Sync = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  // The record of this device: uid: the account its save belongs to, n: the counter of the account when they last agreed,
  // mark: the save at that moment, sent: the marks of uploads nobody answered, on: signed in, invited: the invitation was shown.
  const KEY = 'cho-hang-sync';
  const OTHER_KEY = 'cho-hang-other'; // the save that was not chosen: { save, uid }
  const SENT = 8;                     // so many unanswered uploads are remembered
  const none = () => ({ uid: null, n: 0, mark: '', sent: [], on: false, invited: false });

  function parse(text) { try { return JSON.parse(text); } catch { return null; } }

  function record(text) {
    const r = parse(text), d = none();
    if (!r || typeof r !== 'object') return d;
    return {
      uid: typeof r.uid === 'string' && r.uid ? r.uid : null, n: Number.isInteger(r.n) && r.n > 0 ? r.n : 0, mark: typeof r.mark === 'string' ? r.mark : '',
      sent: Array.isArray(r.sent) ? r.sent.filter((m) => typeof m === 'string').slice(-SENT) : [], on: r.on === true, invited: r.invited === true,
    };
  }

  // The text of a save → { v, purse, best }, or null
  function progress(text) {
    const s = parse(text);
    return s && typeof s === 'object' && s.purse && typeof s.purse === 'object' && Array.isArray(s.best) ? { v: s.v, purse: s.purse, best: s.best } : null;
  }

  const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
  // A short mark of what a save holds. When it was written does not count.
  function mark(text) {
    const p = progress(text);
    if (!p) return '';
    const str = JSON.stringify(sorted({ purse: p.purse, best: p.best }));
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
    return `${(a >>> 0).toString(36)}-${(b >>> 0).toString(36)}-${str.length.toString(36)}`;
  }

  // Nothing done yet: there is nothing to lose. start: the purse of a new game. The character does not count.
  function fresh(text, start) {
    const p = progress(text);
    return !p || (p.purse.day === start.day && p.purse.money === start.money && !p.purse.trip && p.best.every((b) => !b));
  }

  // The higher pay of every road.
  const higher = (a, b) => Array.from({ length: Math.max(a.length, b.length) }, (_, i) => Math.max(a[i] || 0, b[i] || 0));
  // The save `text` with the higher pay per road of both.
  function withBest(text, other) {
    const o = progress(other), s = parse(text);
    return o ? JSON.stringify({ ...s, best: higher(s.best, o.best) }) : text;
  }

  // What to do after reading the account. device: text of the save here, cloud: { n, save } or null, version: the newest save this game can read.
  // 'same'    both hold the same
  // 'upload'  the account gets the save of this device
  // 'take'    this device gets the save of the account
  // 'ask'     both went on: the player chooses between them
  // 'other'   the save here belongs to another account: the player goes on with it, or not
  // 'newer'   one of them cannot be read by this version of the game: touch neither
  function decide({ device, cloud, sync, uid, start, version }) {
    const here = progress(device), there = cloud && progress(cloud.save);
    if ((cloud && !there) || [here, there].some((p) => p && !(p.v <= version))) return 'newer';
    const mine = sync.uid === uid;
    if (cloud && mark(device) === mark(cloud.save)) return 'same';
    if (!mine && fresh(device, start)) return cloud ? 'take' : 'upload';
    if (sync.uid && !mine) return 'other';
    if (!cloud) return 'upload';
    if (!mine) return 'ask';
    // An upload can arrive without its answer reaching us, for example when the page was closed.
    const arrived = cloud.n === sync.n + 1 && sync.sent.includes(mark(cloud.save));
    if (cloud.n === sync.n || arrived) return 'upload';
    return mark(device) === sync.mark ? 'take' : 'ask';
  }

  // The record after both agreed on `text` at counter n.
  const agreed = (sync, uid, n, text) => ({ ...sync, uid, n, mark: mark(text), sent: [] });
  // The record while an upload of `text` is on its way.
  const sending = (sync, text) => ({ ...sync, sent: [...sync.sent.filter((m) => m !== mark(text)), mark(text)].slice(-SENT) });
  // Opening the page can rewrite a save (a newer version converts it). That is no progress, unless a trip was paid.
  function opened(sync, before, after) {
    const p = progress(before);
    return p && !p.purse.trip && sync.mark && mark(before) === sync.mark ? { ...sync, mark: mark(after) } : sync;
  }

  // What the player is shown of a save.
  function about(text) {
    const { purse } = progress(text);
    return { day: purse.day, money: purse.money, cars: Object.values(purse.cars || {}).reduce((sum, c) => sum + (c.count || 0), 0) };
  }

  return { KEY, OTHER_KEY, none, record, progress, mark, fresh, higher, withBest, decide, agreed, sending, opened, about };
});
