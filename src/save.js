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
  // 1: one trip was one day. 2: a day has orders (`orders`, `trip` and `today` in the purse).
  // 3: a crash costs money (`helmet` in the purse, `crash` in `trip` and `today`).
  // 4: the player has a home (`home` in the purse).
  // 5: the police (`luck` and `fine` in every order, `fine` in `trip`).
  // 6: the player chooses a character (`rider` in the purse) and has clothes (`clothes` and `worn`).
  // 7: the player cooks at home (`ingredients` in the purse, `cooked` in `today`).
  // 8: the player can open a company (`company` in the purse).
  // 9: the player can marry, have a baby and keep pets (`family` in the purse).
  // 10: the depot has a fixed stock for the day (`stock` in the purse, `used` in a trip).
  // 11: things to do at home (`furniture`, `next` and `care` in the purse, `nap`, `evening` and `snapped` in `today`, `snapped` in `trip`).
  // 12: the receivers get angry (`anger` and `sorry` in the purse, `by` in the crash of a day).
  // 13: happiness and the bath (`happy` and `beaten` in the purse, `washed`, `dust` and `moods` in `today`).
  // 14: loans (`good` and `borrowed` in the purse).
  // 15: every order has its own mix of goods (`cargo` in every order).
  // 16: going out (`visits` in the purse, `out` in `today`).
  // 17: the challenge of the day (`challenge` and `row` in the purse).
  const VERSION = 17;
  // Before version 1 the purse and every record had their own key. They are read once and never changed.
  const OLD_PURSE_KEY = 'cho-hang-purse', OLD_BEST_KEY = 'cho-hang-best-';

  function parse(text) { try { return JSON.parse(text); } catch { return null; } }
  const pay = (v) => (Number.isFinite(v) && v > 0 ? v : 0);

  // → { purse, best, newer }. newer: a later version of the game wrote the save, so this one must not touch it.
  function load(storage, roads) {
    const best = (read) => Array.from({ length: roads }, (_, i) => pay(read(i)));
    // A purse from before version 2 wakes up on its day and gets the orders of that day.
    const old = (p) => (Shop.isWallet(p) ? Shop.morning(Object.assign(noLoans(p), { rider: null, ingredients: 0, helmet: false, home: Shop.rentedRoom(), company: null, family: Shop.single(), ...Shop.bare(), ...Shop.wardrobe(), ...Shop.peace(), ...Shop.cheer(), ...Shop.unseen(), ...Shop.undared() })) : p);
    // Version 2 goes on with its day. A trip that tipped over back then had no bill, so it gets none now.
    const noCrash = (p) => {
      if (!Shop.isWallet(p)) return;
      p.helmet = false;
      for (const part of [p.today, p.trip]) if (part && typeof part === 'object') part.crash = null;
    };
    // Before version 4 everybody lived in the rented room.
    const rented = (p) => { if (Shop.isWallet(p)) p.home = Shop.rentedRoom(); };
    // Before version 5 there were no police. Orders that already set off draw their luck at the next start.
    const noPolice = (p) => {
      if (!Shop.isWallet(p)) return;
      const isObject = (x) => !!x && typeof x === 'object';
      for (const o of Array.isArray(p.orders) ? p.orders.filter(isObject) : []) Object.assign(o, { luck: null, fine: 0 });
      if (isObject(p.trip)) p.trip.fine = 0;
    };
    // Before version 6 everybody was the same man: ask once.
    const nobody = (p) => { if (Shop.isWallet(p)) p.rider = null; };
    // Before version 7 nobody could cook.
    const noKitchen = (p) => {
      if (!Shop.isWallet(p)) return;
      p.ingredients = 0;
      if (p.today && typeof p.today === 'object') p.today.cooked = false;
    };
    // Before version 8 there were no companies. More workers than one may have without a company stay.
    const noCompany = (p) => { if (Shop.isWallet(p)) p.company = null; };
    // Before version 9 everybody lived alone.
    const alone = (p) => { if (Shop.isWallet(p)) p.family = Shop.single(); };
    // Before version 10 every order had goods of its own. The day goes on with the stock of its orders.
    const noDepot = (p) => {
      if (!Shop.isWallet(p)) return;
      if (Array.isArray(p.orders) && p.orders.every((o) => o && Shop.ORDERS.from[o.road] !== undefined)) p.stock = Shop.makeStock(p);
      if (p.trip && typeof p.trip === 'object') p.trip.used = {};
    };
    // Before version 11 one could only cook at home, and nobody counted the straps that broke today.
    const bareHome = (p) => {
      if (!Shop.isWallet(p)) return;
      Object.assign(p, Shop.bare());
      if (p.today && typeof p.today === 'object') Object.assign(p.today, Shop.atHome(), { evening: p.today.cooked ? ['cook'] : [] });
      if (p.trip && typeof p.trip === 'object') p.trip.snapped = 0;
    };
    // Before version 12 no receiver got angry.
    const calm = (p) => { if (Shop.isWallet(p)) Object.assign(p, Shop.peace()); };
    // Before version 13 nobody was happy or unhappy. The dust of the trips of today is on already.
    const neutral = (p) => {
      if (!Shop.isWallet(p)) return;
      Object.assign(p, Shop.cheer());
      const { washed, dust, moods } = Shop.atHome();
      if (p.today && typeof p.today === 'object') Object.assign(p.today, { washed, dust, moods }, Array.isArray(p.orders) && { dust: p.orders.filter((o) => o && o.done).length });
    };
    // Before version 14 nobody lent money, and nobody counted the orders that went well: three for every day behind the player.
    const noLoans = (p) => (Shop.isWallet(p) ? Object.assign(p, Shop.credit(), { good: Math.max(0, 3 * (Math.floor(p.day) - 1)) }) : p);
    // Before version 15 every order of a road asked for the same goods. The orders that are drawn already keep them.
    const sameGoods = (p) => {
      if (!Shop.isWallet(p)) return;
      for (const o of [p.orders, p.next].flatMap((list) => (Array.isArray(list) ? list : []))) if (o && Shop.ORDERS.from[o.road] !== undefined) o.cargo = [...Shop.goodsOf(o)];
    };
    // Before version 16 there was nowhere to go.
    const stayedIn = (p) => {
      if (!Shop.isWallet(p)) return;
      Object.assign(p, Shop.unseen());
      if (p.today && typeof p.today === 'object') p.today.out = 0;
    };
    // Before version 17 there was no challenge. A day that has begun gets one that its open orders can still meet.
    const unasked = (p) => {
      if (!Shop.isWallet(p)) return;
      Object.assign(p, Shop.undared());
      if (Shop.isPurse(p)) p.challenge = Shop.newChallenge(p);
    };
    // Everybody starts in the same clothes. No version of its own: version 6 was played for a while without them.
    const dress = (p) => { if (Shop.isWallet(p) && p.clothes === undefined && p.worn === undefined) Object.assign(p, Shop.wardrobe()); };
    const purse = (p) => (Shop.isPurse(p) ? p : Shop.newPurse());
    const text = storage.getItem(KEY);
    if (text === null) {
      return { purse: purse(old(parse(storage.getItem(OLD_PURSE_KEY)))),
        best: best((i) => Number(storage.getItem(OLD_BEST_KEY + i))), newer: false };
    }
    const save = parse(text) || {};
    if (save.v > VERSION) return { purse: Shop.newPurse(), best: best(() => 0), newer: true };
    if (!(save.v >= 2)) save.purse = old(save.purse);
    else {
      if (save.v < 3) noCrash(save.purse);
      if (save.v < 4) rented(save.purse);
      if (save.v < 5) noPolice(save.purse);
      if (save.v < 6) nobody(save.purse);
      if (save.v < 7) noKitchen(save.purse);
      if (save.v < 8) noCompany(save.purse);
      if (save.v < 9) alone(save.purse);
      if (save.v < 10) noDepot(save.purse);
      if (save.v < 11) bareHome(save.purse);
      if (save.v < 12) calm(save.purse);
      if (save.v < 13) neutral(save.purse);
      if (save.v < 14) noLoans(save.purse);
      if (save.v < 15) sameGoods(save.purse);
      if (save.v < 16) stayedIn(save.purse);
    }
    dress(save.purse);
    if (save.v < 17) unasked(save.purse);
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
