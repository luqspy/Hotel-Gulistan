import type { StaticImageData } from "next/image";
import cream from "@/assets/photos/room-cream.jpg";
import lilac from "@/assets/photos/room-lilac.jpg";
import lime from "@/assets/photos/room-lime.jpg";
import limeBath from "@/assets/photos/room-lime-bath.jpg";
import limeKitchen from "@/assets/photos/room-lime-kitchen.jpg";
import mint from "@/assets/photos/room-mint.jpg";
import mintBath from "@/assets/photos/room-mint-bath.jpg";
import peach from "@/assets/photos/room-peach.jpg";
import violet from "@/assets/photos/room-violet.jpg";
import violetBath from "@/assets/photos/room-violet-bath.jpg";
import white from "@/assets/photos/room-white.jpg";

type Photo = { photo: StaticImageData; alt: string };

/** Staff choose one of these for each room. The first photo is the main one. */
const photoSets: Record<string, { label: string; photos: [Photo, ...Photo[]] }> = {
  lime: {
    label: "Lime room, with kitchen and bathroom",
    photos: [
      { photo: lime, alt: "Lime green room with a carved wooden bed and glazed balcony doors" },
      { photo: limeKitchen, alt: "The room's mini kitchen, with a sink and a long black counter" },
      { photo: limeBath, alt: "The room's bathroom, with a shower, washbasin and water heater" },
    ],
  },
  violet: {
    label: "Violet room, with bathroom",
    photos: [
      { photo: violet, alt: "Violet room with an arched window looking onto greenery" },
      { photo: violetBath, alt: "The room's bathroom, with patterned tiles and a water heater" },
    ],
  },
  mint: {
    label: "Pale green room, with bathroom",
    photos: [
      { photo: mint, alt: "Pale green room with blue trim, a double bed and an arched window" },
      { photo: mintBath, alt: "The room's bathroom, with a blue washbasin, shower and window" },
    ],
  },
  peach: { label: "Peach room", photos: [{ photo: peach, alt: "Peach-coloured room with a wooden bed and tall window" }] },
  lilac: { label: "Lilac room", photos: [{ photo: lilac, alt: "Lilac room with a bed beside a wide window" }] },
  white: { label: "White and green room", photos: [{ photo: white, alt: "White room with green trim, a green carpet and a wooden bed" }] },
  cream: { label: "Cream room", photos: [{ photo: cream, alt: "Cream room with blue trim and two beds" }] },
};

export const photoChoices = Object.entries(photoSets).map(([key, { label }]) => ({ key, label }));

export const photosOf = (room: { photoSet: string | null }): Photo[] =>
  room.photoSet && Object.hasOwn(photoSets, room.photoSet) ? photoSets[room.photoSet].photos : [];
