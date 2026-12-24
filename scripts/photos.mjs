// Makes web-sized copies of the photos the site uses. Re-encoding also strips
// the camera's metadata, including GPS position. Run with: npm run photos
import { mkdir, readdir } from "node:fs/promises";
import sharp from "sharp";

// crop: left, top, width, height as fractions of the upright photo.
const photos = {
  "facade": { from: "hotel-exterior-1", size: 2600 },
  "entrance": { from: "lobby-1" },
  "garden": { from: "hotel-exterior-4", crop: [0, 0.2, 0.56, 0.8] },
  "sign": { from: "hotel-exterior-5" },
  "lane": { from: "hotel-exterior-2" },
  "lounge": { from: "20260830_171711" },
  "room-lime": { from: "20260830_170508" },
  "room-lime-kitchen": { from: "20260830_170433" },
  "room-lime-bath": { from: "20260830_170452" },
  "room-violet": { from: "20260830_171013" },
  "room-violet-bath": { from: "20260830_171024" },
  "room-mint": { from: "20260830_170231" },
  "room-mint-bath": { from: "20260830_170237", crop: [0.12, 0.1, 0.88, 0.8] },
  "room-lilac": { from: "20260830_171253" },
  "room-white": { from: "20260830_171203" },
  "room-peach": { from: "20260830_171345" },
  "room-cream": { from: "20260830_170254" },
};

await Promise.all(
  Object.entries(photos).map(async ([name, { from, crop, size = 2000 }]) => {
    const { data, info } = await sharp(`photos-original/${from}.jpg`).rotate().toBuffer({ resolveWithObject: true });
    let image = sharp(data);
    if (crop) {
      const [left, top, width, height] = crop;
      image = image.extract({
        left: Math.round(left * info.width), top: Math.round(top * info.height),
        width: Math.floor(width * info.width), height: Math.floor(height * info.height),
      });
    }
    await image
      .resize({ width: size, height: size, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 78, mozjpeg: true })
      .toFile(`src/assets/photos/${name}.jpg`);
  }),
);
console.log(`${Object.keys(photos).length} photos written`);

// The room photos, named SERIAL_TYPE or SERIAL_TYPE_COMPONENT (K kitchen, B bathroom).
// blur: the corners of a mirror area that shows the photographer, as fractions of the photo.
const blur = { "1_DELUXE_B": [[0.221, 0.318], [0.322, 0.304], [0.352, 0.532], [0.285, 0.557]] };
await mkdir("src/assets/rooms", { recursive: true });
const rooms = (await readdir("Room").catch(() => [])).filter((f) => f.endsWith(".jpg"));
await Promise.all(rooms.map(async (file) => {
  const { data: photo, info } = await sharp(`Room/${file}`).rotate().toBuffer({ resolveWithObject: true });
  let data = photo;
  const area = blur[file.replace(".jpg", "")];
  if (area) {
    const points = area.map(([x, y]) => `${x * info.width},${y * info.height}`).join(" ");
    const mask = Buffer.from(`<svg width="${info.width}" height="${info.height}"><filter id="f"><feGaussianBlur stdDeviation="2"/></filter><polygon points="${points}" filter="url(#f)"/></svg>`);
    const patch = await sharp(data).blur(24).ensureAlpha().composite([{ input: mask, blend: "dest-in" }]).png().toBuffer();
    data = await sharp(data).composite([{ input: patch }]).toBuffer();
  }
  await sharp(data).resize({ width: 1600, height: 1600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 78, mozjpeg: true }).toFile(`src/assets/rooms/${file.toLowerCase()}`);
}));
console.log(`${rooms.length} room photos written`);

await sharp("photos-original/hotel-exterior-1.jpg")
  .rotate()
  .resize(1200, 630, { fit: "cover", position: "top" })
  .jpeg({ quality: 80, mozjpeg: true })
  .toFile("src/app/opengraph-image.jpg");
