// Today's real emails from Bonza, Bsale and AnyBusiness: each has to land on its own deal.
import { test } from "node:test";
import assert from "node:assert/strict";
import { byListingNumber, byListingTitle, matchBusinesses, type MatchBusiness } from "../lib/mail-match.ts";

const deals = new Map<string, MatchBusiness>([
  ["bsale:662429", { id: "bsale:662429", name: "35484 Established Psychology Clinic - Strong Referral Network & Profitable", display_name: null, suburb: "Rockingham" }],
  ["bsale:662128", { id: "bsale:662128", name: "35513 Established Student Homestay Business - Strong Institutional Partnerships", display_name: "Talkabout Tours", suburb: "Perth" }],
  ["bsale:692423", { id: "bsale:692423", name: "37372 Profitable Baby Products Brand Stocked by Major National Retailers", display_name: null, suburb: "Perth" }],
  ["anybusiness:3475860", { id: "anybusiness:3475860", name: "Established Hire Business - 20 years - PEBITDA $326k pa", display_name: null, suburb: "" }],
]);
const bonza = ["bsale:662429", "bsale:662128", "bsale:692423"].map((business_id) => ({ business_id, email: "enquiries@bonzabfs.com.au" }));
const from = "Enquiry <enquiries@bonzabfs.com.au>";

test("a Bonza auto-reply goes to the deal it names by suburb and trade, or by Tom's name for it", () => {
  assert.deepEqual(matchBusinesses({ from, subject: "Thank you for your enquiry regarding Rockingham Psychology" }, bonza, deals), ["bsale:662429"]);
  assert.deepEqual(matchBusinesses({ from, subject: "Thank you for your enquiry", body: "Re: Talkabout Tours PTY LTD" }, bonza, deals), ["bsale:662128"]);
});

test("an id with the broker's suffix, like 37372_4, names the listing", () => {
  assert.deepEqual(matchBusinesses({ from, subject: "Copy of your follow up", body: "Your ID 37372_4" }, bonza, deals), ["bsale:692423"]);
  assert.deepEqual(byListingNumber({ from: "x@y.com", body: "Your ID 37372_4" }, deals), ["bsale:692423"]);
  assert.deepEqual(byListingNumber({ from: "x@y.com", body: "Call 0412 373 724 or 0893737241" }, deals), []);
});

test("a broker email that names none of the deals stays with all of them", () => {
  const invite = { from: "Simon <simon@bonzabfs.com.au>", to: "enquiries@bonzabfs.com.au", subject: "Invitation: Tom Harari and Simon Schroder, quick catch-up" };
  assert.equal(matchBusinesses(invite, bonza, deals).length, 3);
});

test("a site's confirmation with only the listing's title finds the deal", () => {
  const mail = { from: "no-reply@anybusiness.com.au", subject: "Your Business Enquiry Confirmation - Any Business",
    body: "Thanks for your enquiry about Established Hire Business - 20 years - PEBITDA $326k pa. The seller will be in touch." };
  assert.deepEqual(byListingTitle(mail, deals), ["anybusiness:3475860"]);
  assert.deepEqual(byListingTitle({ ...mail, body: "Thanks for your enquiry about an Established Business." }, deals), []);
});

test("an email that fits several of a broker's deals goes to one: its thread's deal, else the latest", async () => {
  const { pickOne } = await import("../lib/mail-match.ts");
  const last = new Map([["a", "2026-12-10"], ["b", "2026-12-15"], ["c", "2026-12-12"]]);
  assert.deepEqual(pickOne(["a", "b", "c"], ["c"], last), ["c"]);
  assert.deepEqual(pickOne(["a", "b", "c"], [], last), ["b"]);
  assert.deepEqual(pickOne(["a"], [], last), ["a"]);
});
