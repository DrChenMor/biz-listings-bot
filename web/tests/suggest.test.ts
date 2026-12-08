import assert from "node:assert/strict";
import { test } from "node:test";
import { distinctiveWords, suggestBusinesses } from "../lib/suggest.ts";

const pilates = { id: "bsale:690959", name: "Partially Managed, Iconic Pilates Studio In A Rapidly Growing Suburb", display_name: "Pilates Fit Perth Cockburn" };
const patch = { id: "manual:a1", name: "A Simple Patch - E-Commerce" };
const gym = { id: "business2sell:334019", name: "FKN Gym Wear - E-Commerce Fitness Apparel Business" };
const all = [pilates, patch, gym];

test("common listing words don't count", () => {
  assert.deepEqual(distinctiveWords("Established Profitable Business For Sale In Perth"), []);
  assert.deepEqual(distinctiveWords("FKN Gym Wear - E-Commerce Fitness Apparel Business"), ["wear", "commerce", "fitness", "apparel"]);
});

test("a listing number in the subject wins", () => {
  assert.deepEqual(suggestBusinesses({ subject: "Re: [Bsale ID: 690959] Enquiry via Bsale" }, all), ["bsale:690959"]);
});

test("two distinctive words of the real name or the listing title", () => {
  assert.deepEqual(suggestBusinesses({ subject: "Your questions about Pilates Fit", snippet: "Hi Tom, here are the Cockburn numbers" }, all), ["bsale:690959"]);
  assert.deepEqual(suggestBusinesses({ subject: "Apparel and fitness stock list" }, all), ["business2sell:334019"]);
});

test("one shared common word is not enough", () => {
  assert.deepEqual(suggestBusinesses({ subject: "New fitness business for sale in Perth" }, all), []);
  assert.deepEqual(suggestBusinesses({ subject: "Invoice 123456" }, all), []);
});
