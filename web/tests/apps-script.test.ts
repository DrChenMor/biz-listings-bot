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
  assert.equal(hourly.length, 4, "15 contacts a query, plus the inbox query and the e-signature one");
  assert.ok(hourly[3].startsWith("from:{pandadoc.net"), "brokers' NDAs through PandaDoc land in Updates, not Primary");
  assert.ok(hourly[0].includes("from:c0@x.com to:c0@x.com cc:c0@x.com"));
  assert.ok(hourly.every((q: string) => q.includes("after:1764800000")));
  assert.ok(hourly.every((q: string) => q.includes("-in:drafts")), "Tom's unsent drafts aren't emails he sent");
  const daily = s.queries_(contacts, "newer_than:120d", 14);
  assert.ok(daily[0].endsWith("newer_than:120d"));
  assert.ok(daily[2].includes("newer_than:14d"), "the unmatched inbox query keeps its own window");
});

test("labels in DEAL_DESK_LABELS are searched for new senders, with Gmail's label names", () => {
  const s = load();
  assert.equal(s.labelSearch_("Deals"), "label:deals");
  assert.equal(s.labelSearch_(" Brokers/New leads "), "label:brokers-new-leads");
  assert.equal(s.labelSearch_("  "), "");
  const q = s.queries_(["a@x.com"], "newer_than:120d", 14, ["Deals", ""]);
  assert.equal(q.length, 4, "contacts, inbox, e-signature, one label");
  assert.equal(q[3], "label:deals -from:me -in:drafts newer_than:14d");
  assert.equal(s.queries_(["a@x.com"], "after:5", 14).length, 3, "no labels set: contacts, inbox, e-signature");
});

test("a Gmail 'slow down' answer waits and tries again; other errors don't", () => {
  const waits: number[] = [];
  const s = load({ Utilities: { sleep: (ms: number) => waits.push(ms) } });
  let calls = 0;
  const quota = new Error("Quota exceeded for quota metric 'Total Query Cost' and limit 'Units per minute per user'");
  assert.equal(s.gmail_(() => { if (++calls < 3) throw quota; return "ok"; }), "ok");
  assert.deepEqual(waits, [10000, 20000]);
  assert.throws(() => s.gmail_(() => { throw quota; }), /Quota exceeded/);
  assert.deepEqual(waits.slice(2), [10000, 20000, 40000], "gives up after 10, 20 and 40 seconds");
  assert.throws(() => s.gmail_(() => { throw new Error("Not Found"); }), /Not Found/);
  assert.equal(waits.length, 5, "no wait for an email Google can't hand over");
});

/** Runs copy_ against stubbed Google services: Gmail lists the given ids and refuses to read those in `busy`. */
function copyRun(opts: { ids: string[]; known?: string[]; busy?: string[]; props?: Record<string, string> }) {
  const props: Record<string, string> = { DEAL_DESK_URL: "https://desk", DEAL_DESK_KEY: "k", ...opts.props };
  const posted: Record<string, any[]> = {};
  const read: string[] = [];
  const queries: string[] = [];
  const fetch = (url: string, o: any) => {
    const path = url.replace("https://desk", "");
    const body = o.payload ? JSON.parse(o.payload) : null;
    (posted[path] ??= []).push(body);
    const json = path === "/api/mail" && o.method === "get" ? { contacts: ["a@x.com"], lookbackDays: 120, unmatchedDays: 14 }
      : path === "/api/mail/known" ? { known: (opts.known ?? []).filter((id) => body.ids.includes(id)) }
      : path === "/api/mail" ? { results: body.messages.map((m: any) => ({ id: m.id, unmatched: true, targets: [] })) }
      : { ok: true };
    return { getResponseCode: () => 200, getContentText: () => JSON.stringify(json) };
  };
  const s = load({
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props[k] ?? null, setProperty: (k: string, v: string) => { props[k] = v; } }) },
    UrlFetchApp: { fetch },
    Utilities: { sleep: () => {} },
    Gmail: { Users: { Messages: {
      list: (_: string, o: any) => { queries.push(o.q); return o.q.startsWith("{") ? { messages: opts.ids.map((id) => ({ id })) } : {}; },
      get: (_: string, id: string) => {
        if (opts.busy?.includes(id)) throw new Error("Quota exceeded for quota metric 'Total Query Cost'");
        read.push(id);
        return { id, threadId: "t", internalDate: "1764800000000", labelIds: [], payload: { mimeType: "text/plain", headers: [{ name: "From", value: "a@x.com" }], body: { data: "" } } };
      },
    } } },
  });
  s.copy_(false);
  return { props, posted, read, queries };
}

