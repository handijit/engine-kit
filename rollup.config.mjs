import typescript from "@rollup/plugin-typescript";
import { dts } from "rollup-plugin-dts";

// One build per entry (section 21): no chunk is shared between entries. The sqlite entry reaches
// the pure one by its published name, so a program that loads both has one `EngineError` class
// and one `ENGINE_KIT_TEXTS`.
const ENTRIES = ["index", "sqlite", "testing"];

const PEERS = [
  "@handijitcom/data",
  "@handijitcom/date",
  "@handijitcom/decimal",
  "@handijitcom/tr",
  "@handijitcom/tr-codes",
  "zod",
];

// The peers (and their entries), Node's own modules and this package's entries are never
// bundled.
const isExternal = (id) =>
  id.startsWith("node:") ||
  PEERS.some((peer) => id === peer || id.startsWith(`${peer}/`)) ||
  id === "@handijitcom/engine-kit" ||
  id.startsWith("@handijitcom/engine-kit/");

// TypeScript alone downlevels to the tsconfig target; no Babel anywhere.
const ts = () =>
  typescript({ tsconfig: "./tsconfig.json", noEmitOnError: true });

const javascript = (entry) => ({
  input: `./lib/${entry}.ts`,
  external: isExternal,
  output: [
    { file: `./build/${entry}.mjs`, format: "es", sourcemap: true },
    {
      file: `./build/${entry}.cjs`,
      format: "cjs",
      exports: "named",
      sourcemap: true,
    },
  ],
  plugins: [ts()],
});

// One bundled declaration per entry, written twice: TypeScript reads the format of a
// declaration file from its extension, so the ESM entry needs a .d.mts next to the .d.ts.
const declarations = (entry) => ({
  input: `./lib/${entry}.ts`,
  external: isExternal,
  output: [
    { file: `./build/${entry}.d.ts`, format: "es" },
    { file: `./build/${entry}.d.mts`, format: "es" },
  ],
  plugins: [dts({ tsconfig: "./tsconfig.json" })],
});

export default [...ENTRIES.map(javascript), ...ENTRIES.map(declarations)];
