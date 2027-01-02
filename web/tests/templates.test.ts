import assert from "node:assert/strict";
import { test } from "node:test";
import {
  blanks, DEFAULT_TEMPLATES, draftProblem, draftVars, fill, firstName, pickRecipients, replySubject, unknownPlaceholders, VARIABLES,
} from "../lib/templates.ts";

test("fill puts each value in its place, spaces inside the braces allowed", () => {
  const r = fill("Hi {{first_name}}, about {{ business }}.", { first_name: "Sam", business: "Acme Plumbing" });
  assert.equal(r.text, "Hi Sam, about Acme Plumbing.");
  assert.deepEqual(r.missing, []);
});

test("fill reports empty and unknown placeholders once each, and leaves them visible", () => {
  const r = fill("Book: {{booking_link}} {{nope}} {{booking_link}}", { booking_link: "  " });
  assert.deepEqual(r.missing, ["booking_link", "nope"]);
  assert.equal(r.text, "Book: {{booking_link}} {{nope}} {{booking_link}}");
});

test("unknownPlaceholders finds typos in a template being saved", () => {
  assert.deepEqual(unknownPlaceholders("{{first_name}} {{frist_name}} {{ my_name }}"), ["frist_name"]);
});

test("blanks finds the [ ] parts Tom must write himself", () => {
  assert.deepEqual(blanks("Offer: [Write the offer here]. Price [ ] and [x]"), ["[Write the offer here]", "[x]"]);
  assert.deepEqual(blanks("No gaps here"), []);
});

test("there's a default template for every button and follow-up, using only known variables", () => {
  for (const key of ["interested", "follow_up_1", "follow_up_2", "follow_up_3", "meet", "continue", "pitch"]) {
    const t = DEFAULT_TEMPLATES[key];
    assert.ok(t, `missing ${key}`);
    assert.ok(t.subject && t.body && t.name && t.when, `${key} needs a name, when, subject and body`);
    assert.deepEqual(unknownPlaceholders(t.subject + t.body), [], key);
  }
  assert.ok(DEFAULT_TEMPLATES.meet.body.includes("{{booking_link}}"));
  assert.ok(VARIABLES.every((v) => v.key && v.means));
});

test("firstName takes the first word of a name, drops titles, and falls back to 'there'", () => {
  assert.equal(firstName("Sam O'Brien"), "Sam");
  assert.equal(firstName("Dr Jane Lee"), "Jane");
  assert.equal(firstName("jane"), "Jane");
  assert.equal(firstName("  "), "there");
  assert.equal(firstName(null), "there");
  assert.equal(firstName("sales@broker.com.au"), "there");
  assert.equal(firstName("Jo Lane - Sunny Business Brokers"), "Jo");
  assert.equal(firstName("Jo Lane / Sunny Business Sales & Valuations"), "Jo");
  for (const inbox of ["Sunny Enquiry", "The Sunny Team", "Sunny Business Sales Admin"]) assert.equal(firstName(inbox), "there", inbox);
});

test("with no name to use, the greeting is just Hi", () => {
  assert.equal(fill("Hi {{first_name}},\n\nThanks.", { first_name: firstName("Sunny Enquiry") }).text, "Hi,\n\nThanks.");
  assert.equal(fill("Hi {{first_name}},\n\nThanks.", { first_name: firstName("Jo Lane") }).text, "Hi Jo,\n\nThanks.");
});

test("replySubject adds one Re: and keeps the rest", () => {
  assert.equal(replySubject("Enquiry: Acme"), "Re: Enquiry: Acme");
  assert.equal(replySubject("RE: re: Enquiry"), "Re: Enquiry");
  assert.equal(replySubject("Fwd: IM attached"), "Re: Fwd: IM attached");
  assert.equal(replySubject(""), "Re:");
});

