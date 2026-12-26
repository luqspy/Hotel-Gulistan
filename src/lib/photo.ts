import sharp from "sharp";

/**
 * A photo made ready for the web, or null if it isn't one. Drawing it again also removes everything else in the file,
 * such as where it was taken. The size limits stop a small file that unpacks into a huge picture.
 */
export async function webPhoto(file: Buffer) {
  try {
    const { data, info } = await sharp(file, { limitInputPixels: 60_000_000, failOn: "error" }).rotate()
      .resize({ width: 2000, height: 2000, fit: "inside", withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
    return { data, width: info.width, height: info.height };
  } catch {
    return null;
  }
}
