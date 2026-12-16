import assert from "node:assert/strict";
import { test } from "node:test";
import { DESK, EDGES, NODES, connections, curve } from "../lib/agent-map.ts";
import { TEAM } from "../lib/agent-team-data.ts";

test("every agent on the team is on the map, and every line joins two places on it", () => {
  const ids = new Set(NODES.map((n) => n.id));
  for (const a of TEAM) assert.ok(ids.has(a.name), `${a.name} is missing from the map`);
  for (const e of EDGES) assert.ok(ids.has(e.from) && ids.has(e.to), `${e.from} → ${e.to}`);
});

test("the main route runs from Gmail to Tom's yes, and Maia hands jobs to the task router", () => {
  const route = EDGES.filter((e) => e.route);
  assert.equal(route[0].from, "Gmail");
  assert.ok(route.some((e) => e.from === "Reply writer" && e.to === "Tom"));
  assert.ok(connections("Maia").to.some((e) => e.to === "Task router"));
  assert.ok(connections("Tom").to.some((e) => e.to === "Maia"));
});

test("a curve starts at the edge of the first circle, not its centre", () => {
  const [a, b] = [NODES.find((n) => n.id === "Gmail")!, NODES.find((n) => n.id === DESK)!];
  const [x, y] = /^M([\d.]+),([\d.]+)/.exec(curve(a, b))!.slice(1).map(Number);
  assert.ok(Math.abs(Math.hypot(x - a.x, y - a.y) - 30) < 0.2);
});