const INBOX = "deals@example.com";
const contacts = [
  { email: "sam@broker.com.au", name: "Sam Lee", role: "Broker" },
  { email: "owner@acme.com.au", name: null, role: "Seller" },
];

test("pickRecipients answers whoever wrote last", () => {
  const r = pickRecipients(contacts, { incoming: true, sender: '"Sam Lee" <Sam@Broker.com.au>', recipients: INBOX }, INBOX);
  assert.deepEqual(r.to, ["sam@broker.com.au"]);
  assert.equal(r.greet, "Sam Lee");
});

test("pickRecipients writes again to the people Tom wrote to last, not to Tom", () => {
  const r = pickRecipients(contacts, { incoming: false, sender: INBOX, recipients: `owner@acme.com.au, ${INBOX}` }, INBOX);
  assert.deepEqual(r.to, ["owner@acme.com.au"]);
});

test("pickRecipients with no email yet goes to every contact, greeting the first", () => {
  const r = pickRecipients(contacts, null, INBOX);
  assert.deepEqual(r.to, ["sam@broker.com.au", "owner@acme.com.au"]);
  assert.equal(r.greet, "Sam Lee");
  assert.deepEqual(pickRecipients([], null, INBOX).to, []);
});

test("draftVars fills every variable it can from the business and settings", () => {
  const v = draftVars({
    business: "Acme Plumbing", listingName: "Plumbing business, Osborne Park", listingUrl: "https://example.com/1",
    greet: "Sam Lee", settings: { booking_link: "https://cal.example/tom", my_name: "Tom" },
  });
  assert.deepEqual(v, {
    first_name: "Sam", business: "Acme Plumbing", listing_name: "Plumbing business, Osborne Park",
    listing_link: "https://example.com/1", booking_link: "https://cal.example/tom", my_name: "Tom",
  });
  assert.equal(draftVars({ business: "X", listingName: "X", listingUrl: null, greet: null, settings: {} }).my_name, "Tom");
});

test("draftProblem says what stops a draft, in the order Tom would fix it", () => {
  const ok = { to: ["sam@broker.com.au"], missing: [] as string[] };
  assert.equal(draftProblem(ok), null);
  assert.match(draftProblem({ ...ok, to: [] }) ?? "", /Contacts/);
  assert.match(draftProblem({ ...ok, missing: ["booking_link"] }) ?? "", /booking link on the Templates page/);
  assert.match(draftProblem({ ...ok, missing: ["listing_link"] }) ?? "", /no listing link/);
});

test("names are forgiven: any curly-bracket spelling becomes the desk's name", async () => {
  const { tidyPlaceholders, fill, unknownPlaceholders } = await import("../lib/templates.ts");
  assert.equal(tidyPlaceholders("Hi {first name}, about {{ Listing }} ({link}). {{{My Name}}}"), "Hi {{first_name}}, about {{listing_name}} ({{listing_link}}). {{my_name}}");
  assert.equal(tidyPlaceholders("Hi {{First_Name}} and {Broker}"), "Hi {{first_name}} and {{first_name}}");
  assert.equal(fill("Hi {name},", { first_name: "Jo" }).text, "Hi Jo,");
  assert.deepEqual(unknownPlaceholders("Hi {pet name}"), ["pet_name"]);
  assert.equal(tidyPlaceholders("Call me [day and time]"), "Call me [day and time]");
});

test("the agents' copy of the starting templates matches the website's", async () => {
  const { readFileSync } = await import("node:fs");
  const copy = JSON.parse(readFileSync(new URL("../../bizbot/broker/default_templates.json", import.meta.url), "utf8"));
  assert.deepEqual(copy, DEFAULT_TEMPLATES, "Run: node -e 'import(\"./lib/templates.ts\").then(m=>require(\"fs\").writeFileSync(\"../bizbot/broker/default_templates.json\", JSON.stringify(m.DEFAULT_TEMPLATES, null, 2)+\"\\n\"))' in web/");
});
