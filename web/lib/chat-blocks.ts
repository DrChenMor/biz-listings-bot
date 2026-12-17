/**
 * Maia's answers as a chat reads them (Tom, 17 Dec): "- " lines become bullets, "1. " lines a numbered list, a short
 * line ending in ":" a heading, and **words** bold. Only these; everything else is plain text, never HTML.
 * Older answers wrote a deal a line as "Name | stage | note:"; those become bullets with the name in bold.
 */
export type Block =
  | { kind: "p"; text: string }
  | { kind: "h"; text: string }
  | { kind: "ul"; items: string[] }
  | { kind: "ol"; items: string[] };

const BULLET = /^\s*[-•*]\s+/;
const NUMBER = /^\s*\d{1,2}[.)]\s+/;

/** "Name | Passed | note:" → "**Name**: Passed" (empty fields dropped). */
function piped(line: string): string {
  const [name, ...rest] = line.split("|").map((x) => x.trim());
  const fields = rest.map((f) => f.replace(/^note:\s*/i, "").trim()).filter(Boolean);
  return `**${name.replace(/\*\*/g, "")}**${fields.length ? `: ${fields.join(", ")}` : ""}`;
}

export function blocks(text: string): Block[] {
  const out: Block[] = [];
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const last = out[out.length - 1];
    if (BULLET.test(line) || (line.includes(" | ") && !NUMBER.test(line))) {
      const item = BULLET.test(line) ? line.replace(BULLET, "") : line;
      const tidy = item.includes(" | ") ? piped(item) : item;
      if (last?.kind === "ul") last.items.push(tidy); else out.push({ kind: "ul", items: [tidy] });
    } else if (NUMBER.test(line)) {
      const item = line.replace(NUMBER, "");
      const tidy = item.includes(" | ") ? piped(item) : item;
      if (last?.kind === "ol") last.items.push(tidy); else out.push({ kind: "ol", items: [tidy] });
    } else if (line.endsWith(":") && line.length <= 60 && out.length) {
      out.push({ kind: "h", text: line.slice(0, -1) });
    } else {
      out.push({ kind: "p", text: line });
    }
  }
  return out;
}
