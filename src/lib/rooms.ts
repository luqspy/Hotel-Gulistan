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
import r1D from "@/assets/rooms/1_d.jpg";
import r1DB from "@/assets/rooms/1_d_b.jpg";
import r1Deluxe from "@/assets/rooms/1_deluxe.jpg";
import r1DeluxeB from "@/assets/rooms/1_deluxe_b.jpg";
import r1DeluxeK from "@/assets/rooms/1_deluxe_k.jpg";
import r1Fsuite from "@/assets/rooms/1_fsuite.jpg";
import r1FsuiteB from "@/assets/rooms/1_fsuite_b.jpg";
import r1Sr from "@/assets/rooms/1_sr.jpg";
import r1SrB from "@/assets/rooms/1_sr_b.jpg";
import r1SrK from "@/assets/rooms/1_sr_k.jpg";
import r1Tb from "@/assets/rooms/1_tb.jpg";
import r1TbB from "@/assets/rooms/1_tb_b.jpg";
import r1TbPhoto2 from "@/assets/rooms/1_tb_photo_2.jpg";
import r2Deluxe from "@/assets/rooms/2_deluxe.jpg";
import r2DeluxeB from "@/assets/rooms/2_deluxe_b.jpg";
import r2Fsuite from "@/assets/rooms/2_fsuite.jpg";
import r2FsuiteB from "@/assets/rooms/2_fsuite_b.jpg";
import r2Sr from "@/assets/rooms/2_sr.jpg";
import r3Deluxe from "@/assets/rooms/3_deluxe.jpg";
import r3DeluxeB from "@/assets/rooms/3_deluxe_b.jpg";
import r4Deluxe from "@/assets/rooms/4_deluxe.jpg";
import r4DeluxeB from "@/assets/rooms/4_deluxe_b.jpg";

type Photo = { photo: StaticImageData; alt: string };

/** Staff choose one of these for each room. The first photo is the main one. */
const photoSets: Record<string, { label: string; photos: [Photo, ...Photo[]] }> = {
  "sr-1": {
    label: "SR-1, standard",
    photos: [
      { photo: r1Sr, alt: "White room with green trim, a green carpet, a wooden bed and a wall-mounted TV" },
      { photo: r1SrB, alt: "The room's bathroom, with grey patterned tiles, a washbasin and a water heater" },
      { photo: r1SrK, alt: "The room's small kitchen, with a sink, a worktop and wall cupboards" },
    ],
  },
  "sr-2": {
    label: "SR-2, standard",
    photos: [
      { photo: r2Sr, alt: "Lilac room with a carved wooden bed beside a wide window" },
    ],
  },
  "d-1": {
    label: "D-1, double",
    photos: [
      { photo: r1D, alt: "Pale green room with blue trim, a double bed and an arched window" },
      { photo: r1DB, alt: "The room's bathroom, with a blue washbasin, a shower, a window and a water heater" },
    ],
  },
  "fsuite-1": {
    label: "FSUITE-1, family suite",
    photos: [
      { photo: r1Fsuite, alt: "Large cream room with purple trim, a wooden bed and a tall wardrobe" },
      { photo: r1FsuiteB, alt: "The room's bathroom, with stone-effect tiles, a washbasin and a water heater" },
    ],
  },
  "fsuite-2": {
    label: "FSUITE-2, family suite",
    photos: [
      { photo: r2Fsuite, alt: "White room with green trim, a wooden bed, two chairs, a low table and a wall-mounted TV" },
      { photo: r2FsuiteB, alt: "The room's bathroom, with diamond-patterned tiles, a green washbasin and a window" },
    ],
  },
  "tb-1": {
    label: "TB-1, twin bed",
    photos: [
      { photo: r1Tb, alt: "Cream room with two beds, a dark wardrobe and an arched window" },
      { photo: r1TbPhoto2, alt: "The entrance to the room, looking past both beds to the window" },
      { photo: r1TbB, alt: "The room's bathroom, with a shower, a washbasin and a water heater" },
    ],
  },
  "deluxe-1": {
    label: "DELUXE-1, deluxe",
    photos: [
      { photo: r1Deluxe, alt: "Lime green room with a carved wooden bed and glazed double doors" },
      { photo: r1DeluxeK, alt: "The room's kitchen, with a sink and a long black counter" },
      { photo: r1DeluxeB, alt: "The room's bathroom, with dark blue and white tiles, a shower and a water heater" },
    ],
  },
  "deluxe-2": {
    label: "DELUXE-2, deluxe",
    photos: [
      { photo: r2Deluxe, alt: "Apricot room with a carved wooden bed and a wide window" },
      { photo: r2DeluxeB, alt: "The room's bathroom, with teal tiles, a washbasin, a window and a water heater" },
    ],
  },
  "deluxe-3": {
    label: "DELUXE-3, deluxe",
    photos: [
      { photo: r3Deluxe, alt: "Lilac room with a carved wooden bed, a wall-mounted TV and an arched doorway" },
      { photo: r3DeluxeB, alt: "The room's bathroom, with a shower, a washbasin, a window and a water heater" },
    ],
  },
  "deluxe-4": {
    label: "DELUXE-4, deluxe",
    photos: [
      { photo: r4Deluxe, alt: "Apricot room with a carved wooden bed, a wall-mounted TV and an arched doorway" },
      { photo: r4DeluxeB, alt: "The room's bathroom, with stone-effect tiles, a washbasin and a water heater" },
    ],
  },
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
