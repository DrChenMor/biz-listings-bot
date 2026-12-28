import assert from "node:assert/strict";
import { test } from "node:test";
import { type PassEmail, passReport, sendable } from "../lib/pass-report.ts";

const mail = (id: number, over: Partial<PassEmail> = {}): PassEmail => ({ id, business_id: `b${id}`, status: "proposed", send: false, recipients: ["a@example.com"], body: "Hi, not for me.", sent_at: null, ...over });

test("an email with a gap or no address never goes by itself", () => {
  assert.equal(sendable(mail(1)), true);
  assert.equal(sendable(mail(1, { recipients: [] })), false);
  assert.equal(sendable(mail(1, { body: "Hi [name]," })), false);
  assert.equal(sendable(mail(1, { body: "Hi {{first_name}}," })), false);
});

test("the card asks, says it's sending, then says it's done, from the emails themselves", () => {
  assert.equal(passReport([]), null);
  const ask = passReport([mail(1), mail(2), mail(3, { recipients: [] })])!;
  assert.equal(ask.state, "ask");
  assert.deepEqual([ask.ready, ask.blocked], [[1, 2], [3]]);
  assert.match(ask.title, /2 pass emails written/);
  assert.match(ask.line, /1 more needs a look/);
  const going = passReport([mail(1, { status: "sent" }), mail(2, { status: "queued", send: true }), mail(3, { status: "sending" })])!;
  assert.equal(going.state, "sending");
  assert.match(going.title, /to 3 brokers/);
  assert.match(going.line, /1 of 3 gone/);
  assert.match(passReport([mail(1, { status: "sent" })])!.title, /went to the broker/);
  assert.equal(passReport([mail(1, { status: "failed" })])!.state, "stuck");
});

test("an email only drafted into Gmail is never called sending", () => {
  assert.equal(passReport([mail(1, { status: "queued", send: false })]), null);
});
