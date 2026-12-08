import assert from "node:assert/strict";
import { test } from "node:test";
import { bookDetails, bookFromLink, flipbookStatus, pdfName } from "../lib/flipbook.ts";

test("links as people paste them all name the same book", () => {
  for (const pasted of [
    "https://online.fliphtml5.com/lxvrl/jtcz/#p=1",
    "https://online.fliphtml5.com/lxvrl/jtcz/",
    "https://online.fliphtml5.com/lxvrl/jtcz",
    "https://online.fliphtml5.com/lxvrl/jtcz/index.html",
    "online.fliphtml5.com/lxvrl/jtcz/#p=12",
    "  http://online.fliphtml5.com/lxvrl/jtcz/  ",
    "https://fliphtml5.com/lxvrl/jtcz/Keturah_Day_Spa_Report/",
    "https://www.fliphtml5.com/lxvrl/jtcz/",
  ]) assert.equal(bookFromLink(pasted), "lxvrl/jtcz", pasted);
  assert.equal(bookFromLink("https://online.fliphtml5.com/lxvrl/KC_Direct_Final_Report/#p=1"), "lxvrl/KC_Direct_Final_Report");
});

test("other links are not books", () => {
  for (const pasted of [
    "", "not a link", "https://online.fliphtml5.com/lxvrl/", "https://fliphtml5.com/bookcase/abcde/",
    "https://fliphtml5.com/blog/how-to-share/", "https://example.com/lxvrl/jtcz/", "https://online.fliphtml5.com.evil.com/lxvrl/jtcz/",
    "https://online.fliphtml5.com/lx%2Fvrl/jtcz/", "https://online.fliphtml5.com/../jtcz/", "javascript:alert(1)",
  ]) assert.equal(bookFromLink(pasted), null, pasted);
});

const config = 'var htmlConfig = {"bookConfig":"v01000110abc","meta":{"title":"Keturah Day Spa Report Updated April 26","pageCount":83,"pageWidth":595.32},"fliphtml5_pages":"v0100011046ca"};';

test("the book's title and page count come from its config file", () => {
  assert.deepEqual(bookDetails(config), { title: "Keturah Day Spa Report Updated April 26", pageCount: 83 });
  assert.deepEqual(bookDetails('var htmlConfig = {"meta":{"title":"  Spaced   out  "}};'), { title: "Spaced out", pageCount: null });
  assert.equal(bookDetails("<html>Not found</html>"), null);
  assert.equal(bookDetails('var htmlConfig = {"bookConfig":"x"};'), null);
});

test("the PDF is named after the book, safe for Drive", () => {
  assert.equal(pdfName("Keturah Day Spa Report Updated April 26", "lxvrl/jtcz"), "Keturah Day Spa Report Updated April 26.pdf");
  assert.equal(pdfName('IM: "Cafe" 2026/27 <final>?', "lxvrl/jtcz"), "IM - Cafe 2026-27 final.pdf");
  assert.equal(pdfName("", "lxvrl/jtcz"), "FlipHTML5 lxvrl jtcz.pdf");
  assert.equal(pdfName(null, "lxvrl/jtcz"), "FlipHTML5 lxvrl jtcz.pdf");
  assert.equal(pdfName("x".repeat(300), "a/b").length, 154);
});

const now = new Date("2026-12-05T12:00:00Z");
const row = { status: "queued" as const, problem: null, page_count: 83, pages_saved: null, asked_at: "2026-12-05T11:58:00Z", started_at: null };

test("what the desk says while a PDF is waiting or being made", () => {
  assert.deepEqual(flipbookStatus(row, now), { text: "Waiting for the bot to start", tone: "wait" });
  assert.deepEqual(flipbookStatus({ ...row, asked_at: "2026-12-05T11:20:00Z" }, now),
    { text: "Still waiting for the bot. It checks for new links every 15 minutes", tone: "wait" });
  assert.deepEqual(flipbookStatus({ ...row, status: "working", started_at: "2026-12-05T11:59:00Z" }, now),
    { text: "Making the PDF of 83 pages", tone: "wait" });
  assert.deepEqual(flipbookStatus({ ...row, status: "working", page_count: null, started_at: "2026-12-05T11:59:00Z" }, now),
    { text: "Making the PDF", tone: "wait" });
});

test("what the desk says once it's done, or if it didn't work", () => {
  assert.deepEqual(flipbookStatus({ ...row, status: "done", pages_saved: 83 }, now), { text: "Saved in the Drive folder, 83 pages", tone: "ok" });
  assert.deepEqual(flipbookStatus({ ...row, status: "done", pages_saved: 1 }, now), { text: "Saved in the Drive folder, 1 page", tone: "ok" });
  assert.deepEqual(flipbookStatus({ ...row, status: "failed", problem: "The book has no pages." }, now),
    { text: "Didn't work: The book has no pages.", tone: "warn" });
  assert.deepEqual(flipbookStatus({ ...row, status: "failed" }, now), { text: "Didn't work. Try again.", tone: "warn" });
});

test("a PDF that never finishes says so", () => {
  assert.deepEqual(flipbookStatus({ ...row, status: "working", started_at: "2026-12-05T11:00:00Z" }, now),
    { text: "The bot stopped part way. Try again.", tone: "warn" });
  assert.deepEqual(flipbookStatus({ ...row, asked_at: "2026-12-04T11:00:00Z" }, now),
    { text: "The bot hasn't picked this up. Check the FlipHTML5 run on GitHub, or try again.", tone: "warn" });
});
