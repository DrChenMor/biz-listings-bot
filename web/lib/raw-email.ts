/** An email as Gmail wants it (RFC 2822), with files when there are any. Pure, so it's tested without Google. */
export type EmailFile = { name: string; type: string; data: Buffer };

const b64 = (t: string) => Buffer.from(t, "utf8").toString("base64");
const lines = (t: string) => t.replace(/(.{76})(?=.)/g, "$1\r\n");
const ascii = (t: string) => /^[\x20-\x7e]*$/.test(t);

/** Plain text, the subject and body encoded so any character survives. */
export function rawEmail(d: { to: string[]; subject: string; body: string; inReplyTo?: string; references?: string; files?: EmailFile[]; boundary?: string }): string {
  const head = [`To: ${d.to.join(", ")}`, `Subject: ${ascii(d.subject) ? d.subject : `=?UTF-8?B?${b64(d.subject)}?=`}`];
  if (d.inReplyTo) head.push(`In-Reply-To: ${d.inReplyTo}`, `References: ${d.references ? `${d.references} ` : ""}${d.inReplyTo}`);
  head.push("MIME-Version: 1.0");
  const text = ["Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64"];
  const body = lines(b64(d.body.replace(/\r?\n/g, "\r\n")));
  if (!d.files?.length) return `${[...head, ...text].join("\r\n")}\r\n\r\n${body}`;

  const edge = d.boundary ?? `desk-${crypto.randomUUID()}`;
  const parts = [`${text.join("\r\n")}\r\n\r\n${body}`, ...d.files.map((f) => {
    const name = f.name.replace(/[\r\n"\\]+/g, " ").trim() || "file";
    const plain = name.replace(/[^\x20-\x7e]+/g, "_");
    const full = ascii(name) ? "" : `; filename*=UTF-8''${encodeURIComponent(name)}`;
    return [`Content-Type: ${f.type}; name="${plain}"`, `Content-Disposition: attachment; filename="${plain}"${full}`,
      "Content-Transfer-Encoding: base64"].join("\r\n") + `\r\n\r\n${lines(f.data.toString("base64"))}`;
  })];
  head.push(`Content-Type: multipart/mixed; boundary="${edge}"`);
  return `${head.join("\r\n")}\r\n\r\n${parts.map((p) => `--${edge}\r\n${p}\r\n`).join("")}--${edge}--`;
}
