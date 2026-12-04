import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import { MANIFEST, SCRIPT } from "../lib/apps-script.ts";
import { replySubject } from "../lib/templates.ts";

/** The exact script the website serves, run in Node with Google's services stubbed. */
function load(extra: Record<string, unknown> = {}) {
  const ctx = vm.createContext({ console, ...extra });
  vm.runInContext(SCRIPT, ctx);
  return ctx as any;
}
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");

test("the script may make drafts, and still can't read or change all of Gmail", () => {
  const scopes: string[] = JSON.parse(MANIFEST).oauthScopes;
  assert.ok(scopes.includes("https://www.googleapis.com/auth/gmail.compose"));
  assert.ok(scopes.includes("https://www.googleapis.com/auth/gmail.readonly"));
  assert.ok(!scopes.includes("https://mail.google.com/"));
  assert.ok(!scopes.includes("https://www.googleapis.com/auth/gmail.modify"));
});

test("hourly runs ask Gmail only for email since the last run; the daily sweep looks back 120 days", () => {
  const s = load();
  const contacts = Array.from({ length: 16 }, (_, i) => `c${i}@x.com`);
  const hourly = s.queries_(contacts, "after:1764800000", 14);
  assert.equal(hourly.length, 3, "15 contacts a query, plus the inbox query");
  assert.ok(hourly[0].includes("from:c0@x.com to:c0@x.com cc:c0@x.com"));
  assert.ok(hourly.every((q: string) => q.includes("after:1764800000")));
  assert.ok(hourly.every((q: string) => q.includes("-in:drafts")), "Tom's unsent drafts aren't emails he sent");
  const daily = s.queries_(contacts, "newer_than:120d", 14);
  assert.ok(daily[0].endsWith("newer_than:120d"));
  assert.ok(daily[2].includes("newer_than:14d"), "the unmatched inbox query keeps its own window");
});

test("the script's reply subject matches the website's", () => {
  const s = load();
  for (const subject of ["Enquiry: Acme", "RE: re: Enquiry", "Fwd: IM attached", ""]) {
    assert.equal(s.replySubject_(subject), replySubject(subject), subject);
  }
});

test("rawEmail_ builds a reply Gmail will put in the same thread", () => {
  const s = load();
  const raw: string = s.rawEmail_({
    to: ["sam@broker.com.au"], subject: "Re: Enquiry: Acme", body: "Hi Sam,\n\nThanks", inReplyTo: "<m2@mail>", references: "<m1@mail>",
  }, b64);
  const [head, body] = raw.split("\r\n\r\n");
  assert.match(head, /^To: sam@broker\.com\.au$/m);
  assert.match(head, /^Subject: Re: Enquiry: Acme$/m);
  assert.match(head, /^In-Reply-To: <m2@mail>$/m);
  assert.match(head, /^References: <m1@mail> <m2@mail>$/m);
  assert.match(head, /^Content-Type: text\/plain; charset=UTF-8$/m);
  assert.equal(Buffer.from(body.replace(/\r\n/g, ""), "base64").toString("utf8"), "Hi Sam,\r\n\r\nThanks");
});

test("rawEmail_ encodes a subject with accents or dashes, and leaves threading headers out of a new email", () => {
  const s = load();
  const raw: string = s.rawEmail_({ to: ["a@x.com", "b@x.com"], subject: "Café – enquiry", body: "Hi" }, b64);
  assert.match(raw, /^To: a@x\.com, b@x\.com$/m);
  assert.match(raw, new RegExp(`^Subject: =\\?UTF-8\\?B\\?${b64("Café – enquiry").replace(/[+/=]/g, "\\$&")}\\?=$`, "m"));
  assert.doesNotMatch(raw, /In-Reply-To|References/);
});

test("setup sets four timers: copy hourly, full sweep at 6, morning email at 7, drafts every 5 minutes", () => {
  const made: string[] = [];
  const builder = (name: string) => {
    const b: any = { timeBased: () => b, everyHours: (n: number) => { made.push(`${name} every ${n}h`); return b; },
      everyDays: () => b, atHour: (h: number) => { made.push(`${name} at ${h}`); return b; },
      everyMinutes: (n: number) => { made.push(`${name} every ${n}m`); return b; }, create: () => b };
    return b;
  };
  const deleted: string[] = [];
  const s = load({
    ScriptApp: {
      getProjectTriggers: () => [{ getHandlerFunction: () => "copyEmails" }, { getHandlerFunction: () => "somethingElse" }],
      deleteTrigger: (t: any) => deleted.push(t.getHandlerFunction()), newTrigger: builder,
    },
  });
  s.copyAllEmails = () => {};
  s.setup();
  assert.deepEqual(made.sort(), ["copyAllEmails at 6", "copyEmails every 1h", "makeDrafts every 5m", "sendMorningEmail at 7"]);
  assert.deepEqual(deleted, ["copyEmails"], "only the script's own timers are replaced");
});

test("the hourly copy no longer sends the morning email", () => {
  const body = SCRIPT.slice(SCRIPT.indexOf("function copy_("), SCRIPT.indexOf("function sendMorningEmail"));
  assert.ok(body.length > 100);
  assert.doesNotMatch(body, /sendMorningEmail\(\)/);
});