test("emails the Deal desk already has aren't read again", () => {
  const run = copyRun({ ids: ["aa01", "aa02", "aa03"], known: ["aa02"], props: { LAST_COPY: "1764800000" } });
  assert.deepEqual(run.read, ["aa01", "aa03"]);
  assert.deepEqual(run.posted["/api/mail/known"][0].ids, ["aa01", "aa02", "aa03"]);
  assert.equal(run.props.LAST_COPY !== "1764800000", true, "a finished run moves the start point on");
  assert.equal(run.posted["/api/mail/done"][0].left, 0);
});

test("when Gmail keeps saying slow down, the run stops and the next run carries on from there", () => {
  const run = copyRun({ ids: ["bb01", "bb02", "bb03", "bb04"], busy: ["bb02"], props: { LAST_COPY: "1764800000" } });
  assert.deepEqual(run.read, ["bb01"], "stops at the email Google wouldn't hand over");
  assert.deepEqual(run.posted["/api/mail"].at(-1).messages.map((m: any) => m.id), ["bb01"], "what it did read is saved");
  assert.equal(run.posted["/api/mail/done"][0].left, 3);
  assert.equal(run.props.LAST_COPY, "1764800000", "the start point stays, so the next run looks back as far");
  assert.equal(run.posted["/api/mail/done"][0].error, "", "not reported as a failure");
});

test("a daily sweep that couldn't finish makes the next hourly run a sweep too", () => {
  const first = copyRun({ ids: ["cc01", "cc02"], busy: ["cc01"], props: { SWEEP_LEFT: "1", LAST_COPY: "1764800000" } });
  assert.ok(first.queries[0].endsWith("newer_than:120d"), "an hourly run carries on the sweep");
  assert.equal(first.props.SWEEP_LEFT, "1");
  const second = copyRun({ ids: ["cc01", "cc02"], props: { SWEEP_LEFT: "1" } });
  assert.equal(second.props.SWEEP_LEFT, "0", "finished: back to hourly");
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

test("a reply Tom said yes to is recorded as a draft first, then sent, so it can never go twice", () => {
  const calls: string[] = [];
  const s = load({
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    Utilities: { base64EncodeWebSafe: (x: string) => x, base64Encode: (x: string) => x, newBlob: () => ({}) },
    Gmail: { Users: { Drafts: {
      create: () => { calls.push("create"); return { id: "d1", message: { id: "m1", threadId: "t1" } }; },
      send: (p: { id: string }) => { calls.push(`send ${p.id}`); return { id: "m2", threadId: "t1" }; },
    } } },
  });
  s.rawEmail_ = () => "raw";
  s.saveLinks_ = () => calls.push("links");
  s.api_ = (method: string, path: string, payload: any) => {
    if (method === "get") return { drafts: [{ id: 7, to: ["jo@x.com"], subject: "Re: Hi", body: "b", thread_id: null, send: true }] };
    calls.push(`${path} ${payload.sent ? "sent" : payload.draft_id ? "draft" : "error"}`);
    return { ok: true };
  };
  s.makeDrafts();
  assert.deepEqual(calls, ["create", "/api/drafts/done draft", "send d1", "/api/drafts/done sent", "links"]);
});

test("broker links: Dropbox downloads the file, Drive links are copied, names come from the download", () => {
  const s = load();
  assert.equal(s.downloadUrl_("https://www.dropbox.com/scl/fi/abc/P.pdf?rlkey=x&dl=0"), "https://www.dropbox.com/scl/fi/abc/P.pdf?rlkey=x&dl=1");
  assert.equal(s.downloadUrl_("https://www.dropbox.com/s/abc/P.pdf"), "https://www.dropbox.com/s/abc/P.pdf?dl=1");
  assert.equal(s.driveFileId_("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWx/view?usp=sharing"), "1AbCdEfGhIjKlMnOpQrStUvWx");
  assert.equal(s.driveFileId_("https://www.dropbox.com/x"), null);
  assert.equal(s.fileName_({ "Content-Disposition": "attachment; filename=\"Talkabout Tours.pdf\"" }, "u", "l"), "Talkabout Tours.pdf");
  assert.equal(s.fileName_({}, "https://www.dropbox.com/scl/fi/abc/35513-Talkabout-Tours.pdf?dl=1", "l"), "35513-Talkabout-Tours.pdf");
  assert.equal(s.fileName_({}, "https://x.com/download?id=3", "Business Profile"), "Business Profile.pdf");
});

test("the links behind an email's buttons are kept, so an NDA task opens the real form (Tom's note, 16 Dec)", () => {
  const s = load();
  const html = '<p>Hi Tom</p><a href="https://forms.sunset.example/nda?id=9&amp;k=2"><span>Complete the agreement</span></a>'
    + '<a href="http://sunsetbrokers.com.au">sunsetbrokers.com.au</a><a href="https://facebook.com/x">f</a>';
  const added = s.buttons_(html, "Hi Tom, sign here: http://sunsetbrokers.com.au");
  assert.equal(added, "\n\nLinks in the email:\nComplete the agreement: https://forms.sunset.example/nda?id=9&k=2");
  assert.equal(s.buttons_("", "x"), "");
});
