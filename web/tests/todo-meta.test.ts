import assert from "node:assert/strict";
import { test } from "node:test";
import { ago, todoMeta } from "../lib/todo-meta.ts";
import type { Waiting } from "../lib/waiting.ts";

const ask = (over: Partial<Extract<Waiting, { kind: "ask" }>>): Waiting =>
  ({ kind: "ask", key: "ask:1", at: "2026-12-13T01:00:00Z", action: 1, title: "x", detail: null, by: "Agent", payload: null, ...over });

test("documents read show the verdict as a tag and open the summary", () => {
  const m = todoMeta(ask({ title: "Documents read: Need more information. Check the summary", detail: "A school in East Perth" }), "/b/x");
  assert.equal(m.group, "read");
  assert.deepEqual(m.verdict, { text: "Need more info", tone: "orange" });
  assert.deepEqual(m.quick, { label: "Summary", href: "/b/x#documents", outside: false });
  assert.equal(m.sub, "A school in East Perth");
});

test("a confidentiality form is a Sign task: one tap opens the form, and the tick lets the agent move on", () => {
  const m = todoMeta(ask({ title: "Complete the NDA", payload: { kind: "nda", links: [{ url: "https://f.com/nda", purpose: "nda", label: "Sign" }] } as never }), "/b/x");
  assert.equal(m.group, "sign");
  assert.equal(m.check, "next");
  assert.deepEqual(m.quick, { label: "Open the form", href: "https://f.com/nda", outside: true });
});

test("the agent's email has no tick: Tom answers it in the email itself", () => {
  const m = todoMeta({ kind: "proposal", key: "proposal:4", at: "", draft: 4, template: "Agent reply", question: "Can I ask Jo for a call?", body: "Hi", to: "jo@x.com" }, "/b/x");
  assert.equal(m.check, "none");
  assert.equal(m.title, "Can I ask Jo for a call?");
  assert.equal(m.group, "email");
});

test("times read like a person says them", () => {
  const now = Date.parse("2026-12-13T12:00:00Z");
  assert.equal(ago("2026-12-13T11:59:30Z", now), "just now");
  assert.equal(ago("2026-12-13T11:20:00Z", now), "40 min ago");
  assert.equal(ago("2026-12-13T07:00:00Z", now), "5 h ago");
  assert.equal(ago("2026-12-11T12:00:00Z", now), "2 days ago");
});

test("a send the agent couldn't finish is Tom's task: one tap opens the listing's form", () => {
  const m = todoMeta(ask({ title: "Send follow-up 2 yourself on business2sell: a sum only a person can answer",
    payload: { kind: "send_form", message: "Hi there", links: [{ url: "https://b2s.example/1", purpose: "form", label: "Open" }] } as never }), "/b/x");
  assert.equal(m.tag, "Send it yourself");
  assert.deepEqual(m.quick, { label: "Open the listing's form", href: "https://b2s.example/1", outside: true });
});

test("a task he added for himself says whose it is, and never that an agent picks it up", () => {
  assert.equal(todoMeta(ask({ title: "Visit the shop", by: "Tom", payload: { own: true } }), "/b/x").tag, "Tom's own task");
  assert.match(todoMeta(ask({ title: "Ask for the lease", by: "Tom" }), "/b/x").tag, /the agents pick it up/);
  // A reminder is saved in the agents' name, but it's the one who set it.
  const at = "2027-01-02T01:00:00Z";
  assert.equal(todoMeta(ask({ title: "Check on it", payload: { kind: "next_step", own: true, told: { outcome: "note", by: "Chen", at } } }), "/b/x").tag, "Chen's own task");
});
