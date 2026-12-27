// Who receives the goods, where they stand, and how they take it. No drawing.
// Runs in the browser and in Node (test/). Pictures: src/art/<place>.webp and src/art/<id><mood>.webp.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./text.js'));
  else root.Receivers = factory(root.Texts);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Texts) {
  'use strict';

  // Moods: vui = happy, cho = waiting, buc = annoyed.
  const MOODS = ['vui', 'cho', 'buc'];

  // `name` and `lines` (one per mood) come from text.js.
  const RECEIVERS = {
    cotu: { place: 'taphoa', lines: {} },
    linh: { place: 'nhatro', lines: {} },
    chubay: { place: 'chungcu', lines: {} },
    anhdat: { place: 'congtrinh', lines: {} },
  };
  Texts.addNames(RECEIVERS, 'who');
  for (const [id, { lines }] of Object.entries(RECEIVERS)) {
    for (const mood of MOODS) Object.defineProperty(lines, mood, { enumerable: true, get: () => Texts.t(`who.${id}.${mood}`) });
  }

  // One per road, in the order of LEVELS.
  const BY_ROAD = ['cotu', 'linh', 'chubay', 'anhdat'];

  // How the receiver takes the trip. result: Sim.result(), or nothing while the trip is not over.
  function mood(result) {
    if (!result) return 'cho';
    return !result.flipped && result.onTime && result.loaded > 0 && result.delivered === result.loaded ? 'vui' : 'buc';
  }

  return { RECEIVERS, BY_ROAD, MOODS, mood };
});
