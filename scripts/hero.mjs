// Prepares the layers for the home page's Sunset Scroll: the sky and the house are separated so the
// sun can set between them, and each gets a golden-hour and a dusk version. Run with: npm run photos
import sharp from "sharp";

const OUT = "src/assets/hero";
const WIDTH = 2200;

// Left edge cropped to leave out the person at the gate; bottom cropped to leave out the road wall.
const { data: upright, info } = await sharp("photos-original/hotel-exterior-1.jpg").rotate().toBuffer({ resolveWithObject: true });
const part = { left: Math.round(info.width * 0.105), top: 0, width: Math.floor(info.width * 0.895), height: Math.floor(info.height * 0.76) };
const photo = await sharp(upright).extract(part).resize({ width: WIDTH }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const { width: w, height: h } = photo.info;
const px = photo.data;
const n = w * h;

// Sky: bright, not yellow or green, and reachable from the top edge without crossing the house.
// The white roof trim is as bright as the cloud, so the two gables are marked by hand (fractions of the photo).
const gables = [[0.536, 0.572], [0.646, 0.353], [0.656, 0.353], [0.733, 0.507], [0.795, 0.386], [0.805, 0.386], [0.892, 0.572]];
const inGables = (i) => {
  const x = (i % w) / w, y = Math.floor(i / w) / h;
  for (let k = 1; k < gables.length; k++) {
    const [x0, y0] = gables[k - 1], [x1, y1] = gables[k];
    if (x >= x0 && x < x1) return y > y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return false;
};
const isSky = (i) => {
  if (inGables(i)) return false;
  const r = px[i * 3], g = px[i * 3 + 1], b = px[i * 3 + 2];
  return b > 88 && b >= r - 14 && b >= g - 12 && r + g + b > 285;
};
const sky = new Uint8Array(n);
const queue = [];
for (let x = 0; x < w; x++) if (isSky(x)) { sky[x] = 1; queue.push(x); }
while (queue.length) {
  const i = queue.pop(), x = i % w;
  for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
    if (j >= 0 && j < n && !sky[j] && Math.floor(j / w) < h * 0.62 && isSky(j)) { sky[j] = 1; queue.push(j); }
  }
}
// Gaps between leaves are sky too, though nothing connects them to the rest.
for (let i = 0; i < Math.floor(h * 0.24) * w; i++) if (!sky[i] && isSky(i) && i % w < w * 0.12) sky[i] = 1;
// Small islands in the sky are bits of cloud, not house. Leaves on the left and the roofs are left alone.
const seen = new Uint8Array(sky);
for (let start = 0; start < n; start++) {
  if (seen[start]) continue;
  const island = [start];
  seen[start] = 1;
  for (let q = 0; q < island.length; q++) {
    const i = island[q], x = i % w;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) if (j >= 0 && j < n && !seen[j]) { seen[j] = 1; island.push(j); }
  }
  if (island.length < 20000 && start % w > w * 0.17) for (const i of island) sky[i] = 1;
}

const mix = (a, b, t) => a + (b - a) * t;
const gray = (data) => sharp(Buffer.from(data), { raw: { width: w, height: h, channels: 1 } });
const alpha = await gray(sky.map((s) => (s ? 0 : 255))).blur(0.9).extractChannel(0).raw().toBuffer();

// Continue the sky down behind the house, so nothing shows when the two layers move apart.
// Take colours only from well inside the sky, or the roofline leaves an outline.
const near = await gray(sky.map((s) => (s ? 0 : 255))).blur(5).extractChannel(0).raw().toBuffer();
const clear = (i) => sky[i] && near[i] < 12;
const only = Buffer.alloc(n * 3);
for (let i = 0; i < n; i++) if (clear(i)) px.copy(only, i * 3, i * 3, i * 3 + 3);
const soft = await sharp(only, { raw: { width: w, height: h, channels: 3 } }).blur(70).raw().toBuffer();
const weight = await gray(sky.map((_, i) => (clear(i) ? 255 : 0))).blur(70).extractChannel(0).raw().toBuffer();
const filled = Buffer.alloc(n * 3);
for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) {
  const a = Math.min(1, near[i] / 24);
  const trust = Math.max(0, Math.min(1, (weight[i] - 6) / 60));
  const behind = mix([226, 216, 200][c], weight[i] ? Math.min(255, (soft[i * 3 + c] * 255) / weight[i]) : 0, trust);
  filled[i * 3 + c] = px[i * 3 + c] * (1 - a) + behind * a;
}

