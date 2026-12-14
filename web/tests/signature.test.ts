import assert from "node:assert/strict";
import { test } from "node:test";
import { signatureFrom, withSignature } from "../lib/signature.ts";

const SENT = "Hi Sam,\n\nThanks.\n\nCheers,\n\n*Pat Example*\n\n*Buyer & Investor*\n*Founder - Example Co*\n\nOn Mon, 9 Dec 2026 at 10:00, Sam <s@x.com> wrote:\n> old";

test("the signature is read from an email Pat wrote, without bold marks, blank lines or the quoted email", () => {
  assert.equal(signatureFrom(SENT, "Pat Example"), "Pat Example\nBuyer & Investor\nFounder - Example Co");
  assert.equal(signatureFrom("Thanks,\nPat", "Pat Example"), null);
});

test("the signature takes the place of the bare first name, once", () => {
  const sig = "Pat Example\nBuyer & Investor";
  assert.equal(withSignature("Hi Bonza,\n\nI'll pass.\n\nThanks,\nPat\n", sig), "Hi Bonza,\n\nI'll pass.\n\nThanks,\n\nPat Example\nBuyer & Investor");
  assert.equal(withSignature("Hi,\n\nCheers", sig), "Hi,\n\nCheers\n\nPat Example\nBuyer & Investor");
  assert.equal(withSignature("Cheers,\n\nPat Example\nBuyer & Investor", sig), "Cheers,\n\nPat Example\nBuyer & Investor");
  assert.equal(withSignature("Thanks,\nPat", null), "Thanks,\nPat");
});
