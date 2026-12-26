// What the player keeps between visits: the purse and the best pay per road. No drawing.
// Runs in the browser and in Node (test/). `storage` is localStorage or anything with getItem and setItem.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./shop.js'));
  else root.Save = factory(root.Shop);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Shop) {
  'use strict';
  const KEY = 'cho-hang-save';
  const BROKEN_KEY = 'cho-hang-save-broken'; // the last save that could not be read
  // Raise it when the shape changes in a way older code or older saves cannot handle, and convert older saves in load().
  const VERSION = 1;
  // Before version 1 the purse and every record had their own key. They are read once and never changed.
  const OLD_PURSE_KEY = 'cho-hang-purse', OLD_BEST_KEY = 'cho-hang-best-';

  function parse(text) { try { return JSON.parse(text); } catch { return null; } }
  const pay = (v) => (Number.isFinite(v) && v > 0 ? v : 0);

  // → { purse, best, newer }. newer: a later version of the game wrote the save, so this one must not touch it.
  function load(storage, roads) {
    const best = (read) => Array.from({ length: roads }, (_, i) => pay(read(i)));
    const purse = (p) => (Shop.isPurse(p) ? p : Shop.newPurse());
    const text = storage.getItem(KEY);
    if (text === null) {
      return { purse: purse(parse(storage.getItem(OLD_PURSE_KEY))),
        best: best((i) => Number(storage.getItem(OLD_BEST_KEY + i))), newer: false };
    }
    const save = parse(text) || {};
    if (save.v > VERSION) return { purse: Shop.newPurse(), best: best(() => 0), newer: true };
    // The next write replaces a damaged save: keep a copy to look into.
    if (!Shop.isPurse(save.purse)) storage.setItem(BROKEN_KEY, text);
    return { purse: purse(save.purse), best: best((i) => save.best && save.best[i]), newer: false };
  }

  function write(storage, { purse, best }, now = Date.now()) {
    // Another tab may run a later version of the game.
    const save = parse(storage.getItem(KEY));
    if (save && save.v > VERSION) return false;
    storage.setItem(KEY, JSON.stringify({ v: VERSION, savedAt: now, purse, best }));
    return true;
  }

  return { KEY, BROKEN_KEY, VERSION, load, write };
});
