// Lists every REST route declared in backend controllers: [{method, path, file}].
// Usage: node scripts/nfr/routes.mjs > routes.json
import fs from "node:fs";
import path from "node:path";

const root = new URL("../../backend/src/main/java/", import.meta.url).pathname.replace(
  /^\/([A-Z]:)/,
  "$1",
);
const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (/Controller\.java$/.test(e.name)) files.push(p);
  }
})(root);

const routes = [];
const str = (args) => {
  const m = args.match(/(?:value\s*=\s*|path\s*=\s*)?\{?\s*"([^"]*)"/);
  return m ? m[1] : "";
};
for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  const cls = src.match(
    /@RequestMapping\(([^)]*)\)\s*(?:@\w+(?:\([^)]*\))?\s*)*public\s+(?:final\s+)?class/,
  );
  const base = cls ? str(cls[1]) : "";
  for (const m of src.matchAll(/@(Get|Post|Put|Patch|Delete)Mapping(?:\(([^)]*)\))?/g)) {
    routes.push({
      method: m[1].toUpperCase(),
      path: (base + (m[2] ? str(m[2]) : "")).replace(/\/+/g, "/"),
      file: path.basename(f),
    });
  }
}
console.log(JSON.stringify(routes, null, 1));
