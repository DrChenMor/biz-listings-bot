/**
 * The emails the deal buttons draft into Tom's Gmail, and how a template becomes an email: the {{placeholders}},
 * who it goes to, and the reply subject. No imports, so the tests run it straight in Node. Tom edits the wording on
 * the Templates page; these are the starting versions, and what "Back to the default" restores.
 */

export type Template = { name: string; when: string; subject: string; body: string };

export const VARIABLES: { key: string; label: string; means: string }[] = [
  { key: "first_name", label: "First name", means: "The first name of the person it goes to. With no name to use, the email just says \"Hi,\"" },
  { key: "business", label: "Business", means: "The business's name on the website" },
  { key: "listing_name", label: "Listing name", means: "The business as the listing names it" },
  { key: "listing_link", label: "Listing link", means: "The listing's web address" },
  { key: "booking_link", label: "Booking link", means: "Tom's booking page, from Settings" },
  { key: "my_name", label: "My name", means: "The name the emails are signed with, from Settings" },
  { key: "missing", label: "What's missing", means: "What the agent's review says is still missing, as a list (in Ask for more)" },
  { key: "times", label: "Meeting times", means: "Three times when Tom's Google Calendar is free, or a question for theirs (in Let's meet)" },
];

/** Other ways Tom might write a name, all understood. */
const SAYS: Record<string, string> = {
  first_name: "first_name", firstname: "first_name", first: "first_name", name: "first_name", their_name: "first_name", broker: "first_name",
  broker_name: "first_name", contact: "first_name", contact_name: "first_name", person: "first_name", seller: "first_name", seller_name: "first_name",
  business: "business", business_name: "business", company: "business", company_name: "business",
  listing_name: "listing_name", listing: "listing_name", listing_title: "listing_name", title: "listing_name", ad: "listing_name", ad_name: "listing_name",
  listing_link: "listing_link", link: "listing_link", url: "listing_link", listing_url: "listing_link", ad_link: "listing_link", listing_address: "listing_link",
  booking_link: "booking_link", booking: "booking_link", calendar: "booking_link", calendar_link: "booking_link", meeting_link: "booking_link", book: "booking_link",
  times: "times", time: "times", meeting_times: "times", free_times: "times", slots: "times",
  my_name: "my_name", me: "my_name", myname: "my_name", signature: "my_name", sign: "my_name", sender: "my_name", your_name: "my_name", tom: "my_name",
};

/** Any curly-bracket name Tom wrote: {name}, {{ Name }}, {first name}, {{{listing}}}. */
const LOOSE = /\{{1,3}\s*([^{}\n]{1,40}?)\s*\}{1,3}/g;

/** The name as the desk spells it: lower case, underscores for spaces. */
const spell = (words: string) => words.toLowerCase().trim().replace(/[\s.-]+/g, "_").replace(/[^a-z_]/g, "");

/**
 * Tom isn't a developer: however he writes a name in curly brackets, it becomes the desk's {{name}}. Names the desk
 * doesn't know keep their brackets, so the save can say which one.
 */
export function tidyPlaceholders(text: string): string {
  return text.replace(LOOSE, (whole, words: string) => {
    const key = SAYS[spell(words)];
    return key ? `{{${key}}}` : `{{${spell(words) || words.trim()}}}`;
  });
}

/** The friendly label for a name, e.g. "First name", or null when the desk doesn't know it. */
export function placeholderLabel(key: string): string | null {
  return VARIABLES.find((v) => v.key === key)?.label ?? null;
}

const KNOWN = new Set(VARIABLES.map((v) => v.key));

const sign = "\n\nThanks,\n{{my_name}}";

