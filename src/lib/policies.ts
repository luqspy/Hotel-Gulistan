import { CONSENT_DAYS } from "./consent";
import { business, CHILD_UNDER, HOLD_MINUTES, hotel, MAX_DAYS_AHEAD, MAX_NIGHTS, MAX_ROOMS, NEXT_STAY } from "./hotel";
import { ADVANCE_PERCENT } from "./pricing";
import { refundRule } from "./refunds";
import { robotCheckOn } from "./robot-check";

/** A paragraph, or a list. */
export type Part = string | string[];
export type Policy = { title: string; summary: string; sections: [heading: string, ...parts: Part[]][] };

export const UPDATED = "26 December 2026";

const phones = hotel.phones.map((p) => p.label).join(" or ");
const mapOn = Boolean(process.env.NEXT_PUBLIC_GOOGLE_MAPS_KEY);
const { grievanceOfficer: officer, websiteContact } = business;

const complaints: Policy["sections"][number] = officer
  ? ["Complaints", `Contact our grievance officer: ${officer.name}, ${officer.title}, ${officer.phone}, ${officer.email}.`, "We confirm that we have your complaint within 48 hours and settle it within one month of receiving it.", ...(websiteContact ? [`For a problem with the website itself, you can also write to ${websiteContact.name}, ${websiteContact.title}, ${websiteContact.email}.`] : [])]
  : ["Complaints", `Call reception on ${phones}. If it is about a booking, have your booking reference ready.`];

