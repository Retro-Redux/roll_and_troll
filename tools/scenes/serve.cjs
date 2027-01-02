// Development only: the game's web folder with the scene viewer beside it. node tools/scenes/serve.cjs [port]
// then open http://localhost:<port>/scenes.html. Needs scenes.json (see make.py) and, next to it, cast.json.
const http = require("http"), fs = require("fs"), path = require("path");
const roots = [__dirname, path.join(__dirname, "../../web")];
const types = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".css": "text/css", ".webp": "image/webp", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".webmanifest": "application/json" };
http.createServer((request, reply) => {
  const name = path.normalize(decodeURIComponent(new URL(request.url, "http://x").pathname)).replace(/^\/+/, "");
  const file = roots.map((root) => path.join(root, name)).find((each) => roots.some((root) => each.startsWith(root)) && fs.existsSync(each) && fs.statSync(each).isFile());
  if (!file) { reply.writeHead(404); return reply.end(); }
  reply.writeHead(200, { "Content-Type": types[path.extname(file)] ?? "application/octet-stream", "Cache-Control": "no-store" });
  fs.createReadStream(file).pipe(reply);
}).listen(Number(process.argv[2] ?? 8020));
