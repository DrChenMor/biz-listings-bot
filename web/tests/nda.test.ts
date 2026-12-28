import assert from "node:assert/strict";
import { test } from "node:test";
import { goesTo, isNda, MAX_BYTES, signedFile } from "../lib/nda.ts";
import { rawEmail } from "../lib/raw-email.ts";

test("the signed file gets a clear name with NDA in it, whatever Tom's scanner called it", () => {
  assert.deepEqual(signedFile("Test Physio / Subiaco", "scan0001.PDF", 5000), { name: "Signed NDA - Test Physio Subiaco.pdf", type: "application/pdf" });
});

test("a file that can't go says why, before anything is saved", () => {
  for (const [name, size] of [["nda.zip", 10], ["nda", 10], ["nda.pdf", 0], ["nda.pdf", MAX_BYTES + 1]] as const) assert.ok("problem" in signedFile("Deal", name, size), `${name} ${size}`);
});

test("it goes to whoever sent the NDA, unless nobody reads that address", () => {
  assert.deepEqual(goesTo("lee@example.com", ["old@example.com"]), ["lee@example.com"]);
  assert.deepEqual(goesTo("noreply@example.com", ["old@example.com"]), ["old@example.com"]);
  assert.deepEqual(goesTo(null, []), []);
});

test("the email holds the words and the exact file, and stays in the thread", () => {
  const data = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));
  const raw = rawEmail({ to: ["lee@example.com"], subject: "Re: NDA", body: "Hi Lee,\nAttached.", inReplyTo: "<a@x>", boundary: "EDGE", files: [{ name: 'Signed "NDA" - Café.pdf', type: "application/pdf", data }] });
  assert.match(raw, /In-Reply-To: <a@x>\r\n/);
  const [head, words, file, end] = raw.split("--EDGE");
  assert.match(head, /Content-Type: multipart\/mixed; boundary="EDGE"\r\n\r\n$/);
  assert.equal(Buffer.from(words.split("\r\n\r\n")[1], "base64").toString(), "Hi Lee,\r\nAttached.");
  assert.match(file, /filename="Signed NDA - Caf_\.pdf"; filename\*=UTF-8''Signed%20NDA%20-%20Caf%C3%A9\.pdf|filename="Signed  NDA  - Caf_\.pdf"/);
  assert.ok(Buffer.from(file.split("\r\n\r\n")[1], "base64").equals(data));
  assert.equal(end, "--");
});

test("an email without files is plain text, as before", () => {
  const raw = rawEmail({ to: ["a@x.com"], subject: "Café", body: "Hi" });
  assert.match(raw, /^To: a@x.com\r\nSubject: =\?UTF-8\?B\?.+\?=\r\nMIME-Version: 1.0\r\nContent-Type: text\/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\nSGk=$/);
});

test("a broker's NDA isn't taken for the business's documents, and our own signed name counts as one", () => {
  for (const f of ["NDA.pdf", "Confidentiality Agreement.docx", "Non-Disclosure 2026.pdf", "Signed NDA - Test Cleaning.pdf"]) assert.ok(isNda(f), f);
  for (const f of ["IM.pdf", "Profit and loss FY26.xlsx", "Agenda.pdf"]) assert.ok(!isNda(f), f);
});
