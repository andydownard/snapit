// Makes dist/function.ts: the whole app as one file, which is what a Railway Function runs.
// It puts src/client.html inside src/server.ts, gzipped so the file stays under Railway's size limit,
// and leaves out the page's mock mode, which is only for local work.
let html = await Bun.file("src/client.html").text();
const from = html.indexOf("/* ---------- mock ---------- */");
const to = html.indexOf("/* ---------- state ---------- */");
if (from < 0 || to < from) throw new Error("The mock section markers are missing from src/client.html");
html = html.slice(0, from) + html.slice(to);
html = html.replace('var MOCK=Q.get("mock")==="1";', "var MOCK=false;");

let src = await Bun.file("src/server.ts").text();
const marker = /^const CLIENT = .*\/\/ @inline-client$/m;
if (!marker.test(src)) throw new Error("The @inline-client line is missing from src/server.ts");
const packed = Buffer.from(Bun.gzipSync(Buffer.from(html.trimEnd() + "\n"))).toString("base64");
const lines = packed.match(/.{1,100}/g)!.join("\n"); // short lines, so the file can be read and copied
src = src.replace(marker, () => "const CLIENT = Buffer.from(Bun.gunzipSync(Buffer.from(`\n" + lines + "\n`.replace(/\\s/g, \"\"), \"base64\"))).toString();");
await Bun.write("dist/function.ts", src);
const bytes = Buffer.byteLength(src);
console.log(`dist/function.ts is ${bytes} bytes (limit 96000).`);
if (bytes > 96000) throw new Error("Too big for a Railway Function.");