export const DEFAULT_TEMPLATES: Record<string, Template> = {
  interested: {
    name: "Interested", when: "Shortlist: the first email about a listing",
    subject: "Enquiry: {{listing_name}}",
    body: "Hi {{first_name}},\n\nI'm interested in {{listing_name}} ({{listing_link}}) and would like to know more.\n\n"
      + "I'm a private buyer in Perth, looking to buy and run a business in WA. I'm happy to sign an NDA. Could you send it "
      + "through, with the information memorandum or business overview if there is one?" + sign,
  },
  follow_up_1: {
    name: "Follow-up 1", when: "5 days after the approach, if they haven't replied",
    subject: "Following up: {{listing_name}}",
    body: "Hi {{first_name}},\n\nJust following up on my enquiry about {{listing_name}}. Is it still available? "
      + "I'd be glad to sign an NDA and look at the numbers." + sign,
  },
  follow_up_2: {
    name: "Follow-up 2", when: "12 days after the approach",
    subject: "Following up: {{listing_name}}",
    body: "Hi {{first_name}},\n\nChecking in again about {{listing_name}}. If it's still for sale, I'm keen to have a look. "
      + "If it's under offer or sold, a quick note would help me too." + sign,
  },
  follow_up_3: {
    name: "Follow-up 3", when: "20 days after the approach. After this one, the card suggests Archive",
    subject: "Following up: {{listing_name}}",
    body: "Hi {{first_name}},\n\nI haven't heard back about {{listing_name}}, so this is my last nudge. If anything changes, "
      + "I'm still interested and you can reach me here." + sign,
  },
  reminder: {
    name: "Reminder", when: "Send a reminder, on a business where they've gone quiet",
    subject: "{{business}}: checking in",
    body: "Hi {{first_name}},\n\nJust checking in on {{business}}. Is there any news on your side?" + sign,
  },
  write: {
    name: "Write to them", when: "Write to them, on a business. You fill in the words",
    subject: "{{business}}",
    body: "Hi {{first_name}},\n\n[what you want to say]" + sign,
  },
  nda_signed: {
    name: "Signed NDA", when: "Tom drops the signed NDA on its task. It goes back to the broker with the file attached",
    subject: "{{business}}: signed NDA",
    body: "Hi {{first_name}},\n\nPlease find the signed NDA for {{business}} attached.\n\nCould you please send through the "
      + "Information Memorandum and the last few years of financials?" + sign,
  },
  nda_done: {
    name: "NDA form done", when: "The broker's online confidentiality form is signed. This one goes by itself (Tom, 28 Dec)",
    subject: "{{business}}: confidentiality agreement",
    body: "Hi {{first_name}},\n\nThe confidentiality agreement for {{business}} is signed.\n\nCould you please send through the "
      + "Information Memorandum and the last few years of financials?" + sign,
  },
  meet: {
    name: "Meet", when: "Documents in: enough for now, time to meet the owner",
    subject: "{{listing_name}}: time to meet?",
    body: "Hi {{first_name}},\n\nThanks for the information on {{listing_name}}. I have enough for now, and the next step for "
      + "me is to meet the owner.\n\nPlease pick a time that suits here: {{booking_link}}\n\nIf none of those work, send me a "
      + "couple of times and I'll make it work." + sign,
  },
  continue: {
    name: "Continue", when: "After the first meeting, when Tom wants to keep going. Replace these with your own questions",
    subject: "{{listing_name}}: next questions",
    body: "Hi {{first_name}},\n\nThanks for making the time to meet. I'd like to keep going with {{listing_name}}. To get to an "
      + "offer, could you help with the following:\n\n"
      + "1. Profit and loss statements for the last three financial years, and this year to date\n"
      + "2. The owner's add-backs, with amounts\n"
      + "3. Staff: roles, hours, pay and how long each has been there\n"
      + "4. The top 10 customers and their share of sales\n"
      + "5. The lease: rent, term, options and any make-good\n"
      + "6. The equipment and stock included in the price\n"
      + "7. How long the owner can stay on to hand over" + sign,
  },
  meet_times: {
    name: "Let's meet", when: "Tom read the agent's review and wants to meet the owner (no booking link needed)",
    subject: "{{business}}: time to meet?",
    body: "Hi {{first_name}},\n\nThanks for sending through the information on {{business}}. I've gone through it and I'd love to "
      + "meet the owner to talk it through.\n\n{{times}}" + sign,
  },
  more_info: {
    name: "Ask for more", when: "Tom read the agent's review and needs a few things before he decides",
    subject: "{{business}}: a few more details",
    body: "Hi {{first_name}},\n\nThanks for sending this through on {{business}}. Before I go further, could you please send me:\n\n"
      + "{{missing}}" + sign,
  },
  pass: {
    name: "Not for us", when: "Tom read the agent's review and is passing on the business",
    subject: "{{business}}",
    body: "Hi {{first_name}},\n\nThanks for sending through the information on {{business}}. I've gone through it, and it's not "
      + "the right fit for me at the moment, so I'll pass on this one.\n\nI appreciate your help, and please keep me in mind "
      + "if something similar comes up." + sign,
  },
  gone: {
    name: "It's gone", when: "The broker says the business is sold or under contract, and Tom passes",
    subject: "{{business}}",
    body: "Hi {{first_name}},\n\nThanks for letting me know about {{business}}, all good. If it falls through, I'd be keen "
      + "to hear about it.\n\nPlease keep me in mind if something similar comes up." + sign,
  },
  pitch: {
    name: "Pitch", when: "Deal bundle agreed: put the offer to the seller",
    subject: "{{listing_name}}: our offer",
    body: "Hi {{first_name}},\n\nThanks for all the information on {{listing_name}}. We've done our numbers and would like to "
      + "put an offer to the owner.\n\n[Write the offer here: price, what's included, conditions and timing]\n\n"
      + "Happy to talk it through on a call." + sign,
  },
};

export const PLACEHOLDER = /\{\{\s*([a-z_]+)\s*\}\}/g;

