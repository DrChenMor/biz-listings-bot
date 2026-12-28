/**
 * A pretend Google for trying uploads and emails on the local test database: nothing reaches Drive or Gmail.
 * Loaded with NODE_OPTIONS=--import=<this file>. Files land in .testdb/google, emails as sent-*.txt beside them.
 * An empty file called "refuse" there makes Gmail say no; one called "drop" breaks the connection halfway.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

const DIR = fileURLToPath(new URL("../../.testdb/google/", import.meta.url));
mkdirSync(DIR, { recursive: true });
const PORT = 54340;
const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });
const meta = (id) => JSON.parse(readFileSync(`${DIR}${id}.json`, "utf8"));
const real = globalThis.fetch;

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === "string" ? input : input.url ?? String(input));
  if (!/(^|\.)googleapis\.com$/.test(url.hostname)) return real(input, init);
  const path = url.pathname;
  if (url.hostname.startsWith("oauth2")) return json({ access_token: "pretend" });
  if (path === "/upload/drive/v3/files") {
    const id = `f${Date.now()}`;
    writeFileSync(`${DIR}${id}.json`, JSON.stringify({ id, mimeType: init.headers["X-Upload-Content-Type"], ...JSON.parse(init.body) }));
    return json({}, 200, { location: `http://127.0.0.1:${PORT}/${id}` });
  }
  const file = /^\/drive\/v3\/files\/(f\d+)$/.exec(path)?.[1];
  if (file) return url.searchParams.get("alt") === "media" ? new Response(readFileSync(`${DIR}${file}.bin`)) : json({ ...meta(file), size: String(readFileSync(`${DIR}${file}.bin`).length) });
  if (path.startsWith("/gmail/v1/users/me/threads/")) {
    return json({ messages: [{ labelIds: [], payload: { headers: [{ name: "Subject", value: "NDA for you to sign" }, { name: "Message-ID", value: "<nda@example.com>" }] } }] });
  }
  if (path.endsWith("/gmail/v1/users/me/messages/send")) {
    await new Promise((done) => setTimeout(done, 1500)); // about as long as the real one
    if (existsSync(`${DIR}refuse`)) return json({ error: { message: "Pretend refusal" } }, 403);
    if (existsSync(`${DIR}drop`)) throw new TypeError("fetch failed");
    writeFileSync(`${DIR}sent-${Date.now()}.txt`, String(init.body));
    return json({ id: `m${Date.now()}`, threadId: "th-nda" });
  }
  return json({ error: { message: `The pretend Google doesn't do ${path}` } }, 404);
};

const drive = createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "PUT, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "*");
  if (req.method !== "PUT") { res.end(); return; }
  const id = /^\/(f\d+)$/.exec(req.url)?.[1];
  const parts = [];
  req.on("data", (d) => parts.push(d)).on("end", () => {
    if (!id) { res.statusCode = 404; res.end(); return; }
    writeFileSync(`${DIR}${id}.bin`, Buffer.concat(parts));
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ id }));
  });
});
// Only one of the dev server's processes gets the port; after a restart the old one may still hold it for a moment.
drive.on("error", () => setTimeout(listen, 2000).unref());
const listen = () => drive.listen(PORT, "127.0.0.1").unref();
listen();
