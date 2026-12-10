import assert from "node:assert/strict";
import { test } from "node:test";
import { bySeller } from "../lib/seller-match.ts";

const listings = [
  { id: "commercialrealestate:2021381453", seller: "Cameron Seale / Seale & Associates" },
  { id: "bsale:662128", seller: "Bonza Broker" },
  { id: "bsale:1", seller: "Business Sales Group" },
];

test("the seller's firm in the email domain finds the listing", () => {
  assert.deepEqual(bySeller({ from: "Cameron Seale <cameron@seale.com.au>" }, listings), ["commercialrealestate:2021381453"]);
  assert.deepEqual(bySeller({ from: "Bonza Broker <buyer@bonzabfs.com.au>" }, listings), ["bsale:662128"]);
});

test("generic firm words and personal domains match nothing on their own", () => {
  assert.deepEqual(bySeller({ from: "Sales Team <sales@businessgroup.com.au>" }, listings), []);
  assert.deepEqual(bySeller({ from: "Cameron Jones <cameron.jones@gmail.com>" }, listings), []);
});

test("two of the seller's words in the sender's name will do, even from Gmail", () => {
  assert.deepEqual(bySeller({ from: "Cameron Seale <cseale.wa@gmail.com>" }, listings), ["commercialrealestate:2021381453"]);
});
