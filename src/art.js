// Pictures of the game. Each one is a 3D model rendered once by tools/art; the game only places
// them. They never decide a collision: the shapes that touch each other are in sim.js.
(function () {
  'use strict';
  // [x, y, w, h] in metres, y up: where the picture starts from the origin of the body it stands for.
  const BOX = {
    // vehicles, from the chassis, and their wheels, from the hub
    xemay: [-1.5, -0.55, 2.8, 1.95], bagac: [-2.2, -0.62, 3.6, 2.05],
    tai: [-2.35, -0.62, 4.75, 2.45], ben: [-2.7, -0.62, 5.4, 2.65],
    banh: [-0.32, -0.32, 0.64, 0.64], lop: [-0.5, -0.5, 1, 1],
    // goods, from their centre
    mi: [-0.26, -0.19, 0.58, 0.45], gao: [-0.42, -0.17, 0.92, 0.4], ga: [-0.3, -0.27, 0.68, 0.6],
    mai: [-0.25, -0.42, 0.56, 0.92], gas: [-0.24, -0.24, 0.54, 0.56], nem: [-0.75, -0.15, 1.62, 0.42],
    tu: [-0.3, -0.55, 0.72, 1.2], xi: [-0.4, -0.15, 0.88, 0.36], go: [-0.66, -0.18, 1.42, 0.46],
    // roadside: awning beam from its centre, its post from the top, signs from the ground
    xa: [-1, -0.32, 2.16, 0.72], cot: [-0.12, -3.2, 0.26, 3.2],
    bien: [-0.45, -0.05, 0.94, 2.12], dich: [-0.4, -0.05, 2.2, 3.3],
    // these two kinds repeat sideways: the road surface and what stands behind it
    duong: [0, -2.4, 6, 2.4],
    pho: [0, 0, 10.8, 7.5], hem: [0, 0, 10.8, 7.5], dong: [0, 0, 10.8, 5.6],
  };

  // One per road, in the order of LEVELS. haze: light between the street and the road.
  // verge: the strip at the feet of the street, from far to near.
  const PAVING = ['#8f7f6d', '#b3a28c', '#8a7c6c', '#5d524a'];
  const LOOKS = [
    { street: 'pho', sky: ['#9cc3dd', '#ffdcae'], haze: 'rgba(255,206,150,.16)', verge: PAVING, tiles: true },
    { street: 'hem', sky: ['#a9c4cf', '#ffe3bd'], haze: 'rgba(255,214,170,.14)', verge: PAVING, tiles: true },
    { street: 'pho', sky: ['#6d7fb0', '#ff9f62'], haze: 'rgba(255,120,50,.26)', verge: PAVING, tiles: true },
    { street: 'dong', sky: ['#7fb4dc', '#fbe6c2'], haze: 'rgba(255,226,170,.12)', verge: ['#7f9a45', '#6d8a3a', '#5c6f33', '#4a4a33'] },
  ];

  const images = {};
  const url = (name) => `src/art/${name}.webp`;
  // The picture, or null while it is loading: the game starts without waiting for it.
  function get(name) {
    if (!images[name]) { images[name] = new Image(); images[name].src = url(name); }
    return images[name].complete && images[name].naturalWidth ? images[name] : null;
  }
  // Draws it at the origin of a world that has y pointing up. False while it is loading.
  function draw(ctx, name) {
    const image = get(name);
    if (!image) return false;
    const [x, y, w, h] = BOX[name];
    ctx.save(); ctx.translate(x, y + h); ctx.scale(1, -1);
    ctx.drawImage(image, 0, 0, w, h);
    ctx.restore();
    return true;
  }
  addEventListener('load', () => Object.keys(BOX).forEach(get)); // what the first road did not ask for

  window.Art = { BOX, LOOKS, url, get, draw };
})();
