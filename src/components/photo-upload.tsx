"use client";

import { useState } from "react";
import { addPhoto } from "@/app/staff/actions";

const LONGEST = 2000;

/** Phone photos can be 10 MB, more than the site accepts, so the browser makes them smaller first. */
async function smaller(file: File) {
  try {
    const picture = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, LONGEST / Math.max(picture.width, picture.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(picture.width * scale);
    canvas.height = Math.round(picture.height * scale);
    canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
    return (await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/jpeg", 0.88))) ?? file;
  } catch {
    return file; // The server says so if it can't read it either.
  }
}

export function PhotoUpload({ typeId, name }: { typeId: string; name: string }) {
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState<{ error?: string; done?: string }>({});

  async function upload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const files = values.getAll("photo").filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) return setNote({ error: "Choose a photo." });
    setNote({});
    let added = 0;
    let error = "";
    for (const file of files) {
      setBusy(`Adding ${added + 1} of ${files.length}…`);
      const photo = await smaller(file);
      if (photo.size > 3_900_000) { error = `${file.name} is too large. Save it as a JPG under 4 MB and try again.`; break; }
      const one = new FormData();
      one.set("id", typeId);
      one.set("alt", String(values.get("alt")));
      one.set("photo", photo, "photo.jpg");
      const result = await addPhoto({}, one).catch(() => ({ error: "The photo didn't upload. Check your connection and try again." }));
      if (result.error) { error = result.error; break; }
      added++;
    }
    setBusy("");
    const done = added ? `${added === 1 ? "1 photo" : `${added} photos`} added.` : "";
    setNote(error ? { error: `${done} ${error}`.trim() } : { done });
    if (!error) form.reset();
  }

  return (
    <form onSubmit={upload} className="mt-4 grid max-w-3xl items-end gap-4 sm:grid-cols-2">
      <label className="font-semibold">Add photos<input className="field mt-1 font-normal" type="file" name="photo" accept="image/jpeg,image/png,image/webp" multiple required /></label>
      <label className="font-semibold">What they show<input className="field mt-1 font-normal" name="alt" minLength={3} maxLength={200} placeholder={`${name} room with a double bed`} required /></label>
      <div className="sm:col-span-2">
        <button className="btn" disabled={busy !== ""}>{busy || "Upload"}</button>
        <p role="status" className={`mt-2 font-semibold ${note.error ? "text-danger" : "text-leaf"}`}>{note.error ?? note.done}</p>
      </div>
    </form>
  );
}
