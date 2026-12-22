import { library, patterns } from "@handijitcom/config/eslint";

// One layer per entry (section 21): where its code runs decides what it may import, and
// scripts/verify-build.mjs checks the same on the built files.
const ENTRIES = ["sqlite", "testing"];

// One entry reaches another by its published name, never by a relative path. The preset seals
// the other layers' folders; this also refuses `../<entry>`, another entry's barrel, and the
// pure entry's own folders.
const otherEntries = (own) => ({
  group: [
    ...ENTRIES.filter((entry) => entry !== own).flatMap((entry) => [
      `../${entry}`,
      `../${entry}/*`,
    ]),
    "../shared/*",
    "../../shared/*",
    "../types/*",
    "../../types/*",
    "../index",
  ],
  message:
    "Import another entry by its published name: @handijitcom/engine-kit or @handijitcom/engine-kit/<entry>.",
});

const NO_ELECTRON = {
  ...patterns.electron,
  message:
    "The package never imports Electron: the program's data process hosts the engine.",
};

const entry = (name, environment, zod = "forbid") => ({
  environment,
  zod,
  restrict: [otherEntries(name), NO_ELECTRON],
});

export default [
  ...library({
    rootDir: import.meta.dirname,
    layers: {
      // The pure entry loads in every process: main, the data process, a preload and a page.
      index: {
        environment: "shared",
        files: ["lib/index.ts", "lib/shared/**/*.ts", "lib/types/**/*.ts"],
        zod: "forbid",
        restrict: [
          {
            group: ["@handijitcom/engine-kit", "@handijitcom/engine-kit/*"],
            message:
              "The pure entry stands alone; it depends on no other entry.",
          },
          NO_ELECTRON,
        ],
      },
      // The data process (Electron's utility process, or Node in a test): node:sqlite and files.
      sqlite: entry("sqlite", "main", "allow"),
      // An engine's tests; pure, so a test runner of any kind loads it.
      testing: entry("testing", "shared"),
    },
  }),
  {
    files: ["scripts/**/*.mjs"],
    rules: { "no-console": "off" },
  },
];
