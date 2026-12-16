import { test } from "node:test";
import assert from "node:assert/strict";
import { gmailMove, isDocument, namesOtherListing } from "../lib/inbox-rules.ts";

const base = { plan: null, checked: "this", asks: 0, drafts: 0, hoursSince: 0 };

test("the inbox agent waits for the secretary's plan", () => {
  assert.equal(gmailMove(base), "wait");
  assert.equal(gmailMove({ ...base, checked: null, hoursSince: 10 }), "wait"); // the sorter hasn't looked either
});

test("the agents have it: out of the inbox", () => {
  assert.equal(gmailMove({ ...base, plan: { needs_tom: false } }), "move");
});

test("Tom needs it: it stays in the inbox", () => {
  assert.equal(gmailMove({ ...base, plan: { needs_tom: true } }), "keep");
  assert.equal(gmailMove({ ...base, plan: { needs_tom: false }, drafts: 1 }), "keep"); // a reply waits for his yes
  assert.equal(gmailMove({ ...base, plan: { needs_tom: false }, asks: 1 }), "keep");
});

test("not this deal's email, or nothing to plan: left alone", () => {
  assert.equal(gmailMove({ ...base, checked: "other", plan: { needs_tom: false } }), "skip");
  assert.equal(gmailMove({ ...base, plan: { skip: true } }), "skip");
});

test("no plan after a few hours: the plain rule decides", () => {
  assert.equal(gmailMove({ ...base, hoursSince: 4 }), "move");
  assert.equal(gmailMove({ ...base, hoursSince: 4, asks: 2 }), "keep");
});

test("only the deal's documents are filed", () => {
  assert.equal(isDocument("invite.ics", "text/calendar", 3000), false);
  assert.equal(isDocument("Simon.vcf", "text/vcard", 900), false);
  assert.equal(isDocument("image001.png", "image/png", 6000), false); // a signature logo
  assert.equal(isDocument("shopfront.jpg", "image/jpeg", 900_000), true);
  assert.equal(isDocument("IM Pilates.pdf", "application/pdf", 2_000_000), true);
  assert.equal(isDocument("P&L FY25.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", 30_000), true);
});

test("logos, screenshots and small pictures stay out of the deal's folder (Tom's note, 16 Dec)", () => {
  assert.equal(isDocument("Screenshot 2026-12-15 at 10.02.11.png", "image/png", 600_000), false);
  assert.equal(isDocument("Bonza Logo.png", "image/png", 200_000), false);
  assert.equal(isDocument("Outlook-xyz.png", "image/png", 160_000), false);
  assert.equal(isDocument("photo.jpg", "image/jpeg", 90_000), false);
  assert.equal(isDocument("Studio front.jpg", "image/jpeg", 900_000), true);
});

test("a file naming another listing's number isn't this deal's", () => {
  assert.equal(namesOtherListing("36635 Price Change 30K.jpg", "bsale:690100 36779 Rockingham Psychology"), "36635");
  assert.equal(namesOtherListing("36779 IM.pdf", "bsale:690100 36779 Rockingham Psychology"), null);
  assert.equal(namesOtherListing("P&L FY2025.pdf", "anything"), null);
});
