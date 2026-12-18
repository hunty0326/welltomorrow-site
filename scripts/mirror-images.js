// Copies product photos listed in db/image-sources.json (local path -> original address) into public/img/p/,
// so the site serves its own copies. Files already there are skipped.
// Run by Netlify before each build, and by .github/workflows/save-photos.yml (which commits them to the repo).
//   node scripts/mirror-images.js            warn on failures (local preview)
//   node scripts/mirror-images.js --strict   fail if any photo can't be saved (Netlify / GitHub)
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const strict = process.argv.includes("--strict") || process.env.NETLIFY === "true";
const sources = JSON.parse(fs.readFileSync(path.join(ROOT, "db", "image-sources.json"), "utf8"));

(async () => {
  const todo = Object.entries(sources).filter(([local]) => !fs.existsSync(path.join(ROOT, "public", local)));
  if (!todo.length) return console.log(`Photos: all ${Object.keys(sources).length} already saved.`);
  let ok = 0; const failed = [];
  const worker = async () => {
    for (let job; (job = todo.shift()); ) {
      const [local, url] = job;
      try {
        const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
        const type = r.headers.get("content-type") || "";
        if (!r.ok || !type.startsWith("image/")) throw new Error(`${r.status} ${type}`);
        const buf = Buffer.from(await r.arrayBuffer());
        const file = path.join(ROOT, "public", local);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, buf);
        ok++;
      } catch (e) { failed.push(`${local} <- ${url} (${e.message})`); }
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  console.log(`Photos: saved ${ok}, failed ${failed.length}`);
  if (failed.length) {
    console.warn(failed.slice(0, 10).join("\n"));
    if (strict) process.exit(1);
  }
})();
