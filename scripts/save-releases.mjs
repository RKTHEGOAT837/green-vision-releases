/* Saves docs/releases.json, the copy of the releases list the download page
   uses when GitHub's API is rate-limited (60 unsigned calls an hour per
   connection). Run after every release, then commit docs/releases.json:
     node scripts/save-releases.mjs                                       */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
const a = JSON.parse(execFileSync("gh", ["api", "repos/RKTHEGOAT837/green-vision-releases/releases?per_page=30"], { encoding: "utf8", maxBuffer: 64 << 20 }));
const out = {
  note: "Fallback for index.html when the GitHub API is rate-limited. Refresh after every release: node scripts/save-releases.mjs",
  saved: new Date().toISOString(),
  releases: a.map(r => ({ tag_name: r.tag_name, draft: r.draft, prerelease: r.prerelease,
    body: ((r.body || "").match(/\b[0-9a-f]{64}\b/i) || [""])[0],
    assets: r.assets.map(x => ({ name: x.name, size: x.size, browser_download_url: x.browser_download_url })) })),
};
fs.writeFileSync(new URL("../docs/releases.json", import.meta.url), JSON.stringify(out, null, 1));
console.log("docs/releases.json:", out.releases.length, "releases, newest", out.releases[0]?.tag_name);
