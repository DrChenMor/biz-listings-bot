import assert from "node:assert/strict";
import { test } from "node:test";
import { bucket, current, funnel, type FunnelInput } from "../lib/funnel.ts";

const enquiry = (over: Partial<NonNullable<FunnelInput["enquiry"]>> = {}) => ({
  status: "Sent", detail: "Sent through the listing's form.", asked_by: "Tom", requested_at: "2026-12-10T02:00:00Z", sent_at: "2026-12-10T02:26:00Z", ...over,
});
const states = (input: Partial<FunnelInput>) =>
  funnel({ enquiry: null, replies: [], stage: null, evaluatedAt: null, ...input }).map((s) => s.state).join(" ");

test("no enquiry: nothing started", () => {
  assert.equal(states({}), "todo todo todo todo todo todo");
});

test("queued: asked, and sending is the step under way", () => {
  assert.equal(states({ enquiry: enquiry({ status: "Queued", sent_at: null }) }), "done now todo todo todo todo");
});

test("a send that needs a person shows as a problem on the send step", () => {
  const steps = funnel({ enquiry: enquiry({ status: "Needs you", sent_at: null, detail: "Security check" }), replies: [], stage: "Approached", evaluatedAt: null });
  assert.equal(current(steps).key, "sent");
  assert.equal(current(steps).state, "problem");
  assert.equal(current(steps).tip, "Security check");
});

test("sent: waiting for the broker", () => {
  assert.equal(states({ enquiry: enquiry(), stage: "Approached" }), "done done now todo todo todo");
});

test("an NDA reply makes the NDA the step under way", () => {
  const replies = [{ at: "2026-12-11T01:00:00Z", kind: "nda", summary: "Sent the NDA to sign", sender: "Cameron" }];
  assert.equal(states({ enquiry: enquiry({ status: "NDA to sign" }), replies, stage: "Approached" }), "done done done now todo todo");
});

test("documents without an NDA: the NDA step is done (none needed) and reading is next", () => {
  const replies = [{ at: "2026-12-11T01:00:00Z", kind: "documents", summary: "IM attached", sender: "Bonza" }];
  assert.equal(states({ enquiry: enquiry({ status: "Documents in" }), replies, stage: "Documents in" }), "done done done done done now");
});

test("a deal Tom moved on by hand counts as past the agent's steps", () => {
  assert.equal(states({ enquiry: enquiry(), stage: "First meet" }), "done done done done done now");
});

test("read and scored: all done", () => {
  const steps = funnel({ enquiry: enquiry({ status: "Evaluated" }), replies: [], stage: "Documents in", evaluatedAt: "2026-12-12T00:00:00Z" });
  assert.ok(steps.every((s) => s.state === "done"));
});

test("a closed enquiry waits for nothing", () => {
  assert.ok(!states({ enquiry: enquiry({ status: "Closed", detail: "Sold" }) }).includes("now"));
});

test("Today's boxes say what a deal waits on", () => {
  const steps = (input: Partial<FunnelInput>) => funnel({ enquiry: null, replies: [], stage: null, evaluatedAt: null, ...input });
  assert.equal(bucket(steps({ enquiry: enquiry({ status: "Queued", sent_at: null }) })), "sent");
  assert.equal(bucket(steps({ enquiry: enquiry() })), "replied");
  assert.equal(bucket(steps({ enquiry: enquiry({ status: "Evaluated" }), evaluatedAt: "2026-12-12T00:00:00Z" })), "done");
});
