export const hotel = {
  name: "Hotel Gulistan",
  tagline: "Home away from home",
  street: "Old Gagribal Road, Buchwara",
  area: "Dalgate, Srinagar",
  region: "Jammu & Kashmir, India",
  phones: [
    { label: "+91 91496 07489", href: "tel:+919149607489" },
    { label: "+91 95963 06053", href: "tel:+919596306053" },
  ],
  whatsapp: "https://wa.me/919149607489",
  maps: "https://maps.app.goo.gl/f7GTjCe7iBPqEWm98",
  latestArrival: "11 PM",
  timeZone: "Asia/Kolkata",
} as const;

export const HOLD_MINUTES = 15;
export const MAX_NIGHTS = 30;
export const MAX_DAYS_AHEAD = 365;

export const links = [
  { href: "/#rooms", label: "Rooms" },
  { href: "/#house", label: "The house" },
  { href: "/#good-to-know", label: "Good to know" },
  { href: "/#find-us", label: "Find us" },
];

/** Colours for emails and PDFs, which can't use the website's stylesheet. */
export const brand = { ink: "#1f1b5c", accent: "#ffe08a", button: "#b01e30", muted: "#565380", line: "#dbe6ed", page: "#eef5f9" };
