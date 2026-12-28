import { existsSync, readFileSync } from "node:fs";
import { brotliCompressSync, gzipSync } from "node:zlib";

// The ES module of each entry is what a bundler reads; each has a gzip budget. The files ship
// unminified with their comments (the consumer's bundler minifies), so the budgets sit a little
// above the measured size: enough to catch the pure entry bundled into /sqlite by a relative
// import (it alone is about 25 kB) or a peer copied into the build.
const BUDGETS = {
  // Measured 42.09 kB with the bank accounts of the company (2.30), and one percent.
  "build/index.mjs": 42_500,
  // Measured 47.57 kB with the added columns and the sums of a list (2.32), and one percent.
  "build/sqlite.mjs": 48_050,
  "build/testing.mjs": 9_000,
};
const ENTRIES = ["index", "sqlite", "testing"];
const OUTPUTS = [
  ...Object.keys(BUDGETS),
  ...ENTRIES.map((entry) => `build/${entry}.cjs`),
  ...ENTRIES.map((entry) => `build/${entry}.d.ts`),
];

const missing = OUTPUTS.filter((file) => !existsSync(file));
if (missing.length > 0) {
  console.error(
    `report-size: missing ${missing.join(", ")}; run "npm run build" first`
  );
  process.exit(1);
}

const formatBytes = (bytes) => `${(bytes / 1000).toFixed(2)} kB`;

const rows = OUTPUTS.map((file) => {
  const content = readFileSync(file);
  return {
    file,
    raw: content.length,
    gzip: gzipSync(content, { level: 9 }).length,
    brotli: brotliCompressSync(content).length,
  };
});

console.log("| File | Raw | Gzip | Brotli | Gzip budget |");
console.log("| --- | --- | --- | --- | --- |");
for (const { file, raw, gzip, brotli } of rows) {
  const budget = BUDGETS[file];
  console.log(
    `| \`${file}\` | ${formatBytes(raw)} | ${formatBytes(gzip)} | ${formatBytes(brotli)} | ${budget === undefined ? "" : formatBytes(budget)} |`
  );
}

const over = rows.filter(
  ({ file, gzip }) => BUDGETS[file] !== undefined && gzip > BUDGETS[file]
);
for (const { file, gzip } of over) {
  console.error(
    `report-size: ${file} is ${gzip} B gzip, over its ${BUDGETS[file]} B budget`
  );
}
if (over.length > 0) process.exit(1);
console.log("\nEvery entry is within its gzip budget.");