const clamp = (v) => Math.max(0, Math.min(255, v));
function grade(source, fn) {
  const out = Buffer.alloc(n * 3);
  for (let i = 0; i < n; i++) {
    const k = i * 3, y = Math.floor(i / w) / h, l = (source[k] * 0.3 + source[k + 1] * 0.59 + source[k + 2] * 0.11) / 255;
    const [r, g, b] = fn(source[k], source[k + 1], source[k + 2], l, y);
    out[k] = clamp(r); out[k + 1] = clamp(g); out[k + 2] = clamp(b);
  }
  return out;
}
/** Colour of the sunset at each height, from the top of the sky to the horizon. */
const ramp = (y, stops) => {
  const at = Math.min(y / 0.62, 1) * (stops.length - 1), i = Math.min(Math.floor(at), stops.length - 2);
  return stops[i].map((c, k) => mix(c, stops[i + 1][k], at - i));
};

const skyGold = grade(filled, (r, g, b, l, y) => {
  const [R, G, B] = ramp(y, [[214, 205, 190], [246, 222, 180], [255, 214, 150]]);
  const t = 0.3 + 0.3 * Math.min(y / 0.62, 1);
  return [mix(r * 1.04, R * (0.55 + l * 0.6), t), mix(g, G * (0.55 + l * 0.6), t), mix(b * 0.93, B * (0.55 + l * 0.6), t)];
});
const skyDusk = grade(filled, (r, g, b, l, y) => {
  const [R, G, B] = ramp(y, [[70, 54, 62], [156, 82, 58], [232, 126, 60]]);
  const shade = 0.42 + l * 0.85;
  return [R * shade, G * shade, B * shade];
});
const houseGold = grade(px, (r, g, b, l) => [r * 1.06 + 5 * l, g * 1.0, b * 0.84]);
const houseDusk = grade(px, (r, g, b, l) => {
  const s = 0.36;
  return [mix(l * 255, r, 0.6) * s * 1.12, mix(l * 255, g, 0.6) * s * 0.8, mix(l * 255, b, 0.6) * s * 0.72];
});

// Joined first, because sharp resizes before it joins channels.
const cut = async (data) => sharp(await rgb(data).joinChannel(alpha, { raw: { width: w, height: h, channels: 1 } }).png({ compressionLevel: 1 }).toBuffer());
const rgb = (data) => sharp(data, { raw: { width: w, height: h, channels: 3 } });
await Promise.all([
  rgb(skyGold).resize(1600).jpeg({ quality: 80, mozjpeg: true }).toFile(`${OUT}/sky-gold.jpg`),
  rgb(skyDusk).resize(1400).jpeg({ quality: 78, mozjpeg: true }).toFile(`${OUT}/sky-dusk.jpg`),
  (await cut(houseGold)).webp({ quality: 80, alphaQuality: 90 }).toFile(`${OUT}/house-gold.webp`),
  (await cut(houseDusk)).resize(1600).webp({ quality: 74, alphaQuality: 90 }).toFile(`${OUT}/house-dusk.webp`),
  sharp("photos-original/dal-lake-night.jpg").rotate().resize({ width: 2400 }).jpeg({ quality: 76, mozjpeg: true }).toFile(`${OUT}/lake-night.jpg`),
]);
console.log("5 hero layers written");
