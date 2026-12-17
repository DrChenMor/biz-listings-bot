import { test } from "node:test";
import assert from "node:assert/strict";
import { dial, phoneOne, phones, tidyPhone } from "../lib/phone.ts";

test("Australian numbers come out one way", () => {
  assert.equal(phoneOne("0411705913"), "0411 705 913");
  assert.equal(phoneOne("+61 8 6316 3090"), "(08) 6316 3090");
  assert.equal(phoneOne("089 315 2700"), "(08) 9315 2700");
  assert.equal(phoneOne("864789916"), "(08) 6478 9916", "the leading 0 went missing");
  assert.equal(phoneOne("+61 (0)2 9899 1999"), "(02) 9899 1999");
  assert.equal(phoneOne("1300266922"), "1300 266 922");
  assert.equal(phoneOne("131234"), "13 12 34");
  assert.equal(phoneOne("705 913"), null, "a fragment is not a number (LKBB, 17 Dec)");
});

test("several numbers are kept, each once", () => {
  assert.deepEqual(phones("0447802108; 0407 388 139; 08 6370 6444"), ["0447 802 108", "0407 388 139", "(08) 6370 6444"]);
  assert.equal(tidyPhone("0419198584 / 0419 198 584"), "0419 198 584");
  assert.equal(tidyPhone("705 913"), null);
  assert.equal(dial("(08) 6316 3090"), "+61863163090");
  assert.equal(dial("1300 266 922"), "1300266922");
});
