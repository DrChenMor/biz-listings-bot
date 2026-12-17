import { test } from "node:test";
import assert from "node:assert/strict";
import { blocks } from "../lib/chat-blocks.ts";

test("Maia's answers: a first line, a heading, bullets and numbers", () => {
  const b = blocks("21 deals are with Bonza: 4 active.\nActive:\n- **The Nappy Society**: Documents in\n- **Back 2 Basics**: Documents in\nNext:\n1. Read the reviews\n2. Send the questions");
  assert.deepEqual(b.map((x) => x.kind), ["p", "h", "ul", "h", "ol"]);
  assert.deepEqual(b[2], { kind: "ul", items: ["**The Nappy Society**: Documents in", "**Back 2 Basics**: Documents in"] });
});

test("old answers with pipes become tidy bullets, empty notes dropped", () => {
  const b = blocks("There are 2 deals listed with Bonza:\nFitness Studio | Passed | note:\nNappy Society | Documents in | note: 5 questions");
  assert.deepEqual(b, [
    { kind: "p", text: "There are 2 deals listed with Bonza:" },
    { kind: "ul", items: ["**Fitness Studio**: Passed", "**Nappy Society**: Documents in, 5 questions"] },
  ]);
});
