// Supabase serves its database API at /rest/v1; PostgREST serves it at /. This passes one to the other, so the
// website's own Supabase client works against the test database unchanged. Local only.
import http from "node:http";

const [listen, target] = [Number(process.argv[2] ?? 54321), Number(process.argv[3] ?? 54330)];
http.createServer((req, res) => {
  if (!req.url?.startsWith("/rest/v1")) { res.writeHead(404).end("Only /rest/v1 here"); return; }
  const up = http.request({ host: "127.0.0.1", port: target, method: req.method, path: req.url.slice("/rest/v1".length) || "/", headers: req.headers },
    (r) => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res); });
  up.on("error", (e) => { res.writeHead(502).end(String(e)); });
  req.pipe(up);
}).listen(listen, "127.0.0.1");
