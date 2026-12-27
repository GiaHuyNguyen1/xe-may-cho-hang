// Pictures of the game. Each one is a 3D model rendered once by tools/art; the game only places
// them. Models by others: art/CREDITS.txt. They never decide a collision: the shapes that touch each other are in sim.js.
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
    dua: [-0.19, -0.19, 0.42, 0.42], bia: [-0.24, -0.18, 0.56, 0.48], trung: [-0.27, -0.18, 0.62, 0.48],
    tac: [-0.28, -0.5, 0.62, 1.07], da: [-0.38, -0.155, 0.86, 0.42], bong: [-0.34, -0.34, 0.72, 0.74],
    guong: [-0.6, -0.12, 1.32, 0.39],
    // roadside: awning beam from its centre, its post from the top, signs from the ground
    xa: [-1, -0.32, 2.16, 0.72], cot: [-0.12, -3.2, 0.26, 3.2],
    bien: [-0.45, -0.05, 0.94, 2.12], dich: [-0.4, -0.05, 2.2, 3.3],
    // the end of a road: the place from the left end of its front, the receivers from their feet
    taphoa: [-0.1, -0.03, 4.8, 3.75], nhatro: [-0.1, -0.03, 4.8, 4.75],
    chungcu: [-0.1, -0.03, 4.8, 5.3], congtrinh: [-0.1, -0.03, 4.8, 4.75],
    // the traffic police officer, from the feet
    canhsat: [-0.68, -0.05, 1.36, 2.1],
    // the family at home, from the feet: wife, husband, baby, school child, dog and cat
    vo: [-0.4, -0.05, 0.8, 1.75], chong: [-0.4, -0.05, 0.8, 1.87], be: [-0.35, -0.05, 0.7, 0.75], hocsinh: [-0.35, -0.05, 0.7, 1.3],
    cho: [-0.4, -0.05, 0.8, 0.77], meo: [-0.38, -0.05, 0.76, 0.57],
    // these two kinds repeat sideways: the road surface and what stands behind it
    duong: [0, -2.4, 6, 2.4],
    pho: [0, 0, 10.8, 7.5], hem: [0, 0, 10.8, 7.5], dong: [0, 0, 10.8, 5.6],
  };

  for (const id of Object.keys(Receivers.RECEIVERS)) for (const mood of Receivers.MOODS) BOX[id + mood] = [-0.68, -0.05, 1.36, 2.1];

  // The rider is drawn over the picture of the vehicle, in layers: see drawRider. Nobody is seen behind the dark windows of the trucks.
  // from: where the pictures of body and shoes start, from the chassis. head: how far the head is from its place on the motorbike.
  const RIDERS = { xemay: { from: [-0.22, -0.5], head: [0, 0] }, bagac: { from: [0.03, -0.49], head: [0.25, 0.01] } };
  const HEAD = [-0.1, 0.7, 0.5, 0.5]; // the head and what is worn on it, the same pictures on every vehicle
  for (const who of Shop.RIDERS) for (const part of ['dau', 'mu']) BOX[who + part] = HEAD; // mu: the cap of everybody without a helmet
  for (const kind of ['hat', 'mask']) for (const id of Object.keys(Shop.CLOTHES[kind])) BOX[id] = HEAD;
  for (const [car, { from }] of Object.entries(RIDERS)) {
    for (const who of Shop.RIDERS) for (const outfit of Object.keys(Shop.CLOTHES.outfit)) BOX[who + car + outfit] = [...from, 0.92, 1.42];
    for (const shoes of Object.keys(Shop.CLOTHES.shoes)) BOX[car + shoes] = [...from, 0.5, 0.4];
  }

  // One per road, in the order of LEVELS. tint: what the road adds to the sky and the light of the part of the day.
  // verge: the strip at the feet of the street, from far to near.
  const PAVING = ['#8f7f6d', '#b3a28c', '#8a7c6c', '#5d524a'];
  const LOOKS = [
    { street: 'pho', tint: '#ffce96', verge: PAVING, tiles: true },
    { street: 'hem', tint: '#ffe0b4', verge: PAVING, tiles: true },
    { street: 'pho', tint: '#ff9a5a', verge: PAVING, tiles: true },
    { street: 'dong', tint: '#cfe6b0', verge: ['#7f9a45', '#6d8a3a', '#5c6f33', '#4a4a33'] },
  ];

  // The light of each part of the day. sky: from the top down to the street. haze: the colour of the light on the street behind the
  // road and how much of it. ground, edge: the same on the road itself and at the edges of the screen, which stay weak: the vehicle,
  // the goods, the signs and the holes are never dimmed.
  const LIGHT = {
    morning: { sky: ['#a9cfe6', '#ffe6cf'], haze: ['#ffe9d6', 0.24], ground: ['#ffd9b8', 0.07], edge: ['#5a3a3c', 0.3] },
    noon: { sky: ['#5fb0ea', '#dff2fb'], haze: ['#fffbe6', 0.08], ground: ['#fff6d8', 0.1], edge: ['#281414', 0.24] },
    afternoon: { sky: ['#7d86b8', '#ff9d5c'], haze: ['#ff7f35', 0.3], ground: ['#ff8a3c', 0.13], edge: ['#4a1c14', 0.45] },
    evening: { sky: ['#10163a', '#3d3f74'], haze: ['#141a42', 0.62], ground: ['#141a42', 0.36], edge: ['#0a0c24', 0.6] },
  };
  const OWN = 0.15; // how much of the tint of the road is in its sky and light: the part of the day decides
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const mix = (a, b, by) => rgb(a).map((c, i) => Math.round(c + (rgb(b)[i] - c) * by));
  // What a road looks like in a part of the day (Shop.PARTS), as colours for a canvas.
  function look(road, part) {
    const { tint, ...rest } = LOOKS[road % LOOKS.length], { sky, haze, ground, edge } = LIGHT[part], own = part === 'evening' ? OWN / 2 : OWN;
    const veil = ([color, much], by = 0) => `rgba(${mix(color, tint, by)},${much})`;
    return { ...rest, sky: sky.map((c) => `rgb(${mix(c, tint, own)})`), haze: veil(haze, own), ground: veil(ground), edge: [veil([edge[0], 0]), veil(edge)] };
  }

  const images = {};
  const url = (name) => `src/art/${name}.webp`;
  // The size of a picture that fills a box of w by h without being stretched.
  function fit(name, w, h) {
    const [, , bw, bh] = BOX[name], k = Math.min(w / bw, h / bh);
    return [Math.round(bw * k), Math.round(bh * k)];
  }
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
  // The player on a vehicle, at the origin of its chassis. look: Shop.look(). All layers at once or, while one is loading, none: then false.
  function drawRider(ctx, vehicle, { who, outfit, shoes, mask, hat }) {
    if (!RIDERS[vehicle] || !who) return true;
    const layers = [who + 'dau', who + vehicle + outfit, vehicle + shoes, ...(mask ? [mask] : []), hat || who + 'mu'];
    if (!layers.map(get).every(Boolean)) return false;
    for (const name of layers) {
      ctx.save();
      if (BOX[name] === HEAD) ctx.translate(...RIDERS[vehicle].head);
      draw(ctx, name);
      ctx.restore();
    }
    return true;
  }
  // The player at home without hat and mask, filling a canvas that has the size of the pose. The sheets are described in home.js.
  // Only what is worn now is loaded: there are too many to load all of them ahead.
  function drawPlayer(canvas, { who, outfit, shoes }, pose) {
    const image = get(who + pose + outfit);
    if (!image) return false;
    const { SHEET, POSES } = window.Home, { width, height } = canvas, g = canvas.getContext('2d');
    const h = POSES[pose].size[2], pair = SHEET.shoes.indexOf(shoes), metre = image.naturalHeight / (h + SHEET.feet * (SHEET.shoes.length - 1));
    // The strip `from` metres down the picture, drawn below the line `top` of the canvas: a whole pixel, so that no seam shows.
    const cut = (from, tall, top) => { g.clearRect(0, top, width, height - top); g.drawImage(image, 0, from * metre, image.naturalWidth, tall * metre, 0, top, width, height - top); };
    cut(0, h, 0);
    if (pair > 0) {
      const top = Math.ceil((1 - SHEET.feet / h) * height), tall = (1 - top / height) * h;
      cut(h + SHEET.feet * pair - tall, tall, top);
    }
    return true;
  }
  // The bed with the player in it, filling a canvas of the size of the bed.
  function drawAsleep(canvas, { who, outfit }, bed) {
    const image = get(`${who}nam${bed}`), { outfits } = window.Home.SHEET;
    if (!image) return false;
    const tall = image.naturalHeight / outfits.length;
    canvas.getContext('2d').drawImage(image, 0, outfits.indexOf(outfit) * tall, image.naturalWidth, tall, 0, 0, canvas.width, canvas.height);
    return true;
  }
  // What the first road did not ask for, and the homes: those stand on a panel, not in the world, so they have no box.
  addEventListener('load', () => [...Object.keys(BOX), ...Object.keys(Shop.HOMES)].forEach(get));

  window.Art = { BOX, look, url, fit, get, draw, drawRider, drawPlayer, drawAsleep };
})();
