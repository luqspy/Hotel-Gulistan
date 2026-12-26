import { eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/db";
import { photos } from "@/db/schema";

/** A room photo uploaded by staff. A changed photo gets a new id, so browsers can keep this one for good. */
export async function GET(_: Request, { params }: RouteContext<"/photos/[id]">) {
  const id = z.uuid().safeParse((await params).id);
  const [photo] = id.success ? await (await getDb()).select({ data: photos.data }).from(photos).where(eq(photos.id, id.data)) : [];
  if (!photo) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(photo.data), { headers: { "Content-Type": "image/webp", "Cache-Control": "public, max-age=31536000, immutable" } });
}
