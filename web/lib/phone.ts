/**
 * Australian phone numbers, written one way everywhere (Tom, 17 Dec: a broker's number was saved as "705 913").
 * Mobiles 0411 705 913, landlines (08) 9315 2700, 1300 266 922 and 1800 ..., 13 12 34. The agents use the same rules
 * (bizbot/phone.py): change both together.
 */
const SPLIT = /\s*(?:;|,|\/|\bor\b|\|)\s*/;

/** One number in Australian format, or null when it isn't a whole number. */
export function phoneOne(raw: string | null | undefined): string | null {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (d.startsWith("61") && (d.length === 11 || d.length === 12)) d = "0" + d.slice(2).replace(/^0/, "");
  if (d.length === 9 && "23784".includes(d[0])) d = "0" + d;
  if (d.length === 10 && d.startsWith("04")) return `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}`;
  if (d.length === 10 && ["02", "03", "07", "08"].includes(d.slice(0, 2))) return `(${d.slice(0, 2)}) ${d.slice(2, 6)} ${d.slice(6)}`;
  if (d.length === 10 && (d.startsWith("1300") || d.startsWith("1800"))) return `${d.slice(0, 4)} ${d.slice(4, 7)} ${d.slice(7)}`;
  if (d.length === 6 && d.startsWith("13")) return `${d.slice(0, 2)} ${d.slice(2, 4)} ${d.slice(4)}`;
  if (d.length === 8 && "3456789".includes(d[0])) return `${d.slice(0, 4)} ${d.slice(4)}`;
  return null;
}

/** Every whole number in the text, formatted, each once. */
export function phones(raw: string | null | undefined): string[] {
  const found: string[] = [];
  for (const part of String(raw ?? "").split(SPLIT)) {
    const n = phoneOne(part);
    if (n && !found.includes(n)) found.push(n);
  }
  return found;
}

/** Saved form: the numbers joined with "; ", or null. */
export const tidyPhone = (raw: string | null | undefined): string | null => phones(raw).join("; ") || null;

/** For a tel: link: +61 and no spaces, except 13, 1300 and 1800 numbers, which only work as they are. */
export function dial(n: string): string {
  const d = n.replace(/\D/g, "");
  return d.startsWith("1") ? d : `+61${d.slice(1)}`;
}
