// Keeps the save of this device and the one in the account together: when to read, when to upload, what to do with the answer.
// No page and no Firebase: `cloud` is src/cloud.js or a fake with the same calls. Runs in the browser and in Node (test/).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./shop.js'), require('./save.js'), require('./sync.js'));
  else root.Keeper = factory(root.Shop, root.Save, root.Sync);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Shop, Save, Sync) {
  'use strict';
  const EVERY = 60000; // at most one upload in so many ms, except when the player leaves

  // storage: localStorage. before: the save as it was when the page opened. idle(): no trip is running.
  // swap(): the save in storage was replaced, start again from it. changed(): the state is different.
  function create({ storage, cloud, before = null, idle, swap, changed = () => {}, later = setTimeout, now = Date.now }) {
    // user: { uid, email } or null. ready: the library is there. saved: 'yes', 'busy', 'offline', 'failed' or 'newer'. ask: the question for the player.
    const state = { user: null, ready: false, saved: 'busy', ask: null, error: null };
    let busy = false, again = false, met = false, last = -EVERY, timer = null; // met: read the account since the page opened

    const read = (key) => { try { return storage.getItem(key); } catch { return null; } };
    const put = (key, text) => { try { storage.setItem(key, text); return true; } catch { return false; } };
    const device = () => read(Save.KEY);
    let sync = Sync.opened(Sync.record(read(Sync.KEY)), before, device());
    const keep = (next) => { sync = next; put(Sync.KEY, JSON.stringify(sync)); };
    const set = (part) => { Object.assign(state, part); changed(); };
    if (sync.uid) keep(sync);

    // Everything that talks to the account goes through here, one at a time.
    async function alone(work) {
      if (busy) { again = true; return; }
      busy = true;
      try { await work(); } catch (e) {
        if (e.code === 'offline') met = false; // the account may have changed by the time there is a network again
        set({ saved: e.code === 'offline' ? 'offline' : 'failed' });
      } finally { busy = false; }
      if (again) { again = false; saved(); }
    }

    async function send(text, n) {
      set({ saved: 'busy' });
      last = now();
      keep(Sync.sending(sync, text));
      await cloud.write(state.user.uid, n, text);
      keep(Sync.agreed(sync, state.user.uid, n, text));
      set({ saved: Sync.mark(device()) === sync.mark ? 'yes' : 'busy' });
      if (state.saved === 'busy') again = true;
    }

    // Reads the account and does what Sync.decide says. An upload that comes too late reads once more.
    async function meet(tries = 2) {
      const { uid } = state.user, cloudSave = await cloud.read(uid);
      if (!idle()) { met = false; return; } // the trip goes on; its end calls saved()
      const here = device();
      const what = Sync.decide({ device: here, cloud: cloudSave, sync, uid, start: Shop.newPurse(), version: Save.VERSION });
      met = what !== 'newer';
      if (what === 'newer') set({ saved: 'newer' });
      else if (what === 'same') { keep(Sync.agreed(sync, uid, cloudSave.n, here)); set({ saved: 'yes' }); }
      else if (what === 'take') take(cloudSave, true);
      else if (what === 'upload') {
        keep({ ...sync, uid });
        try { await send(here, cloudSave ? cloudSave.n + 1 : 1); } catch (e) {
          if (e.code !== 'stale' || tries < 2) throw e;
          await meet(tries - 1);
        }
      } else set({ ask: { kind: what, device: here, cloud: cloudSave } });
    }

    function take({ n, save }, best) {
      const text = best ? Sync.withBest(save, device()) : save;
      if (!put(Save.KEY, text)) return set({ saved: 'failed' });
      keep(Sync.agreed(sync, state.user.uid, n, save));
      swap();
    }

    // The save changed for good: the end of a trip, the market closed. Also the retry after a failure.
    function saved() {
      if (!state.user || state.ask || !idle()) return;
      const wait = last + EVERY - now();
      if (wait > 0) {
        if (timer === null) timer = later(() => { timer = null; saved(); }, wait);
        return;
      }
      flush();
    }

    // Uploads now if there is something new. Also when the player leaves the page.
    function flush() {
      if (!state.user || state.ask || !idle()) return Promise.resolve();
      if (!cloud.user()) { left(); return Promise.resolve(); } // signed out in another tab
      if (met && Sync.mark(device()) === sync.mark) { set({ saved: 'yes' }); return Promise.resolve(); }
      return alone(async () => {
        if (!met) return meet();
        try { await send(device(), sync.n + 1); } catch (e) {
          if (e.code !== 'stale') throw e;
          await meet();
        }
      });
    }

    // The player is back on the page: the other device may have played.
    function back() {
      if (!state.user || state.ask) return;
      met = false;
      flush();
    }

    function left() {
      keep({ ...sync, on: false });
      met = false;
      set({ user: null, ask: null, error: null });
    }

    // Loads the library. A player who was signed in still is.
    async function start() {
      if (state.ready) return;
      set({ error: null });
      try {
        const user = await cloud.start();
        set({ ready: true, user: sync.on ? user : null });
      } catch (e) { set({ error: e.code || 'failed', saved: 'offline' }); return; }
      if (state.user) await flush(); else if (sync.on) left();
    }

    async function signIn() {
      set({ error: null });
      try {
        const user = await cloud.signIn();
        keep({ ...sync, on: true });
        met = false;
        set({ user, saved: 'busy' });
      } catch (e) { set({ error: e.code === 'cancelled' ? null : e.code || 'failed' }); return; }
      await flush();
    }

    async function signOut() {
      set({ error: null });
      try { await cloud.signOut(); } catch (e) { set({ error: e.code || 'failed' }); return; }
      left();
    }

    // Deletes the save in the account and the account. The save here stays and belongs to nobody. → done
    async function remove() {
      if (busy) { set({ error: 'busy' }); return false; }
      busy = true;
      set({ error: null });
      try {
        await cloud.remove(state.user.uid);
        keep({ ...Sync.none(), invited: true });
        const o = other();
        if (o) put(Sync.OTHER_KEY, JSON.stringify({ save: o.save, uid: null }));
        left();
        return true;
      } catch (e) {
        met = false;
        set({ error: e.code === 'cancelled' ? null : e.code || 'failed' });
        return false;
      } finally { busy = false; again = false; }
    }

    // The answer: 'device', 'cloud' or 'new'. What is not chosen is put aside.
    async function choose(which) {
      const { cloud: cloudSave } = state.ask, { uid } = state.user, here = device(), stranger = sync.uid && sync.uid !== uid;
      const aside = which === 'device' ? cloudSave && { save: cloudSave.save, uid } : { save: here, uid: sync.uid };
      if (aside && !put(Sync.OTHER_KEY, JSON.stringify(aside))) { set({ error: 'failed' }); return; } // never drop a save that could not be put aside
      set({ ask: null });
      if (which === 'cloud') { take(cloudSave, !stranger); return; }
      const text = which === 'device' ? (cloudSave ? Sync.withBest(here, cloudSave.save) : here) : null;
      if (text) put(Save.KEY, text);
      else Save.write(storage, { purse: Shop.newPurse(), best: Sync.progress(here).best.map(() => 0) });
      // From here on it is the save of this account and it is ahead of it: uploaded now, or whenever there is a network.
      keep({ ...sync, uid, n: cloudSave ? cloudSave.n : 0, mark: '', sent: [] });
      met = false;
      if (which === 'new' || text !== here) swap(); else await flush();
    }

    // The save that was put aside, unless it belongs to somebody else. → { day, money, cars } or null
    function other() {
      let o = null;
      try { o = JSON.parse(read(Sync.OTHER_KEY)); } catch { /* nothing readable */ }
      const p = o && Sync.progress(o.save);
      if (!p || !(p.v <= Save.VERSION) || (state.user && o.uid && o.uid !== state.user.uid)) return null;
      return { ...o, about: Sync.about(o.save) };
    }

    // Changes places with the save that was put aside.
    function restore() {
      const o = other(), here = device();
      if (!o || !idle() || busy || state.ask) return;
      if (!put(Sync.OTHER_KEY, JSON.stringify({ save: here, uid: sync.uid }))) return;
      if (!put(Save.KEY, o.save)) return;
      const uid = state.user ? state.user.uid : o.uid;
      keep({ ...sync, uid, n: uid === sync.uid ? sync.n : 0, mark: '', sent: uid === sync.uid ? sync.sent : [] });
      swap();
    }

    // Once per device, and never to a player who has an account here.
    function invite() {
      if (sync.invited || sync.uid) return false;
      keep({ ...sync, invited: true });
      return true;
    }

    return { state, start, signIn, signOut, remove, choose, other, restore, invite, saved, flush, back, device: () => Sync.about(device()), get on() { return sync.on; } };
  }

  return { EVERY, create };
});
