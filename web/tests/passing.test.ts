import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { saysPass } from "../lib/passing.ts";

const cases = JSON.parse(readFileSync(new URL("../../tests/passing_cases.json", import.meta.url), "utf8")) as { yes: string[]; no: string[] };

test("Tom is passing", () => { for (const t of cases.yes) assert.ok(saysPass(t), t); });
test("Tom is not passing", () => { for (const t of cases.no) assert.ok(!saysPass(t), t); });
