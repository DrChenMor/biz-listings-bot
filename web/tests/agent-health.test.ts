import { test } from "node:test";
import assert from "node:assert/strict";
import { agentHealth } from "../lib/agent-health.ts";

const NOW = Date.parse("2026-12-17T04:00:00Z"); // noon in Perth

test("each agent's state comes from its own run log, its last step and its heartbeat", () => {
  const ok = agentHealth("Reply reader", { at: "2026-12-17T03:40:00Z", ok: true, what: "Reply reader: read 2 new replies." }, undefined, NOW);
  assert.deepEqual([ok.state, ok.ago, ok.text], ["ok", "20 min ago", "read 2 new replies."]);
  const broke = agentHealth("Deal tracker", { at: "2026-12-17T03:40:00Z", ok: false, what: "Deal tracker: broke this run" }, { at: "2026-12-17T01:00:00Z", text: "Moved" }, NOW);
  assert.equal(broke.state, "broke");
  assert.equal(agentHealth("Starter", { at: "2026-12-16T20:00:00Z", ok: true, what: "x" }, undefined, NOW).state, "idle");
  assert.equal(agentHealth("NDA checker", undefined, undefined, NOW).state, "waiting", "on call, not asleep");
  assert.equal(agentHealth("Margaret", undefined, undefined, NOW, "2026-12-17T03:58:00Z").state, "ok", "her 5-minute heartbeat");
  const step = agentHealth("Sender", undefined, { at: "2026-12-17T03:50:00Z", text: "Sent" }, NOW);
  assert.deepEqual([step.state, step.text], ["ok", "Sent"]);
  const night = Date.parse("2026-12-16T15:00:00Z"); // 11pm in Perth
  assert.equal(agentHealth("Sender", { at: "2026-12-16T11:30:00Z", ok: true, what: "Sender: x" }, undefined, night).state, "ok", "the Mac sleeps at night");
});