/** A template with its values put in. Empty or unknown placeholders stay as they are and are listed in missing. */
export function fill(text: string, vars: Record<string, string | null | undefined>): { text: string; missing: string[] } {
  const missing: string[] = [];
  const out = tidyPlaceholders(text).replace(PLACEHOLDER, (whole, key: string) => {
    const value = KNOWN.has(key) ? (vars[key] ?? "").trim() : "";
    if (value) return value;
    if (!missing.includes(key)) missing.push(key);
    return whole;
  });
  return { text: out.replace(/^(\s*Hi) there,/, "$1,"), missing };  // no name to use: "Hi,", the way Tom writes it
}

/** Placeholders that aren't variables, usually typos, so a template isn't saved with one. */
export function unknownPlaceholders(text: string): string[] {
  return [...new Set([...tidyPlaceholders(text).matchAll(PLACEHOLDER)].map((m) => m[1]).filter((key) => !KNOWN.has(key)))];
}

/** The [ ] parts of a draft that Tom has to write himself before sending. */
export function blanks(text: string): string[] {
  return [...text.matchAll(/\[[^\]\n]*[^\]\s][^\]\n]*\]/g)].map((m) => m[0]);
}

const TITLES = /^(mr|mrs|ms|miss|dr|prof)\.?$/i;

const COMPANY = /\b(business\w*|brokers?|brokerage|sales|team|enquir(y|ies)|admin|info|group|office|hq|support|notifications?|general|family|accounts|network|realty|pty|ltd)\b/i;

/** "Sam" from "Sam O'Brien", "Jane" from "Dr Jane Lee", "Jo" from "Jo Lane - Sunny Brokers", and "there" when there's
 * no name to use, such as a company's inbox ("Sunny Enquiry"). fill() turns "Hi there," into Tom's "Hi,". The writer has the
 * same rule (first_name in bizbot/broker/replies.py). */
export function firstName(name: string | null | undefined): string {
  const person = (name ?? "").trim().split(/\s[-|/]\s|\s(?:from|via)\s|,/)[0];
  if (COMPANY.test(person)) return "there";
  const words = person.trim().split(/\s+/).filter((w) => w && !TITLES.test(w));
  const first = words[0] ?? "";
  if (!first || first.includes("@") || !/[a-z]/i.test(first)) return "there";
  return first[0].toUpperCase() + first.slice(1);
}

/** The subject of a reply: one "Re:" in front, however many the thread had. The Apps Script uses the same rule. */
export function replySubject(subject: string): string {
  return `Re: ${subject.replace(/^(\s*re\s*:\s*)+/i, "").trim()}`.trim();
}

const EMAIL = /[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)+/gi;
const emails = (text: string | null | undefined) => [...new Set((text ?? "").match(EMAIL)?.map((a) => a.toLowerCase()) ?? [])];

export type Contact = { email: string; name: string | null; role?: string | null };
export type LastMail = { incoming: boolean; sender: string | null; recipients: string | null } | null;

/**
 * Who a draft goes to. When the business's last email came from them, the reply goes to whoever wrote it; when Tom
 * wrote last, to the people he wrote to; with no email yet, to every contact. greet is the name for "Hi ...".
 */
export function pickRecipients(contacts: Contact[], last: LastMail, inbox: string): { to: string[]; greet: string | null } {
  const mine = inbox.toLowerCase();
  let to: string[];
  if (last?.incoming) to = emails(last.sender).slice(0, 1);
  else if (last) to = emails(last.recipients).filter((a) => a !== mine);
  else to = [];
  if (!to.length) to = contacts.map((c) => c.email.toLowerCase());
  const known = contacts.find((c) => c.email.toLowerCase() === to[0]);
  const shown = last?.incoming ? (last.sender ?? "").replace(/<[^>]*>/g, "").replace(/"/g, "").trim() : "";
  return { to, greet: known?.name || (shown && !shown.includes("@") ? shown : null) };
}

/** What stops a draft being made, in the order Tom would fix it, or null when it's ready. */
export function draftProblem(c: { to: string[]; missing: string[] }): string | null {
  if (!c.to.length) return "Add the broker's or seller's email under Contacts first.";
  if (c.missing.includes("booking_link")) return "Add your booking link on the Templates page first.";
  if (c.missing.length) {
    return `This business has no ${c.missing.map((m) => m.replace(/_/g, " ")).join(" or ")} for this email. `
      + "Change the template on the Templates page, or write this one yourself.";
  }
  return null;
}

/** The values for a draft's placeholders. */
export function draftVars(p: {
  business: string; listingName: string; listingUrl: string | null; greet: string | null; settings: Record<string, string>;
}): Record<string, string> {
  return {
    first_name: firstName(p.greet),
    business: p.business,
    listing_name: p.listingName,
    listing_link: p.listingUrl ?? "",
    booking_link: p.settings.booking_link ?? "",
    my_name: p.settings.my_name || "Tom",
  };
}
