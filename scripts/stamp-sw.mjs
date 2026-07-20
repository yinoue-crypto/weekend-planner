// stamp-sw.mjs — build-time service worker stamper.
// Reads public/sw.template.js, replaces the __SW_BUILD_ID__ placeholder with a
// timestamp-based build id, and writes the result to public/sw.js.
// Run from the repo root (process.cwd() based):
//   node scripts/stamp-sw.mjs
// Wired into the build as: "build": "node scripts/stamp-sw.mjs && next build"
import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const templatePath = path.join(root, "public", "sw.template.js");
const outPath = path.join(root, "public", "sw.js");

const template = fs.readFileSync(templatePath, "utf8");

if (!template.includes("__SW_BUILD_ID__")) {
  console.error("[stamp-sw] __SW_BUILD_ID__ placeholder not found in public/sw.template.js");
  process.exit(1);
}

const buildId = `v${Date.now()}`;

const banner =
  "// GENERATED FILE — DO NOT EDIT.\n" +
  "// Built from public/sw.template.js by scripts/stamp-sw.mjs (runs before `next build`).\n" +
  `// Build ID: ${buildId}\n`;

fs.writeFileSync(outPath, banner + template.replaceAll("__SW_BUILD_ID__", buildId));
console.log(`[stamp-sw] wrote public/sw.js (cache: weekend-planner-${buildId})`);
