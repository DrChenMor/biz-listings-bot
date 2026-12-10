/**
 * Which listing a broker's first reply is about, when the broker isn't a contact yet and names no listing number. Pure,
 * so the tests can load it: it imports nothing.
 */
const address = (header = "") => (header.match(/[\w.+'-]+@[\w-]+(\.[\w-]+)+/) ?? [""])[0].toLowerCase();
const nameIn = (header = "") => (header.match(/^\s*"?([^"<]+?)"?\s*</)?.[1] ?? "").trim().toLowerCase();

// Words in a listing's seller that say nothing about who the seller is.
const FIRM_WORDS = new Set(["business", "businesses", "broker", "brokers", "brokerage", "associates", "group", "sales", "realty", "commercial",
  "advisory", "partners", "agency", "australia", "perth", "property", "consulting", "services", "the", "and", "pty", "ltd"]);
const PERSONAL_DOMAINS = new Set(["gmail", "googlemail", "outlook", "hotmail", "yahoo", "icloud", "bigpond", "live", "me", "optusnet", "iinet"]);

/**
 * A reply to one of the agent's enquiries, from a broker who isn't a contact yet and doesn't name a listing number:
 * the seller on the listing ("Cameron Seale / Seale & Associates", "Bonza Broker") is in the sender's email domain
 * (cameron@seale.com.au, buyer@bonzabfs.com.au), or two of its words are in the sender's name.
 */
export function bySeller(mail: { from: string }, candidates: { id: string; seller: string | null }[]): string[] {
  const domain = (address(mail.from).split("@")[1] ?? "").split(".")[0];
  const name = nameIn(mail.from);
  return candidates.filter((c) => {
    const ws = sellerWords(c.seller);
    return (!!domain && !PERSONAL_DOMAINS.has(domain) && ws.some((w) => domain.includes(w))) || ws.filter((w) => name.includes(w)).length >= 2;
  }).map((c) => c.id);
}

function sellerWords(seller: string | null): string[] {
  return [...new Set((seller ?? "").toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 4 && !FIRM_WORDS.has(w)))];
}

