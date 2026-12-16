import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, dayLabel, groupAgenda, meetingItems } from "../lib/agenda-rules.ts";

const today = "2026-12-16";

test("a meeting gets its day and a get-ready item the day before", () => {
  const items = meetingItems([{ id: "x", name: "KC Direct", day: "2026-12-18", href: "/b/x" }], today);
  const days = groupAgenda(items, today);
  assert.equal(days[1].label, "Tomorrow");
  assert.match(days[1].items[0].title, /^Get ready for KC Direct/);
  assert.equal(days[2].items[0].title, "Meeting: KC Direct");
});

test("overdue next steps and tasks show under Today; old calendar events don't", () => {
  const days = groupAgenda([
    { day: "2026-12-12", kind: "next", title: "Send the EOI" },
    { day: "2026-12-14", kind: "calendar", title: "Old call" },
    { day: today, kind: "calendar", time: "10:00", title: "Call Simon" },
    { day: "2027-01-30", kind: "task", title: "Too far" },
  ], today);
  assert.deepEqual(days[0].items.map((i) => i.title), ["Call Simon", "Send the EOI"]);
  assert.equal(days.flatMap((d) => d.items).length, 2);
});

test("days are named plainly", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(dayLabel(today, today), "Today");
  assert.equal(dayLabel("2026-12-19", today), "Sat 19 Dec");
});
