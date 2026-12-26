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
  directions: "https://www.google.com/maps/dir/?api=1&destination=34.0806046%2C74.8345451",
  position: { lat: 34.0806046, lng: 74.8345451 },
  latestArrival: "midnight",
  checkOutBy: "12 noon",
  timeZone: "Asia/Kolkata",
} as const;

type Business = { legalName?: string; email?: string; gstin?: string; grievanceOfficer?: { name: string; title: string; phone: string; email: string }; websiteContact?: { name: string; title: string; email: string } };
/**
 * Shown on the policy pages once filled in. India's Consumer Protection (E-Commerce) Rules, 2020 ask for the legal
 * name, an email address and a named grievance officer who confirms complaints within 48 hours and settles them in a month.
 */
export const business: Business = {
  legalName: "Hotel Gulistan",
  email: "affikifi@gmail.com",
  gstin: "available on request",
  // No separate number was given, so complaints go to the reception line.
  grievanceOfficer: { name: "Tasaduq Hussain Suhaff", title: "Owner", phone: hotel.phones[0].label, email: "affikifi@gmail.com" },
  websiteContact: { name: "Numaan Hussain Suhaff", title: "Technical manager", email: "numaanhussain121@gmail.com" },
};

/** Children younger than this can stay on top of a room's adults. */
export const CHILD_UNDER = 13;

/** Rooms in one online booking. Bigger groups call, so one visitor can't hold the whole hotel. */
export const MAX_ROOMS = 6;

/** A guest who books online gets a coupon for this much off, to use within this many days of leaving. */
export const NEXT_STAY = { percent: 15, days: 365 };

export const HOLD_MINUTES = 15;
export const MAX_NIGHTS = 30;
export const MAX_DAYS_AHEAD = 365;

export const links = [
  { href: "/rooms", label: "Rooms" },
  { href: "/#house", label: "The house" },
  { href: "/#dal-lake", label: "Dal Lake" },
  { href: "/#find-us", label: "Find us" },
];

/** Colours for emails and PDFs, which can't use the website's stylesheet. */
export const brand = { ink: "#23211e", accent: "#d3ad6c", button: "#a8471d", muted: "#686257", line: "#ddd4c4", page: "#f3eee4" };