// These describe what the website really does. If you change how it collects, keeps or shares anything, change them too.
// The hotel's owner should confirm them before launch.
export const policies: Record<string, Policy> = {
  privacy: {
    title: "Privacy policy",
    summary: "What we know about you, why, and what you can ask us to do with it.",
    sections: [
      ["What we collect",
        "When you book, online or through reception:",
        ["Your name, phone number and email address", "Your rooms, dates, number of adults and children, extra bedding and any coupon", "Anything you write in the note", "What you paid, when, how, and the payment's reference number", "Copies of the emails we send you about the booking"],
        "If you start a booking and don't pay, we still have the details you entered.",
        "When you sign in to My bookings, we email you a code. We keep a scrambled form of it until it is used or replaced, or until we next clear out old codes.",
        "To stop misuse, we count sign-in, booking and coupon attempts by internet address, and sign-in attempts by email address too. We clear these counts once their time limit, a day at most, has passed and someone next uses those parts of the site."],
      ["Why we use it", "To take and manage your booking, take payment, give refunds, send your confirmation and receipts, contact you about your stay, keep accounts, and protect the site from misuse. We don't sell your details or use them for advertising."],
      ["Who else handles it",
        ["Razorpay takes online payments. Card and bank details go straight to Razorpay and never reach us.", "Resend delivers our emails.", "The companies that host our website and database store information for us.", ...(robotCheckOn() ? ["Cloudflare checks on our booking page that you are a person and not a program. It receives your internet address and technical details about your browser, not what you type in the form."] : []), ...(mapOn ? ["Google shows the map on our home page, only if you allow it."] : [])],
        "Some of these companies may handle information outside India. We may also have to share information when the law requires it."],
      ["How long we keep it", "We keep booking and payment records permanently, for our accounts and our legal duties. They are never deleted automatically, so ask us if you want yours removed. We may have to keep some records by law, and will tell you if so."],
      ["How we protect it", "Staff sign in with their own accounts and see what their job needs. Passwords and sign-in codes are stored only in scrambled form. No website can promise perfect security."],
      ["Your choices", `You can ask to see, correct or delete your details, or withdraw permission you gave us. Call reception on ${phones}. We may check who you are first, so that nobody else gets your details.`, "If you aren't happy with our answer, you can complain to the Data Protection Board of India where the law allows."],
      ["Cookies and AI", "Our cookie policy lists every cookie we set. Our page on AI says where AI is and isn't used."],
      complaints,
    ],
  },
  terms: {
    title: "Terms and conditions",
    summary: "The terms for using this website and booking with us.",
    sections: [
      ["Who we are", `${business.legalName && business.legalName !== hotel.name ? `This website is run by ${business.legalName} for ${hotel.name}` : `This is the website of ${hotel.name}`}, ${hotel.street}, ${hotel.area}, ${hotel.region}. Phone ${phones}.${business.email ? ` Email ${business.email}.` : ""}${business.gstin ? ` GSTIN ${business.gstin}.` : ""}`],
      ["What you agree to", "When you book, you agree to these terms, our booking policy and our cancellation and refund policy. Please give correct details, so we can reach you and find your booking."],
      ["Using the website", "Please don't try to get into other people's bookings or the staff pages, interfere with payments, or overload the site."],
      ["Information on the site", "We try to keep descriptions, photos and prices right. If something important to your booking turns out to be wrong, call us and we'll help put it right."],
      ["Other websites", "Some links go to other companies, such as Google Maps and WhatsApp. Their own terms apply there."],
      ["Your legal rights", "Nothing here takes away rights you have under Indian law, including consumer protection law."],
      complaints,
    ],
  },
  booking: {
    title: "Booking policy",
    summary: "How prices, payments and confirmations work.",
    sections: [
      ["Prices", "Prices are in Indian rupees for the whole stay and include taxes. You see the full amount before you pay."],
      ["Book now or reserve now", ["Book now: pay the full amount today.", `Reserve now: pay ${ADVANCE_PERCENT}% of the total today, after any coupon, and the rest online from your booking page, or in cash at the hotel on the day you arrive.`]],
      ["Paying", "Payments on this website go through Razorpay, by UPI, card or netbanking. We don't see or keep your card details, and we don't set up repeat payments."],
      ["When a booking is confirmed", `We hold your rooms for ${HOLD_MINUTES} minutes while you pay. The booking is confirmed once your payment or advance has been checked and you see a booking reference marked as booked or reserved. We email your confirmation too.`],
      ["Dates", `Online, you can book up to ${MAX_NIGHTS} nights at a time and up to ${MAX_DAYS_AHEAD} days ahead. For anything longer, call reception.`],
      ["Your rooms", `You book a type of room, and we choose the room itself. One booking can hold up to ${MAX_ROOMS} rooms for the same dates. For more, call reception.`, `Each type shows how many adults it sleeps, and how many children under ${CHILD_UNDER} can stay with them. Some types can take one more person with extra bedding.`],
      ["Extra bedding", "Optional. You choose it for each room that allows it, and pay for each night at the price shown when you book."],
      ["Dining Hall", "The Dining Hall is booked separately, by the day, with or without rooms. One booking has it for one day, and nobody else can book it that day. If you book it without a room, that day is your check-in day for cancellations. Food isn't included, unless reception agrees it with you."],
      ["Coupons", "Use one coupon for each booking. A coupon can have an end date, a lowest price or a limit on how often it is used.", `When you pay for a booking made on this website, we give you a coupon for ${NEXT_STAY.percent}% off a later booking. Only you can use it, with the same email address, once, on a booking made within ${NEXT_STAY.days} days of leaving. It stops working if the booking it came with is cancelled.`],
      ["Arriving and leaving", `Please arrive before ${hotel.latestArrival} on your check-in day, and check out by ${hotel.checkOutBy} on your check-out day. If you will be later, call reception on ${phones}.`],
    ],
  },
  cancellation: {
    title: "Cancellations and refunds",
    summary: "How to cancel, what you get back, and how refunds reach you.",
    sections: [
      ["What you get back", [...refundRule, `We count back from ${hotel.latestArrival} at the end of your check-in day, when check-in closes.`]],
      ["To cancel or change a booking", `Call reception on ${phones} with your booking reference. Reception will tell you the exact refund before cancelling.`],
      ["How refunds are paid", "Refunds of online payments go back to the card, UPI account or bank you paid with. Your bank decides how soon the money appears. Money paid at the hotel is refunded by reception."],
      ["If we can't give you the room", "If a payment reaches us after the room has gone to someone else, we refund it in full."],
      ["If a payment fails", "A failed payment doesn't confirm a booking. If money left your account but you have no booking reference marked as booked or reserved, call reception."],
      complaints,
    ],
  },
  cookies: {
    title: "Cookie policy",
    summary: "Every cookie we set, and how to change your mind.",
    sections: [
      ["What cookies are", "Small notes a website leaves in your browser so it can remember something, such as that you are signed in."],
      ["Cookies the site needs", "These are always on, because the site can't do these jobs without them. None of them follow you to other websites.",
        ["gulistan_cart remembers the rooms and dates in your cart for 7 days.", "gulistan_guest keeps you signed in to My bookings for 7 days.", "gulistan_code makes sure a sign-in code works only in the browser that asked for it. It lasts an hour.", "gulistan_guest_ followed by a short code lets the browser you booked with open that booking for 7 days.", `gulistan_consent remembers your cookie choice for ${CONSENT_DAYS} days.`, "gulistan_staff keeps hotel staff signed in for 12 hours. Guests never get it."]],
      ["Google map", mapOn
        ? "Our home page can show a Google map. It loads only if you allow it. Google then receives your internet address and may set its own cookies. If you say no, the address and directions link still work."
        : "We don't show a Google map at the moment. If we add one, it will load only if you allow it, because Google would receive your internet address and might set its own cookies."],
      ["Payments", "When you choose to pay, Razorpay's payment window opens and may set its own cookies. It is needed to take your payment, and loads only then."],
      ...(robotCheckOn() ? [["Security check", "Our booking page loads a check from Cloudflare that tells people from programs. We use it without Cloudflare's optional cookie. The site needs it to stop programs from blocking rooms, so it is always on there."] as [string, string]] : []),
      ["Advertising and tracking", "We don't use any advertising, analytics or tracking cookies."],
      ["Changing your mind", "Choose Cookie settings at the bottom of any page. Turning the map off stops it loading. We can't remove cookies Google has already set, but you can delete them in your browser's settings."],
    ],
  },
  ai: {
    title: "How we use AI",
    summary: "Where artificial intelligence is, and isn't, used on this website.",
    sections: [
      ["Right now", "This website has no AI features. There is no AI chat, and AI doesn't choose your price, your room or your refund. Prices and free dates come straight from our booking records."],
      ["Your information", "This website doesn't send your details to any AI service. Razorpay, Resend and other companies we rely on run their own systems, which their own policies cover."],
      ["If that changes", "If we add an AI assistant, we'll update this page first to say what it does and what information it receives, and the assistant will say that it is AI."],
      ["What confirms a booking", "Only a checked payment, or our staff, can confirm a booking. No AI can guarantee a reservation, a payment or a hotel service."],
    ],
  },
};
