// The account: sign in with Google and one document per player, through Firebase. The only file that knows Firebase.
// Nothing is loaded before start(). Every call that fails throws an error with one of these codes:
// 'offline', 'cancelled' (the player closed the window), 'blocked' (the browser did), 'other' (signed in as somebody else),
// 'stale' (the account has moved on, or refuses the save), 'failed'.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Cloud = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const VERSION = '13.5.1', CDN = `https://www.gstatic.com/firebasejs/${VERSION}/`;
  const PLACE = 'saves';      // saves/{uid} = { n, save }, see firestore.rules
  const PATIENCE = 20000;     // ms before a silent network counts as none
  const CODES = {
    'auth/popup-closed-by-user': 'cancelled', 'auth/cancelled-popup-request': 'cancelled', 'auth/popup-blocked': 'blocked',
    'auth/network-request-failed': 'offline', 'auth/user-mismatch': 'other', unavailable: 'offline', 'deadline-exceeded': 'offline',
  };
  const fail = (code, cause) => Object.assign(new Error(code), { code, cause });

  function why(e, codes = {}) {
    const online = typeof navigator === 'undefined' || navigator.onLine !== false;
    return fail(codes[e.code] || CODES[e.code] || (!online || e instanceof TypeError ? 'offline' : 'failed'), e);
  }

  // config: window.CloudConfig. load: how a library file is fetched.
  function create(config, load = (file) => import(CDN + file)) {
    let lib = null, auth, db;
    const wait = (work) => {
      let timer;
      return Promise.race([work, new Promise((_, no) => { timer = setTimeout(() => no(fail('offline')), PATIENCE); })]).finally(() => clearTimeout(timer));
    };
    const ask = (work, codes) => wait(work()).catch((e) => { throw e.message === e.code ? e : why(e, codes); });
    const person = (u) => (u ? { uid: u.uid, email: u.email || '' } : null);
    const place = (uid) => lib.doc(db, PLACE, uid);
    // A window can stay open as long as the player likes, so no patience here.
    const popup = (work) => work().catch((e) => { throw why(e); });
    function google() {
      const provider = new lib.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      auth.languageCode = (typeof document !== 'undefined' && document.documentElement.lang) || null;
      return provider;
    }

    return {
      // Loads the library. → the player who is still signed in, or null
      start: () => ask(async () => {
        if (!lib) {
          const files = await Promise.all(['firebase-app.js', 'firebase-auth.js', 'firebase-firestore-lite.js'].map(load));
          const all = Object.assign({}, ...files), app = all.initializeApp(config);
          auth = all.getAuth(app);
          db = all.getFirestore(app);
          lib = all;
        }
        await auth.authStateReady();
        return person(auth.currentUser);
      }),
      user: () => (lib ? person(auth.currentUser) : null),
      signIn: () => popup(async () => person((await lib.signInWithPopup(auth, google())).user)),
      signOut: () => ask(() => lib.signOut(auth)),
      read: (uid) => ask(async () => {
        const found = await lib.getDoc(place(uid));
        return found.exists() ? found.data() : null;
      }),
      // The rules take it only when n is one more than what is there: whoever is behind cannot overwrite.
      write: (uid, n, save) => ask(() => lib.setDoc(place(uid), { n, save }), { 'permission-denied': 'stale' }),
      // Google asks who it is once more; deleting needs a sign-in of the last minutes. First the save, then the account.
      remove: async (uid) => {
        await popup(() => lib.reauthenticateWithPopup(auth.currentUser, google()));
        await ask(() => lib.deleteDoc(place(uid)));
        await ask(() => lib.deleteUser(auth.currentUser));
      },
    };
  }

  return { VERSION, CDN, create };
});
