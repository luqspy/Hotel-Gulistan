import type { StaticImageData } from "next/image";
import lime from "@/assets/photos/room-lime.jpg";
import limeBath from "@/assets/photos/room-lime-bath.jpg";
import limeKitchen from "@/assets/photos/room-lime-kitchen.jpg";
import mint from "@/assets/photos/room-mint.jpg";
import mintBath from "@/assets/photos/room-mint-bath.jpg";
import violet from "@/assets/photos/room-violet.jpg";
import violetBath from "@/assets/photos/room-violet-bath.jpg";

type Photo = { photo: StaticImageData; alt: string };
type RoomContent = Photo & { more: Photo[]; description: string; features: string[] };

/** Words and pictures for each room type. Price, count and guest limit live in the database. */
export const roomContent: Record<string, RoomContent> = {
  "deluxe-balcony": {
    photo: lime,
    alt: "Lime green room with a carved wooden bed and glazed balcony doors",
    more: [
      { photo: limeKitchen, alt: "The room's mini kitchen, with a sink and a long black counter" },
      { photo: limeBath, alt: "The room's bathroom, with a shower, washbasin and water heater" },
    ],
    description: "A balcony to yourself, your own mini kitchen, and breakfast in the price.",
    features: ["Private balcony", "Mini kitchen", "Breakfast included", "Attached bathroom"],
  },
  "heritage-comfort": {
    photo: violet,
    alt: "Violet room with an arched window looking onto greenery",
    more: [{ photo: violetBath, alt: "The room's bathroom, with patterned tiles and a water heater" }],
    description: "A first-floor room, up and away from the lane.",
    features: ["First floor", "Double bed", "Attached bathroom"],
  },
  "heritage-standard": {
    photo: mint,
    alt: "Pale green room with blue trim, a double bed and an arched window",
    more: [{ photo: mintBath, alt: "The room's bathroom, with a blue washbasin, shower and window" }],
    description: "The simple, good-value choice when you plan to be out all day.",
    features: ["Ground floor", "Double bed", "Attached bathroom"],
  },
};
