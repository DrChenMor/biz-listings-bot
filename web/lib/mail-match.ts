/**
 * Which deal an email belongs to, by rules only: the broker's address, then the listing number, Tom's name for the
 * deal, its suburb or the listing's whole title. Pure functions, so the tests can run them.
 */
type ContactRow = { business_id: string; email: string };
export type MatchBusiness = { id: string; name: string; display_name: string | null; suburb?: string | null };
type Business = MatchBusiness;
type Mail = { from: string; to?: string; cc?: string; subject?: string; body?: string };

function addresses(header = ""): string[] {
  return [...new Set((header.match(/[\w.+'-]+@[\w-]+(\.[\w-]+)+/g) ?? []).map((a) => a.toLowerCase()))];
}


/** Which businesses an email belongs to. A broker can deal with two of our businesses: then the subject or text decides. */
export function matchBusinesses(mail: Mail, contacts: ContactRow[], businesses: Map<string, MatchBusiness>): string[] {
  const people = new Set([...addresses(mail.from), ...addresses(mail.to), ...addresses(mail.cc)]);
  const ids = [...new Set(contacts.filter((c) => people.has(c.email)).map((c) => c.business_id))].filter((id) => businesses.has(id));
  if (ids.length < 2) return ids;
  // The deal the email names best wins: its listing number, or the most words of its listing title, Tom's name for
  // it and its suburb ("Rockingham Psychology" is the psychology practice in Rockingham).
  const text = `${mail.subject ?? ""}\n${mail.body ?? ""}`.toLowerCase();
  const numbers = numbersIn(text);
  const score = (b: Business) => {
    if (listingNumbersOf(b).some((n) => numbers.has(n))) return 100;
    const words = [...new Set(`${b.name} ${b.display_name ?? ""} ${b.suburb ?? ""}`.toLowerCase().split(/[^a-z0-9]+/)
      .filter((w) => w.length > 3 && !GENERIC.has(w) && !/^\d+$/.test(w)))];
    return words.filter((w) => new RegExp(`\\b${w}\\b`).test(text)).length;
  };
  const scored = ids.map((id) => ({ id, n: score(businesses.get(id)!) }));
  const best = Math.max(...scored.map((x) => x.n));
  return best >= 2 || (best >= 1 && scored.filter((x) => x.n === best).length === 1) ? scored.filter((x) => x.n === best).map((x) => x.id) : ids;
}

// Words in nearly every listing title: they can't tell two deals apart.
const GENERIC = new Set(["business", "businesses", "established", "profitable", "sale", "perth", "with", "from", "this", "that",
  "highly", "strong", "growth", "opportunity", "income", "owner", "operator", "under", "management", "years", "year", "your",
  "enquiry", "thank", "thanks", "regarding", "about", "price", "earnings", "returns", "available", "excellent", "great"]);

/** 5 to 8 digit numbers standing alone: "37372_4" and "Ref: 37372" both give 37372, a phone number's run of 10 doesn't. */
function numbersIn(text: string): Set<string> {
  return new Set(text.match(/(?<!\d)\d{5,8}(?!\d)/g) ?? []);
}

function listingNumbersOf(b: Business): string[] {
  const own = b.id.split(":")[1] ?? "";
  const titled = `${b.name} ${b.display_name ?? ""}`.match(/(?<!\d)\d{5}(?!\d)/g) ?? [];
  return [...new Set([own, ...titled])].filter((n) => /^\d{5,8}$/.test(n));
}

/**
 * Businesses an email names by listing number, like "[Bsale ID: 690959]", "Ref 37306" or "Your ID 37372_4", in the
 * subject or text. Only numbers that are exactly a pipeline business's listing number count.
 */
export function byListingNumber(mail: Mail, businesses: Map<string, MatchBusiness>): string[] {
  const numbers = numbersIn(`${mail.subject ?? ""}\n${(mail.body ?? "").slice(0, 3000)}`);
  if (!numbers.size) return [];
  return [...businesses.values()].filter((b) => listingNumbersOf(b).some((n) => numbers.has(n))).map((b) => b.id);
}

/**
 * A site's confirmation names the listing by its title and nothing else ("Your Business Enquiry Confirmation":
 * "Established Hire Business - 20 years - PEBITDA $326k pa"). The whole title, give or take its number and
 * punctuation, has to be there, and only one deal's.
 */
export function byListingTitle(mail: Mail, businesses: Map<string, MatchBusiness>): string[] {
  const flat = (t: string) => ` ${t.toLowerCase().replace(/[^a-z0-9$]+/g, " ").trim()} `;
  const text = flat(`${mail.subject ?? ""} ${(mail.body ?? "").slice(0, 4000)}`);
  const found = [...businesses.values()].filter((b) => {
    const title = flat(b.name.replace(/^\s*\d{4,6}\s+/, ""));
    return title.trim().split(" ").length >= 4 && title.length >= 24 && text.includes(title);
  });
  return found.length === 1 ? [found[0].id] : [];
}


/**
 * One deal for an email that names several of a broker's deals equally (Tom's note, 16 Dec: one Bonza email was filed
 * under three deals, and its files went into all three folders). The deal already holding the same Gmail thread wins;
 * else the deal this broker wrote about last. The mail sorter then checks it and moves it if it's wrong.
 */
export function pickOne(matched: string[], threadOwners: string[], lastMailAt: Map<string, string>): string[] {
  if (matched.length < 2) return matched;
  const inThread = matched.filter((id) => threadOwners.includes(id));
  if (inThread.length === 1) return inThread;
  const pool = inThread.length ? inThread : matched;
  return [pool.reduce((best, id) => ((lastMailAt.get(id) ?? "") > (lastMailAt.get(best) ?? "") ? id : best))];
}
