/**
 * Which business an unfiled email is probably about, so Tom can add its sender as a contact in one click. An email
 * counts when it names the listing number, or at least two of the distinctive words of the business's name (its real
 * name or the listing's). No imports, so the tests run it straight in Node.
 */
export type Named = { id: string; name: string; display_name?: string | null };
export type Unfiled = { subject?: string | null; snippet?: string | null };

// Words every listing title uses, which say nothing about which business it is.
const COMMON = new Set([
  "business", "businesses", "sale", "for", "established", "profitable", "opportunity", "perth", "western", "australia",
  "with", "and", "the", "from", "your", "this", "that", "highly", "great", "strong", "premium", "growing", "owner",
  "operator", "under", "management", "managed", "income", "returns", "location", "locations", "brand", "service",
  "services", "studio", "enquiry", "about", "listing", "bsale", "business2sell",
]);

/** The words of a name that could tell it apart from others. */
export function distinctiveWords(name: string): string[] {
  return [...new Set(name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3 && !COMMON.has(w) && !/^\d+$/.test(w)))];
}

/** Listing numbers in an id or a title: "bsale:690959" → 690959, "37306 Online…" → 37306. */
export function listingNumbers(b: Named): string[] {
  const own = b.id.split(":")[1] ?? "";
  return [...new Set([own, ...(`${b.name} ${b.display_name ?? ""}`.match(/\b\d{5,8}\b/g) ?? [])].filter((n) => /^\d{5,8}$/.test(n)))];
}

/** The businesses an email seems to be about, best first. */
export function suggestBusinesses(mail: Unfiled, businesses: Named[]): string[] {
  const text = `${mail.subject ?? ""} ${mail.snippet ?? ""}`.toLowerCase();
  const found = new Set((text.match(/\b\d{5,8}\b/g) ?? []));
  const scored = businesses.map((b) => {
    if (listingNumbers(b).some((n) => found.has(n))) return { id: b.id, score: 100 };
    const words = [...new Set([...distinctiveWords(b.display_name ?? ""), ...distinctiveWords(b.name)])];
    const hits = words.filter((w) => new RegExp(`\\b${w}\\b`).test(text)).length;
    return { id: b.id, score: hits >= 2 || (hits === 1 && words.length === 1) ? hits : 0 };
  });
  return scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score).map((s) => s.id);
}
