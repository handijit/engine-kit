# @handijitcom/engine-kit

[![npm version](https://img.shields.io/npm/v/@handijitcom/engine-kit.svg)](https://www.npmjs.com/package/@handijitcom/engine-kit)
[![npm downloads](https://img.shields.io/npm/dm/@handijitcom/engine-kit.svg)](https://www.npmjs.com/package/@handijitcom/engine-kit)
[![license](https://img.shields.io/npm/l/@handijitcom/engine-kit.svg)](./LICENSE)

The scaffolding every engine of Han Dijit's desktop programs is built on (`engine-stok-ve-satis`,
`engine-on-muhasebe-ve-finans` and the rest). A program is an engine plus a sector package; this
package is the contract between the two and the parts every engine would otherwise write again:
the sector package (its screens in one "Sektör" sidebar group, its settings, words, hidden core
screens and what it registers at the engine's registration points), the migration chain that
runs every package's tables in order with the sector's `paket_` tables last, the engine context
over `@handijitcom/data` with event hooks that write in the emitter's transaction, typed operation
tables and refusals for IPC, and the randomized invariant runner an engine verifies itself with. It knows no stock, no invoice and
no member: it is engine-agnostic.

- **Zero dependencies, five peers, each the one owner of its part.** `@handijitcom/data` owns
  the module migration, the data context, the journal, sample data, the store, the undo stack,
  the import pipeline, the data host and the `ServiceError` base; `@handijitcom/date` owns
  calendar arithmetic in a time zone; `@handijitcom/tr` owns the Turkish checks (phone, IBAN,
  VKN, TCKN, dotted dates) and the Turkish sort key; `@handijitcom/decimal` owns scaled
  numbers; `zod` checks an engine's inputs, and `/sqlite` has it speak Turkish. The SQLite connection and the program's components are injected; the
  package imports no Electron and no UI library, and its pure entry no Node module.
- **Three entries by environment**: `@handijitcom/engine-kit` (pure: main, the data process, a
  renderer), `/sqlite` (the data process), `/testing` (an engine's tests).
- **The sector package as decided in G2**: its screens are free, but all of them sit in one
  "Sektör" sidebar group (the engine specification's §14 rule read as "at most one top-level
  group"), each section a tabbed page; the engine sets how many sections the group may hold.
  Everything the sector names (a hidden section, a word, a registration point) must exist on
  the engine's side, so a typo fails at start-up.
- **The migration order of the data contract**: `@handijitcom/data`'s tables, then
  infrastructure → domain → connector → engine → sector, each module after the
  ones it names, all in one transaction. Another program's `paket_` tables in the file are left
  as they are (§12.2). A 1.x file's migration has its L0 phase between the two (`beforeModules`):
  the old ids mapped, the old tables set aside under `v21_` with their indexes, triggers and
  full-text index dropped (`setAsideTables`), so the packages' tables can take their names.
- **A record from its definition (HIZLI_URETIM §3.3)**: `defineRecord` declares a record's
  fields, relations, checks, list, filters, import, export, print and bulk actions once; its
  table and migration step (UUIDv7 id, version, `updated_at`, `deleted_at`, money in kuruş and
  quantities in ten-thousandths as whole numbers), its repository (add, get, a keyset list with
  search, filters and a Turkish order, change under the optimistic lock, remove into the bin and
  restore, bulk update and removal, each one undo step), its operation table with its input
  schemas, its csv and xlsx import (a dry run row by row, whole or nothing, undone by batch) and
  export come from it; `createEngineDataHost` serves every record's channels from the data
  process.
- **641 tests, 100 % coverage** of statements, branches, functions and lines; unit tests only.
- **Size** (gzip, unminified ESM): 33.9 kB pure, 25.0 kB `sqlite`, 3.2 kB `testing`.

## Table of contents

- [Requirements](#requirements)
- [Installation](#installation)
- [Quick start](#quick-start)
- [When to use it](#when-to-use-it)
- [API reference](#api-reference)
  - [`@handijitcom/engine-kit` (pure)](#handijitcomengine-kit-pure)
  - [`@handijitcom/engine-kit/sqlite`](#handijitcomengine-kitsqlite)
  - [`@handijitcom/engine-kit/testing`](#handijitcomengine-kittesting)
- [Guides](#guides)
  - [A sector package](#a-sector-package)
  - [An operation table and its refusals](#an-operation-table-and-its-refusals)
  - [A record from its definition](#a-record-from-its-definition)
  - [Verifying an engine with random worlds](#verifying-an-engine-with-random-worlds)
  - [An engine's data process](#an-engines-data-process)
  - [An engine's shell](#an-engines-shell)
- [Semantics](#semantics)
- [Bundle size](#bundle-size)
- [TypeScript](#typescript)
- [FAQ and troubleshooting](#faq-and-troubleshooting)
- [Migrating to 2.0.0](#migrating-to-200)
- [Migrating from @handijit/engine-kit](#migrating-from-handijitengine-kit)
- [Contributing](#contributing)
- [Releasing](#releasing)
- [License](#license)

## Requirements

- **Node.js 24 or newer** (`engines.node`): the sqlite entry runs on `node:sqlite`, the data
  process of a program on Electron's utility process.
- **Peers**: `@handijitcom/data` 2.6.1, `@handijitcom/date` 1, `@handijitcom/decimal` 1,
  `@handijitcom/tr` 1.1, `@handijitcom/tr-codes` 1.4 and `zod` 4 (only `/sqlite` loads it).
- The pure entry runs anywhere ES2023 and `Intl` with IANA time zones and the Turkish collation
  do.

## Installation

```bash
npm install @handijitcom/engine-kit @handijitcom/data @handijitcom/date @handijitcom/decimal @handijitcom/tr @handijitcom/tr-codes zod
```

## Quick start

A sector package composed with its engine, the program's tables migrated and a hook that writes
in the emitter's transaction:

```ts
import { DatabaseSync } from "node:sqlite";

import { defineTable } from "@handijitcom/data";
import { COMMON_COLUMNS_SQL, createStore } from "@handijitcom/data/sqlite";
import { composeSector, defineSector } from "@handijitcom/engine-kit";
import {
  createEngineContext,
  defineEngineModule,
  defineSectorModule,
  migrateModules,
} from "@handijitcom/engine-kit/sqlite";

// The renderer: the engine's sidebar with the sector's screens in one "Sektör" group.
const sector = defineSector({
  id: "lastik",
  label: "Lastikçi",
  screens: [
    { id: "lastik-oteli", label: "Lastik oteli", component: "LastikOteli" },
  ],
  terms: { product: "Lastik" },
  hide: ["counts"],
});
const program = composeSector({
  engine: {
    groups: [
      {
        id: "work",
        items: [
          { id: "products", label: "Ürünler" },
          { id: "counts", label: "Sayım" },
        ],
      },
    ],
    sectorItem: (section) => ({
      id: `sektor-${section.id}`,
      label: section.label,
    }),
    terms: { product: "Ürün" },
  },
  sector,
});
program.groups; // work (Ürünler), sektor "Sektör" (Lastikçi)
program.term("product"); // "Lastik"

// The data process: every package's tables, the sector's last.
const PRODUCT = defineTable({
  name: "product_product",
  prefix: "product_",
  class: "main",
  columns: { code: { type: "text" } },
});
const productModule = defineEngineModule({
  name: "product",
  layer: "domain",
  tables: [PRODUCT],
  steps: [
    `CREATE TABLE product_product (${COMMON_COLUMNS_SQL}, code TEXT NOT NULL)`,
  ],
});
const lastik = defineSectorModule(sector, {
  steps: [
    `CREATE TABLE paket_lastik_storage (${COMMON_COLUMNS_SQL},
       product_id TEXT NOT NULL REFERENCES product_product (id), rack TEXT NOT NULL)`,
  ],
  after: ["product"],
});
const db = new DatabaseSync(":memory:");
migrateModules(db, [lastik, productModule]); // data, product, paket_lastik

type Events = { type: "product.product.added"; id: string };
const ctx = createEngineContext<Events>(db, { actor: () => null });
const products = createStore<{ id: string }>(ctx.data, PRODUCT);
ctx.events.on("product.product.added", (event) => {
  // Runs inside the write's transaction: a throw here undoes the product too.
  ctx.journal.event({
    type: "product.product.added",
    table: "product_product",
    rowId: event.id,
    data: {},
  });
});
ctx.transaction(() => {
  const product = products.insert({ code: "205/55 R16" });
  ctx.events.emit({ type: "product.product.added", id: product.id });
});
```

## When to use it

Use it to build an engine package (`engine-<motor-slug>`) and the sector packages of its
programs: the composition of the sidebar, the migration chain, the engine context, the
operation table behind the program's IPC channels and the engine's randomized tests.

Do not use it for business rules: a stock ledger, a cash book or a work order belongs to its
`domain-*` package or to the engine. It is not a router (`@handijitcom/app-kit` draws the sidebar
and navigates), not the license (`@handijitcom/license`), not the migration runner
(`@handijitcom/data`'s `migrateModule` does each module; this package orders them) and not the
users and permissions (`@handijitcom/access`).

**Not in 0.2.0** (the rest of the catalog's row, for the next rounds): the family configuration
(one code base, a `program.config.ts` per program), preset record sets, the sample data orchestration ("örnek veriyi sil" runs `@handijitcom/data`'s
`removeSampleData` over `moduleTables` today) and typed registration points for the packages
that do not exist yet (`report`, `doc-template`, `access`, `lan` screens); until then an engine
names its points and their item types itself. Barkodlu's `pin`, `home` and the group's
`position` for `defineSector` (its brief §6.2) are not here either.

## API reference

### `@handijitcom/engine-kit` (pure)

| Name                                                                                                                                                                                                             | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `defineSector(spec)`                                                                                                                                                                                             | A sector package, checked and frozen: `id` (`[a-z][a-z0-9]*`, its tables `paket_<id>_…`), `label`, `sections`, `screens`, `settings`, `terms`, `hide`, `rename`, `points`. Every mistake is a `TypeError`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `composeSector({ engine, sector?, texts? })`                                                                                                                                                                     | The program: `groups` (the engine's, less the hidden sections, renamed, plus one "Sektör" group), `sections`, `points` (engine's items then the sector's), `settings` (the sector's group or null), `term(key)`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `sectorSettingDefaults(settings)`, `readSectorSettings(settings, stored)`, `checkSectorSettings(settings, patch, texts?)`                                                                                        | The sector's settings: defaults; stored values read leniently (a bad one is the default); a change checked strictly (`FieldIssue[]`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `createOpCaller(channels, ops, { texts? })`                                                                                                                                                                      | Calls an operation with its input parsed by the channel's schema first (a refused input is an `EngineError` `INVALID` with a field per issue).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `saved(work, options?)`, `done(work, options?)`, `answered(work, options?)`                                                                                                                                      | An operation's answer or its refusal: `{ ok: true, id }`, `{ ok: true }` (a foreign key still in use is the `CONFLICT` refusal), the operation's own answer.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `refusedWithin(transaction, work)`                                                                                                                                                                               | Runs `work` in one transaction and undoes it when it answers `{ ok: false }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `refusalOf(error, { codes? })`, `isForeignKeyError(error)`                                                                                                                                                       | A thrown `ServiceError` as a `Refusal` (codes renamed on request; anything else thrown again); SQLite's broken foreign key.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `EngineError`, `isEngineError(value)`                                                                                                                                                                            | The engines' refusal, a `ServiceError` with the codes `INVALID`, `NOT_FOUND`, `CONFLICT`, `WRONG_STATUS`, `FORBIDDEN`, `ENGINE_MODULE_OFF`, `BLOCKED`, `PERIOD_LOCKED`, `LOCKED` (widened by an engine's own); a missing record's `NOT_FOUND` carries `details.reason` `recordNotFound`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `createEventBus({ inTransaction, maxDepth? })`                                                                                                                                                                   | The same-transaction hooks: `on(type, handler)` → unhook, `emit(event)`, `count(type)`; a type is `<package>.<event>` or `<package>.<entity>.<event>`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `defineRecord(definition)`                                                                                                                                                                                       | A record declared once (HIZLI_URETIM §3.3): `id`, `module`, `class` (`main` or `document` with its `final` field), `channel`, `terms`, `fields` (each a kind: `text`, `code`, `number` with its scale (an amount also with its `currency`: a code, or `{ field }`, the choice or text field of the record that holds it; default TRY), `integer`, `boolean`, `date`, `instant`, `time-of-day`, `wall-time` (`YYYY-MM-DDTHH:MM`, the company's clock), `choice`, `ref`, `ref-list` (several ids, JSON text; a `ref` filter over it matches any of them), `rows` (a small table: typed `columns`, `maxRows`, JSON text), `phone`, `email`, `iban`, `vkn`, `tckn`; with `required`, `default`, `search`, `local`, `bond`, `readOnly`, `help`, `visibleWhen` (asked, and required, only while a choice, a yes or no or (with a list, `[0]`) a number of the record has a value; emptied when hidden; `isFieldVisible`), `specName`), `title`, `children`, `unique`, `rules`, `list` (`columns`, `defaultSort`, `filters`, `pageSize`), `import`, `export`, `print`, `bulk`, `permissions`, `sample` (`import` takes `key`, `headers` and the `duplicates` hint). Every mistake is a `TypeError`.                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `recordTable(definition, prefix)`, `recordColumns(definition, prefix)`, `recordTableName`, `refTable`, `sortColumn`                                                                                              | Its `@handijitcom/data` table declaration (`<prefix><id>`): a column per field, a code's folded key `<field>_key`, a phone's `<field>_e164`, a sortable text's Turkish sort key `<field>_sort`, the searched fields, a document's final field, a bond field's column as a bond column (`link`: the save writes it with the store's `link`, on a final document too; a changed non-bond field of one stays `DOCUMENT_FINAL`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `recordSchemas(definition, texts?)`                                                                                                                                                                              | Its channels' Standard Schemas (no Zod): `input`, `query`, `id`, `version`, `bulkUpdate`, `bulkRemove`, `importRequest`, `batchId`, `print`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `checkRecordInput(definition, input, { only?, partial?, texts? })`, `checkRecordQuery(definition, query, texts?)`, `normalizeValue(field, value, texts?)`, `columnValues(columns, values)`, `fieldDigits(field)` | A save's input read field by field (issues, never a throw), a list query with its defaults, one value normalised by its kind, the columns a row is written to, a number field's digits.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `readCell(field, cell, options?)`, `writeCell(field, value, options?)`, `exportKind(field)`                                                                                                                      | A spreadsheet cell as a field's value (Turkish numbers rounded to the scale with a warning, Evet/Hayır, `GG.AA.YYYY`, an option by its label, a reference by its display text, a `rows` field in its text form or JSON) and back (data contract §4.4).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `recordChannels(definition, texts?)`, `recordChannelNames(definition)`                                                                                                                                           | Its channels, `<channel>:list`, `get`, `save`, `remove`, `restore`, and as declared `bulk-update`, `bulk-remove`, `export`, `import-preview`, `import-commit`, `import-undo`, `print`, each with its input schema.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `recordChannelRules(definition)`, `recordImportFields(definition, text?)`                                                                                                                                        | What `@handijitcom/access`'s `defineChannelRules` and `@handijitcom/data`'s `suggestMapping` take.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `serviceRecordOps(definition, service, { track, emit?, isModuleOn?, text?, texts?, transaction?, batches?, refs?, timeZone?, maxRows? })`                                                                        | A record's operation table over the service that owns its rows (a domain package's table): `<channel>:list`, `get`, `save`, `remove`, `restore` served by the service's `list` (by offset), `get`, `save`, `remove` and optional `restore`, each input read by its channel's schema; `recordChannelRules` guards them unchanged. A write is one undo step (`track`) and raises its event in its transaction (`emit`); a refusal is answered as `recordOps` answers it (data codes such as `VERSION_CONFLICT` as they are, a foreign key still held as `CONFLICT`, `ENGINE_MODULE_OFF`); no `restore`: `WRONG_STATUS` (`restoreByUndo`). A `save` that may be asked back (`service.asks`) reads `save.accept`, the questions answered with yes; a yes sent to any other is refused (`acceptUnread`). An import's rows are asked the same way: the report tells each question once (`asks`), the request's `accept` answers it for the rows that ask, and a commit is refused until then. When the definition declares them it also serves `export` (every row, `service.pageSize` at a time, default 500; more than `maxRows` are refused, never cut; cells by `recordExportTable`, a reference's text through `refs(record)`) and the import (`import-preview`, `import-commit`, `import-undo` by `recordImportCore`: the key and a reference found by the service's search, compared folded; each row saved through `save` in a savepoint of `transaction`; the batch kept in `batches`, e.g. `EngineWorld.serviceImports`; the undo goes back through `remove` and `save`). An import without `transaction`, a bulk action or a print is a `TypeError`. |
| `exportTooLong(texts, max)`, `MAX_EXPORT_ROWS`                                                                                                                                                                   | The refusal of an export longer than its limit (`INVALID`, reason `exportTooLong`), for a list of your own; the limit an export has by default (none in practice).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `ENGINE_ERROR_CODES`                                                                                                                                                                                             | The shared refusal codes as a list; `EngineErrorCode` is its type.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `inputSchema(check)`, `parseInput(schema, input, { owner?, texts? })`                                                                                                                                            | A Standard Schema over a check, without a library; an input read by any Standard Schema or refused as `INVALID` with a field per issue.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `engineChannels({ records?, operations?, internal? })`                                                                                                                                                           | An engine's channels with the access of each: `all`, `writes` (what a read-only program refuses), `internal`, `access`. A channel named twice is a `TypeError`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `ENGINE_KIT_OPERATIONS`, `ENGINE_KIT_INTERNAL_CHANNELS`, `SETTINGS_CHANNELS`, `FIRST_RUN_CHANNELS`, `SETUP_CHANNELS`, `SEARCH_CHANNELS`, `TRANSFER_CHANNELS`, `SAMPLE_CHANNELS`                                  | The channels of the package's own operations under their common names, and the access of each.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `checkProfile({ menu, modules }, { owner?, knownModules?, knownItems?, moduleNeeds?, menuModules?, first?, last? })`                                                                                             | The part of a program's profile every engine checks: "Bugün" first, "Raporlar" last, nothing twice, each module and menu item with the module it needs.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `createTerms(words, { forms?, optionalForms? })`                                                                                                                                                                 | An engine's words under a sector's: `all`, `lookup`, `of`, `gaps`, `assertComplete`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `localizeTexts(texts, term)`                                                                                                                                                                                     | Sentences with `{term:<key>}` and `{lower:<key>}` filled, at any depth and in what a function answers.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `readablePhone(value)`                                                                                                                                                                                           | A phone as people read it; one that is not Turkish as typed, an empty one null.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `ENGINE_KIT_TEXTS`                                                                                                                                                                                               | Every sentence a user reads, in Turkish; each function takes `texts` to replace any of them.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

Types: `Sector`, `SectorSpec`, `SectorSection`, `SectorScreen`, `ResolvedSection`,
`SectorSetting`, `SectorSettingValue`, `SectorSettingsGroup`, `RegistrationItem`,
`RegistrationPoints`, `NavItemLike`, `NavGroupLike`, `EngineShell`, `ComposeSectorOptions`,
`ComposedSector`, `StandardSchema`, `StandardResult`,
`StandardIssue`, `SchemaInput`, `SchemaOutput`, `ChannelSpec`, `ChannelMap`, `Op`, `OpInput`,
`OpResult`, `OpsOf`, `OpCaller`, `OpCallerOptions`, `Refusal`, `AnswerOptions`,
`EngineErrorCode`, `EngineEvent`, `EventBus`, `EventHandler`, `EventBusOptions`,
`EngineKitTexts`, `RecordDefinition`, `FieldDef`, `FieldKind`, `FieldKindName`, `FieldMap`,
`FieldValue`, `TextRef`, `NumberScale`, `CodeSequence`, `FilterDef`, `FilterKind`, `FilterValue`,
`ListColumn`, `RecordSort`, `RowOf`, `RowInput`, `RecordRowBase`, `RuleContext`,
`SampleContext`, `RecordQuery`, `RecordPage`, `RecordAnswer`, `RecordVersion`,
`RecordBulkUpdate`, `RecordBulkReport`, `RecordImportRequest`, `RecordImportChoice`,
`RecordImportCandidate`, `RecordImportRow`,
`RecordImportReport`, `RecordImportCommit`, `RecordImportUndo`, `RecordExportTable`,
`RecordPrintRequest`, `RecordPrintModel`, `RecordClient`, `RecordColumn`, `RecordColumnRole`,
`RecordSchemas`, `CheckedQuery`, `CheckedInput`, `CheckInputOptions`, `StoredValue`,
`ColumnValue`, `ValueResult`, `CellResult`, `ReadCellOptions`, `WriteCellOptions`,
`RecordAction`, `RecordChannelNames`, `RecordChannels`, `RecordRequirement`, `RecordService`,
`RecordServiceRow`, `RecordServiceQuery`, `RecordServiceSave`, `RecordServiceEvent`,
`ServiceRecordOpsOptions`, `ChannelAccess`, `EngineChannels`, `EngineChannelsSpec`,
`ProgramProfile`, `CheckProfileOptions`, `EngineTerms`, `TermWords`, `CreateTermsOptions`,
`ParseInputOptions`, `SearchHit`.

### `@handijitcom/engine-kit/sqlite`

| Name                                                                                                                                                                                          | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `defineEngineModule({ name, layer, tables?, steps, adopt?, after?, files? })`                                                                                                                 | A package's tables as a module of the chain: `name` the catalog's short name (its prefix `<name>_`), `layer` `infrastructure`, `connector`, `domain`, `engine` or `sector`; its `<name>_schema` declaration added.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `defineSectorModule(sector, { tables?, steps, adopt?, after?, files? })`                                                                                                                      | The sector's module, `paket_<id>`, layer `sector`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `orderModules(modules)`                                                                                                                                                                       | The migration order: after what each names, otherwise the data contract's layer order, otherwise as given; duplicates, dependencies on a higher layer and cycles are `TypeError`s.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `migrateModules(db, modules, { transaction?, beforeModules? })`                                                                                                                               | `@handijitcom/data`'s tables, then `beforeModules(db, transaction)` (the L0 phase), then each module, in one transaction: `[{ name, from, to }]`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `setAsideTables(db, { tables, prefix })`                                                                                                                                                      | The L0 phase's rename: each table `<prefix><name>`, its indexes and triggers dropped, each virtual table (a full-text index) dropped, all or none: `{ renamed, droppedIndexes, droppedTriggers, droppedVirtualTables }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `moduleTables(modules)`                                                                                                                                                                       | A `TableRegistry` of every table: data's, then the modules' in migration order.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `foreignSectorTables(db, modules)`                                                                                                                                                            | The `paket_` tables in the file no module owns (another program's data).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `createEngineContext(db, options?)`                                                                                                                                                           | `{ db, data, now, actor, journal, transaction, inTransaction, events }` for one open file; the options are `@handijitcom/data`'s context options and `maxEventDepth`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `recordModuleStep(definition, prefix)`                                                                                                                                                        | A record table's first migration step: `CREATE TABLE` with the common columns and each field's, a live-rows unique index per code and unique group, an index per reference and one for the default order.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `createRecordRepository(context, definition, { prefix, undo?, batches?, text?, timeZone?, maxRows?, texts? })`                                                                                | A record's data side: `list` (keyset page, search, filters, Turkish order, the bin), `get`, `save` (add or change under the version), `remove`, `restore`, `bulkUpdate`, `bulkRemove`, `exportTable`, `importPreview`, `importCommit`, `importUndo`, `print`, `sampleSeeder`; every write one undo step, `<engine>.<record>.saved` (`removed`, `restored`) raised in its transaction.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `recordOps(repository, { isModuleOn?, texts? })`                                                                                                                                              | Its operation table, one operation per channel; a module turned off refuses each as `ENGINE_MODULE_OFF`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `defineRecordsModule({ name, prefix, records, tables?, steps?, after? })`                                                                                                                     | An engine's records as one `engine` module: every record's table made by the first step, the hand-written forward steps after it; `tables` declares the engine's other tables (`settingTable(prefix).table`), which `steps` make.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `companyLogoUrl(data)` (1.10)                                                                                                                                                                 | The company's logo as a printout embeds it (`data:image/…;base64,…`) or null: a document's renderer passes it as doc-template's `company.logo`. The host answers `COMPANY_CHANNELS.logo` and `COMPANY_CHANNELS.saveLogo` (Ayarlar › Firma "Logo yükle").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `operationTable(world, module, specs)`, `operation(spec)`                                                                                                                                     | A module's hand-written operations: the module off, the input's schema, the transaction or undo step, a refusal answered (`{ ok: true, value }` or a `Refusal`). `world` is `{ isModuleOn, track, transaction, texts? }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `settingTable(prefix)`, `createSettingStore(data, { table, columns?, defaults?, texts? })`                                                                                                    | The `<engine>_setting` table's declaration and step; the settings of an open file (`read`, `entry`, `save`) over it or an engine's own table.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `settingsOps(world, { settings, schemaOf?, bankAccounts?, terms?, module?, channels? })`                                                                                                      | `core.settings.get`, `core.settings.save` (a schema per key), `core.terms.get`. Checks the company's bank accounts (`BANK_ACCOUNTS_SETTING`) and offers the till's own (`bankAccounts`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `firstRunOps(world, { data, settings, hasRecords, marker?, module?, channels? })`                                                                                                             | `shell.firstRun`, `shell.firstRun.done`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `setupOps(world, { settings, ops, clock, undo, script, options?, marker?, module?, channels? })`                                                                                              | `shell.setup`: writes the program's ready lists into a new file through the engine's operations, once, for the options chosen at the first start; a refused script leaves nothing behind.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `searchOps(world, { sources, scan?, perSource?, module?, channels? })`                                                                                                                        | `shell.search` over the engine's sources, `shell.scan.route` over its routes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `transferOps(world, { exports, imports, ops, journal, term, module?, channels? })`                                                                                                            | `transfer.export.tables`, `transfer.import.kinds`, `transfer.integrity`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `sampleOps(world, { data, script, ops, registry, clock, undo, extra?, alsoCleared?, keep?, afterClear?, module?, channels? })`                                                                | `sample.status`, `sample.load`, `sample.clear`, each with `rows`: the sample records (a number series, a derived total and a setting go with them, uncounted). A sample record a row of the business's own leans on stays whole and is counted in `kept` (2.17); `keep: { parts, followers, loose }` names the engine's own tables.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `readRemoval({ data, registry, parts?, customer?, loose?, roles?, blockers? }, { type, id })`                                                                                                 | What would go with a customer (`contact`) or a vehicle or device (`object`), read only (ORTAK.md section 7); null when the record is not there. `counts` per table, `objects`, `photos`, `files`, `documents`, `payments`, `accounts` (what each till loses and has left), `remaining` (planned instalments), `otherCustomers`, `stays`, `blockers` and a `token` that changes with any of them. A customer keeps the vehicles somebody else's work was done on; a card with another duty (supplier, staff, payer) stays and only its customer's side goes; a payer's invoice stays and loses its tie. Rows no rule names are a blocker, so nothing is lost unseen.                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `removeRecord({ ...readRemoval's options, removeMoney, removeLedger, afterRemove?, undo, texts? }, { type, id, token, reason? })`                                                             | Removes a customer or a vehicle with everything `readRemoval` counted, in one transaction, for good: nothing is written against it, what stays loses only its tie, and no undo takes it back (`undo` is emptied). `removeMoney` is `@handijitcom/domain-treasury`'s `removePartyMoney`, `removeLedger` `@handijitcom/domain-party`'s `store.removeLedger`; `afterRemove({ rowIds })` rebuilds what no row names (a stock's balances). Refuses with `CONFLICT` (`removalChanged`) when the records changed since the reading, and `BLOCKED` (`removalHeld`, `details.blockers`) while something holds it. The files on disk are left to `@handijitcom/domain-attachment`'s `pruneFiles`, after the transaction.                                                                                                                                                                                                                                                                                                                                                                                        |
| `defineSchema(prefix, tables)`, `defineSectorSchema(sector, tables)`, `column`                                                                                                                | An engine's own tables, each column written once (`column.required`, `column.ref("shop_client")`, `column.scaled("kurus")`; one of its own as `{ sql, spec }`, `$` its name): `{ sql, table, tables }`, the migration step with the settings table first, the declarations by short name for the store, and in order. A `SchemaTable` names its `class`, `columns`, `search`, `unique`, `uniqueUnreversed`, `index`, `checks`, a derived table's `key`, and `raw` statements (`$` the table). `defineSectorSchema` makes a program's `paket_<sector>_` tables, without a settings table.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `createCompanyClock(data, { timeZone? })`                                                                                                                                                     | The company's `now` and `today`, moved by `shifted` and `at` while a sample writes its past.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `createDailyCounter(data, { key, today, prefix?, width?, node? })`                                                                                                                            | A number that starts at 1 every company day: `next`, `last`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `companyLetterhead(data)`                                                                                                                                                                     | The company's identity in the shape a printout's theme takes, its logo included, the address with its postal code, district and city.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `tableRecord(data, { table, select, write, saved?, canRemove?, removed?, … })`, `tableView`, `replaceChildren`                                                                                | The `RecordService` of an engine's own table, for `serviceRecordOps`: list with search, `filters`, `sorts` and `booleans`, card with `read`, save, removal, restore, and `keys`, the indexed columns an import finds a value in. `tableView`: the reading half alone. `replaceChildren(data, table, parent, keys, rows)`: child rows made those given, a kept one keeping its id.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `searchClause`, `inClause`, `flagClause`, `rangeClause`, `allOf`, `readPage`; `fieldOf`, `textOf`                                                                                             | A list's SQL (search, filter, page with its count), the LEFT JOINs its clause does not use left out of the count, which stops at `countLimit` when given); a save's field over the stored one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `withColumns(record, { columns, read, of?, sorted? })`, `columnReader(data, sql, shown?)`, `workText`                                                                                         | The columns a list has beside its record, read once for each page (never by row) in the list, the card and the export; a `TypeError` when the list is asked to order by one it only knows for the page.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `list.totals` (definition), `totals` (`tableView`, `tableRecord`, `RecordService`), `readTotals`                                                                                              | The count and the sums over every record the search and the filters find, in one read: channel `<channel>:totals`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `createEngineDataHost({ engine, modules, records, operations?, sector?, isModuleOn?, databaseFile?, text?, timeZone?, now?, attachments?, encrypted?, takenWhenFull?, onRestored?, texts? })` | `@handijitcom/data`'s data host over the engine's migration chain (the sector's modules last): per open file an engine context, one undo stack, one import batch store, a repository per record and the operation table (every record's channels, each input read by its schema first, then the engine's and the sector's own operations; a name taken twice is refused). A fault a zod schema has no sentence of its own for is said in `texts` (Turkish), never in zod's English. The manifest counts each record's live rows. Every module's `files(db)` and the engine's `attachments(db)` name the files the data refers to, with the name the user knows (`{ name, label }`): `createBackupService` packs them, and says which one is missing. `takenWhenFull` names the channels whose writes a full encrypted file still takes (data 2.17): the day's start and what destroys records. The world also carries `serviceImports`, the import batches `serviceRecordOps` keeps, `ops`, the live operation table for `sampleOps` and `transferOps`, and `writeCopy()` for a disposal's last step. |

Types: `EngineModule`, `EngineModuleSpec`, `EngineLayer`, `ModuleMigrationReport`,
`MigrateModulesOptions`, `BeforeModules`, `SetAsideOptions`, `SetAsideReport`,
`EngineContext`, `EngineContextOptions`, `RecordRepository`, `RecordRepositoryOptions`, `RecordImportStep`,
`RecordsModuleSpec`, `EngineDataHostOptions`, `EngineDataSummary`, `EngineOperations`,
`EngineWorld`, `RecordRepositories`, `SectorData`,
`RecordOps`, `RecordOpsOptions`, `OperationSpec`, `AnyOperationSpec`, `OperationAnswer`,
`OperationTable`, `OperationWorld`, `SettingTable`, `SettingEntry`, `SettingStore`,
`SettingStoreOptions`, `SettingsOpsOptions`, `FirstRunOpsOptions`, `FirstRunState`,
`SearchSource`, `ScanRoute`, `SearchOpsOptions`, `TransferOpsOptions`, `TransferImportKind`,
`SampleCall`, `SampleScript`, `SampleScriptContext`, `SampleOpsOptions`, `ClearedSample`,
`CompanyClock`, `DailyCounter`, `DailyCounterOptions`, `DailyNumber`, `CompanyLetterhead`,
`Clause`, `TableRecordSpec`, `TableViewSpec`, `TableView`, `TableChange`.

### `@handijitcom/engine-kit/testing`

| Name                                                                      | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createRandom(seed)`                                                      | A seeded generator of numbers in [0, 1) (mulberry32).                                                                                                                                                                                                                                                                                                                                                                                                          |
| `generateSteps({ seed, length, ops, draws? })`                            | A world's steps: `{ op, draws }`, an operation listed twice drawn twice as often.                                                                                                                                                                                                                                                                                                                                                                              |
| `runWorld({ steps, setup, exec, invariants, teardown?, log? })`           | Runs the steps and checks every invariant after each; `{ at, violation }` of the first broken promise (a throw is one).                                                                                                                                                                                                                                                                                                                                        |
| `checkInvariants(invariants, world)`                                      | Every problem as `<name>: <problem>`.                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `shrinkSteps(steps, run)`, `violationKind(violation)`                     | The shortest world that breaks the same promise (delta debugging).                                                                                                                                                                                                                                                                                                                                                                                             |
| `checkWorlds({ seeds, length, ops, draws?, run })`                        | A world per seed; a report with the shrunk replay per failure, empty when every promise held.                                                                                                                                                                                                                                                                                                                                                                  |
| `createTransactionAudit(db)`                                              | `connection`, `transaction(base)`, `measure(name, work)`, `findings`: an operation that writes outside a transaction or opens two is a finding.                                                                                                                                                                                                                                                                                                                |
| `auditDialogs({ pages, reads? })`                                         | One line per dialog that drops what is typed in it without a question: ui's own `FormDialog`, and a `Modal` with fields; empty when every form is app-kit's `WriteFormDialog`. `reads`: files whose `Modal` holds a field and drops nothing.                                                                                                                                                                                                                   |
| `auditRecordFields({ records, pages, elsewhere? })`                       | What a record keeps and no screen asks for, `record.field` each; empty when every writable field is in a form. An optional `rows` field must be named in a dialog's `fields`: app-kit leaves it out otherwise. `elsewhere`: fields a package's own page writes.                                                                                                                                                                                                |
| `auditSampleRemoval({ data, registry, clear, holders?, apart?, loose? })` | Clears the sample (`clear`: the engine's `sample.clear`) on a file the business has used, and names what that broke, a sentence each: a link to a row that went, a record that stayed without its amounts (add the table to `keep.parts`), a balance that is not its movements' sum. `holders`: the engine's people and things, whose sample amounts may go though they stay; `apart`: links of rows that may go. `expect(auditSampleRemoval(…)).toEqual([])`. |
| `dataTables(db)`                                                          | The names of the tables that keep rows: no full-text index, no table of its own, none of SQLite's. For a test that compares a whole file before and after a step.                                                                                                                                                                                                                                                                                              |
| `auditEngineChannels({ channels, operations, pages?, names? })`           | One line per channel the list, the data process (`EngineWorld.ops`, every module on) and the screens' source disagree on, and per write that runs in no transaction; empty when they agree. `names`: settings, events and outputs that only look like channels.                                                                                                                                                                                                |
| `watchTransactions(db)`                                                   | For an engine's test world, over `EngineWorld.db.raw`: `measure(channel, work)` throws when the operation wrote outside a transaction or in two of them, so that a fault halfway leaves nothing of it.                                                                                                                                                                                                                                                         |
| `watchScans(db, tables)`                                                  | For an engine's test world, over `EngineWorld.db.raw`: `findings()` names each query that read the whole of a table that grows, `table: query`, from SQLite's plan. `expect(watch.findings()).toEqual([])`.                                                                                                                                                                                                                                                    |

Types: `WorldStep`, `WorldResult`, `Invariant`, `GenerateStepsOptions`, `RunWorldOptions`,
`CheckWorldsOptions`, `AuditedConnection`, `TransactionAudit`, `TransactionWatch`, `ScanWatch`, `ChannelAuditOptions`.

## Guides

### A sector package

A program's `src/sector/` declares the package once and gives each process its half: the
renderer composes the sidebar, the data process migrates the tables.

```ts
// src/sector/sector.ts (pure)
export const SECTOR = defineSector<ComponentType, EnginePoints>({
  id: "lastik",
  label: "Lastikçi",
  sections: [
    { id: "saklama", label: "Lastik oteli" },
    { id: "katalog", label: "Ebatlar" },
  ],
  screens: [
    { id: "otel", label: "Raflar", section: "saklama", component: Raflar },
    { id: "teslim", label: "Teslim", section: "saklama", component: Teslim },
    { id: "ebat", label: "Ebatlar", section: "katalog", component: Ebatlar },
  ],
  settings: [
    {
      key: "raf_sayisi",
      label: "Raf sayısı",
      kind: "number",
      default: 40,
      min: 1,
      integer: true,
    },
  ],
  terms: { product: "Lastik" },
  hide: ["seri-lot"],
  rename: { products: "Lastikler" },
  points: {
    reports: [
      { id: "lastik.otel-doluluk", label: "Otel doluluğu", run: dolulukRaporu },
    ],
  },
});

// The engine's renderer: one "Sektör" group, a section a tabbed page.
const program = composeSector({
  engine: {
    groups: ENGINE_GROUPS, // @handijitcom/app-kit ShellNavGroup<Route>[]
    sectorItem: (section) => ({
      id: `sektor-${section.id}`,
      label: section.label,
      route: { view: "sector", section: section.id },
    }),
    points: ENGINE_POINTS,
    terms: ENGINE_TERMS,
    maxSections: 2, // the engine's rule
    sectorGroup: { before: "system" },
  },
  sector: SECTOR,
});
// <AppShell groups={program.groups} … />

// src/sector/data.ts (the data process)
export const SECTOR_MODULE = defineSectorModule(SECTOR, {
  tables: [PAKET_LASTIK_SLOT],
  steps: [`CREATE TABLE paket_lastik_slot (${COMMON_COLUMNS_SQL}, …)`],
  after: ["product"],
});
```

The sector's settings are stored by the engine as JSON; `readSectorSettings` reads them back
with defaults for anything missing or no longer valid, `checkSectorSettings` checks a change
before it is saved.

### A 1.x file: the L0 phase

A program whose 1.x file holds tables under the names its packages now take (Stok Takip 1.0's
`product_axis`, `stock_summary`, `print_job`) migrates it with an L0 phase, in the chain's one
transaction, after `@handijitcom/data`'s tables (so `data_legacy_map` is there) and before every
package's:

```ts
migrateModules(db, MODULES, {
  beforeModules: (db) => {
    // 1. The old ids, under the 1.x names (the id's seed holds the table's name).
    mapLegacyIds(db, {
      companyId,
      table: "document",
      oldestAt,
      rows: documentRows,
    });
    // 2. The 1.x program tables aside; package tables (lan_*, connect_*, accounting_export) stay.
    setAsideTables(db, { tables: V21_PROGRAM_TABLES, prefix: "v21_" });
  },
});
// 3. The packages' copies read v21_*, then the program drops v21_*.
```

`setAsideTables` drops the indexes and triggers of each table it renames (SQLite keeps their
names on a rename, and `stock_summary_quantity_idx` is a name `domain-stock` makes again) and
each virtual table it is given (`product_search`, with its shadow tables). Another table's
reference to a renamed one follows it. Anything that throws undoes the chain, the L0 phase's
work too.

### An operation table and its refusals

The channels' schemas (Zod 4 or any Standard Schema) type the table, and every save answers a
refusal instead of throwing across IPC:

```ts
const channels = {
  "products:save": { input: productInput, output: saveResult },
  "products:remove": {
    input: z.object({ id: z.string() }),
    output: actionResult,
  },
} as const;

const ops = {
  "products:save": (input) => saved(() => products.save(input)),
  "products:remove": ({ id }) => done(() => products.remove(id)),
} satisfies OpsOf<typeof channels>;

// A local network device's write, a script, a test: parsed exactly as IPC parses it.
const call = createOpCaller(channels, ops);
call("products:save", untrustedInput);
```

### A record from its definition

A record is declared once; its table, checks, list, import, export, print, bulk actions and
channels come from the declaration (HIZLI_URETIM §3.3). Only the domain's own rule is written
by hand:

```ts
import {
  defineRecord,
  recordChannels,
  recordTable,
} from "@handijitcom/engine-kit";
import {
  createEngineContext,
  createRecordRepository,
  defineEngineModule,
  migrateModules,
  recordModuleStep,
  recordOps,
} from "@handijitcom/engine-kit/sqlite";

const PRODUCT = defineRecord({
  id: "product",
  module: "stok",
  class: "main",
  channel: "products",
  terms: { one: "product", many: "product.plural" },
  fields: {
    code: { kind: "code", label: "Ürün kodu", required: true, search: true },
    name: {
      kind: "text",
      label: { term: "product" },
      required: true,
      search: true,
    },
    price: { kind: "number", label: "Satış fiyatı", scale: "price4", min: 0 },
    active: { kind: "boolean", label: "Satışta", default: true },
  },
  title: "name",
  rules: (row) =>
    row.price === 0 ? [{ field: "price", message: "Fiyatı girin." }] : [],
  list: {
    columns: [{ field: "code" }, { field: "name" }, { field: "price" }],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Satışta", field: "active", kind: "boolean" },
    ],
  },
  import: { key: "code", headers: { code: ["stok kodu"] } },
  bulk: { update: ["price", "active"], remove: true },
  permissions: { read: "products.read", write: "products.write" },
});

// The engine's module: the table and its first migration step.
const stock = defineEngineModule({
  name: "stocksales",
  layer: "engine",
  tables: [recordTable(PRODUCT, "stocksales_")],
  steps: [recordModuleStep(PRODUCT, "stocksales_")],
});
migrateModules(db, [stock]);

// The data process: the repository and its operation table.
const products = createRecordRepository(createEngineContext(db), PRODUCT, {
  prefix: "stocksales_",
  undo, // createUndoStack(context.data, { tables: moduleTables([stock]) })
  batches, // createImportBatchStore(database) from @handijitcom/data/node
});
const ops = recordOps(products, { isModuleOn });
const channels = recordChannels(PRODUCT); // spread into the engine's contract

products.save({ code: "SU-1", name: "Şişe su", price: 45000 });
products.list({ search: "şişe", sort: { field: "price", direction: "desc" } });
```

A record's `channel` is its channel names' base; ORTAK §10 names it `module.record`
(`channel: "party.account"` gives `party.account:list`, `party.account:save` …): one part or two
joined by one dot, each lower-case letters, digits and `-`.

A record whose rows a domain package owns (its table is not the engine's `<prefix><id>`) keeps
its definition and serves the same channels over that package's service:

```ts
import { serviceRecordOps } from "@handijitcom/engine-kit";

const accountOps = serviceRecordOps(ACCOUNT, party.accounts, {
  track: (label, work) => undo.track(label, work),
  emit: (event, row) =>
    context.events.emit({ type: `service.account.${event}`, row }),
  isModuleOn,
});
```

A phone field keeps a Turkish number in E.164 (data contract §6): a save and an import read it
with `@handijitcom/tr`'s `normalizePhone`, so "0532 123 45 67", "+90 532 123 45 67",
"532 123 45 67" and "0090 532 123 45 67" are all stored as `+905321234567` (in the field and in
`<field>_e164`); a number it does not read (a foreign number, a short code) is `INVALID` on the
field ("Bu alana geçerli bir telefon numarası girin."). A search that is a whole Turkish number
finds the record in any of these forms. The export writes it as people write it (`formatPhone`,
"0532 123 45 67"), which the import reads back to the same value.

A save is refused with the fields to correct: a value its field refuses or a required field
left empty (`INVALID`), a code or unique group another live record holds (`CONFLICT`), a
reference to a record that is not live and what `rules` says (`INVALID`), a stale version
(`VERSION_CONFLICT`). A list is a keyset page: empty values last in either direction, a text by
its Turkish sort key, a cursor bound to its order and query. The import reads csv and xlsx rows
(`@handijitcom/data/sheet`), maps them (`recordImportFields` and `suggestMapping`), reports a dry
run row by row (each row through the save's own checks), commits the whole file or nothing and
takes a batch back unless someone changed its records since.

A row that would add a record names the live records it is like (`candidates`: `{ id, fields,
title }`), so a file imported twice shows it instead of doubling. They are found by a duplicate
hint (`import: { duplicates: ["phone", "vkn"] }`, the fields a code, a phone, an e-mail, an IBAN, a
VKN or a TCKN, compared in the stored form), with a hint also by the same title when no hint field
says otherwise, and without one by every value the row gives. `repeats` names the earlier row of
the same file a row repeats, `isLikelySame` a row that says nothing new, `isUnchanged` an update
that changes nothing. The request's `choices` (`{ row, action: "new" | "skip" }` or `{ row, action:
"update", id }`, by the sheet's row number) add the row anyway (the engine's default; app-kit's
wizard skips what `isLikelySame` marks), update one of its candidates or leave it out; an id that
is not a candidate is the row's issue.

```ts
const report = accounts.importPreview(request);
// report.rows[0].candidates: [{ id: "…", fields: ["phone", "name"], title: "Ali" }]
accounts.importCommit({
  ...request,
  choices: [{ row: 2, action: "update", id: "…" }],
});
```

A `rows` field is a small table inside the record (a prim rule's stage shares). Its `columns`
are its sub-fields, each a `text`, `number`, `integer`, `boolean`, `date`, `time-of-day`,
`choice` or `ref` with the checks of that kind and `required` per row; `maxRows` (1 to 1000) defaults to 100. The value is a list of rows, each with every column (an empty one null, a boolean false),
kept as JSON text; a refused cell names its row and column (`2. satır, Yüzde: En çok 100
girin.`). A cell of the export writes it in the text form, rows separated by `;` and a row's
cells by `|` in the columns' order (`Kabul | 20; Onarım | 80`, a number with a decimal comma, a
day as `GG.AA.YYYY`, an option by its label), or as JSON when a text holds a `;` or a `|`; the
import reads both. A `ref` column (a set's services, a recipe's materials) names a record as a `ref` field
does: the export writes its display text, the import finds it. It is never searched, filtered, sorted, a unique key or the import key.

```ts
stage_shares: {
  kind: "rows",
  label: "Aşama payları",
  columns: {
    stage: { kind: "choice", label: "Aşama", required: true, options: STAGES },
    percent: { kind: "number", label: "Yüzde", scale: "pct2", min: 0, max: 10000 },
  },
},
// row.stage_shares: [{ stage: "kabul", percent: 2000 }, { stage: "onarim", percent: 8000 }]
```

### Verifying an engine with random worlds

```ts
const run = (steps: readonly WorldStep[], log?: (line: string) => void) =>
  runWorld({
    steps,
    setup: () => createTestEngine(),
    exec: (engine, step) => engine.call(step.op, inputFrom(step.draws)),
    invariants: [
      { name: "balance", check: (engine) => engine.ledger.verify() },
      { name: "transactions", check: () => audit.findings.splice(0) },
    ],
    teardown: (engine) => engine.close(),
    ...(log === undefined ? {} : { log }),
  });

expect(
  checkWorlds({ seeds: [1, 2, 3, 5, 8], length: 60, ops: OPS, run })
).toEqual([]);
```

### An engine's data process

`createEngineDataHost` is the data process of an engine
(`serveDataProcess(process.parentPort, host)` in `@handijitcom/data`): the host owns the file
(its checks, backups, restore, damage), engine-kit brings the migration chain and the record
operations.

```ts
import {
  createEngineDataHost,
  defineRecordsModule,
} from "@handijitcom/engine-kit/sqlite";

const RECORDS = [CATEGORY, PRODUCT];
const host = createEngineDataHost({
  engine: { name: "stocksales", prefix: "stocksales_" },
  modules: [
    PRODUCT_MODULE,
    defineRecordsModule({
      name: "stocksales",
      prefix: "stocksales_",
      records: RECORDS,
    }),
  ],
  records: RECORDS,
  operations: ({ repositories, context }) => ({
    "stocksales:count": () => repositories.of(PRODUCT).list({}).total,
  }),
  sector: { modules: [SECTOR_MODULE], operations: sectorOperations },
  isModuleOn: (module) => program.modules.includes(module),
});
```

The file's schema version counts the chain's steps, so a step added to any module is a schema
change the host backs the file up before.

Every host answers the company's channels too (`COMPANY_CHANNELS`, 1.9), so no engine and no
program writes them: `core.company.get` (the row, or null), `core.company.ensure({ id, name })`
(app-kit's `startProgram` sets a new file up as the registry's company before the first window)
and `core.company.save` (Ayarlar > Firma: `name`, `legal_name`, `tax_office`, `tax_number` (a VKN
or a T.C. number), `address`, `district`, `city`, `postal_code`, `first_name`, `last_name`,
`phone`, `email`, `version`; each checked, a refused field named, under the optimistic lock, as
one undo step). A page lists `get` and `save` among its channels and `save` among the writes.

### An engine that keeps health records

`encrypted: true` keeps the file encrypted on the disk (`@handijitcom/data`'s encrypted data file);
its key comes in `init`, from app-kit's `startProgram({ encryption })`. A disposal then ends with
`writeCopy()`, and a restored backup's destroyed people are destroyed again:

```ts
const host = createEngineDataHost({
  engine: { name: "practice", prefix: "practice_" },
  modules,
  records,
  encrypted: true,
  operations: ({ context, writeCopy }) => {
    const privacy = createPrivacyService(context.data, {
      subjects,
      afterPurge: () => writeCopy(),
    });
    return disposalOps(privacy); // the engine's own channels
  },
  // `complete: false`: the replaced file was damaged and its disposals are unknown.
  onRestored: (engine, { destroyed }) => {
    engine.ops["practice.disposal.repeat"]?.(destroyed);
  },
});
```

`destroyed` names rows of every table, a person's addresses beside the person: start the disposal of
the subjects among them (`@handijitcom/domain-privacy`'s README shows it).

### An engine's shell

The operations every engine has under the same names (settings, first start, search, transfer,
sample data) come from the package; the engine gives its table, words, queries and script. Each
`channels` option renames them.

```ts
import {
  createCompanyClock,
  createSettingStore,
  defineRecordsModule,
  firstRunOps,
  operation,
  operationTable,
  sampleOps,
  searchOps,
  settingsOps,
  settingTable,
  transferOps,
} from "@handijitcom/engine-kit/sqlite";

const SETTING = settingTable("salon_");
const MODULE = defineRecordsModule({
  name: "salon",
  prefix: "salon_",
  records: RECORDS,
  tables: [SETTING.table],
  steps: [SETTING.step],
});

// `ops` is the data process's live table: every record's channels, then the operations below.
const operations = ({ db, context, undo, ops }: EngineWorld) => {
  const { data } = context;
  const world = {
    isModuleOn,
    track: undo.track,
    transaction: context.transaction,
  };
  const clock = createCompanyClock(data, { timeZone });
  const settings = createSettingStore(data, {
    table: SETTING.table,
    defaults: SETTINGS,
  });
  return Object.assign(
    {},
    operationTable(world, "billing", {
      "billing.collect": operation({
        input: z.object({ account: z.uuid(), amount: z.number().int() }),
        write: true, // taken back by its reverse operation; `undo: "…"` for an undo step
        run: ({ account, amount }) => collect(account, amount),
      }),
    }),
    settingsOps(world, { settings, schemaOf: (key) => SCHEMAS[key], terms }),
    firstRunOps(world, { data, settings, hasRecords: () => hasCustomers(db) }),
    searchOps(world, {
      sources: [
        { module: "party", find: (text, limit) => findCustomers(text, limit) },
      ],
      scan: [{ module: "catalog", find: (code) => productOfBarcode(code) }],
    }),
    transferOps(world, {
      exports: [ACCOUNT],
      imports: [ACCOUNT],
      ops,
      journal: context.journal,
      term,
    }),
    sampleOps(world, {
      data,
      script,
      ops,
      registry: moduleTables(CHAIN),
      clock,
      undo,
    })
  );
};
```

The preload, the license guard and the tests read one list:

```ts
const CHANNELS = engineChannels({
  records: RECORDS,
  operations: { ...ENGINE_KIT_OPERATIONS, "billing.collect": "write" },
  internal: ENGINE_KIT_INTERNAL_CHANNELS,
});
```

A service whose record carries something `remove` refuses (a customer's opening debt is a movement
of its account) gives `serviceRecordOps` an `undoInsert`, so an import that added it can be taken
back.

## Semantics

| Case                                                                                     | What happens                                                                             |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| An event raised outside a transaction                                                    | `TypeError`: its hooks would write outside the emitter's transaction.                    |
| A hook that throws                                                                       | The throw reaches the emitter; its transaction undoes the write and every hook's writes. |
| Hooks that raise each other more than 8 deep                                             | `TypeError` (a cycle).                                                                   |
| A step of the migration chain fails                                                      | The whole chain is undone; the file is as it was.                                        |
| The L0 phase (`beforeModules`) throws                                                    | The same: the whole chain is undone, the 1.x tables keep their names.                    |
| A file with tables newer than the program                                                | `SchemaTooNewError` from `@handijitcom/data`; nothing changes.                           |
| An operation's input its schema refuses                                                  | `EngineError` `INVALID`, one field per issue (`lines.0.qty`).                            |
| A removal of a record still referenced                                                   | `{ ok: false, code: "CONFLICT", message: "Bu kayıt başka kayıtlarda kullanılıyor; …" }`. |
| An import's undo of a record changed since, by its version or by a value the import left | Skipped (`importChanged`); the other rows are taken back.                                |
| A sample loaded or cleared                                                               | The undo stack is emptied: no step of the script's own is left to take back.             |
| An error that is not a `ServiceError` in an answer helper                                | Thrown again: a fault is not a refusal.                                                  |
| A stored sector setting of the wrong kind                                                | Read as its default; `checkSectorSettings` names it when it is saved.                    |

## Bundle size

Measured by `npm run size` on the build of this version (unminified; a program's bundler
minifies):

| File                | Raw       | Gzip     | Brotli   | Gzip budget |
| ------------------- | --------- | -------- | -------- | ----------- |
| `build/index.mjs`   | 128.72 kB | 33.86 kB | 28.77 kB | 37.00 kB    |
| `build/sqlite.mjs`  | 91.02 kB  | 24.96 kB | 21.35 kB | 26.00 kB    |
| `build/testing.mjs` | 7.00 kB   | 2.50 kB  | 2.14 kB  | 3.50 kB     |

| Entry       | ESM                 | CommonJS            | Types                                       |
| ----------- | ------------------- | ------------------- | ------------------------------------------- |
| `.`         | `build/index.mjs`   | 128.72 kB           | 33.86 kB                                    | 28.77 kB | 37.00 kB |
| `./sqlite`  | `build/sqlite.mjs`  | 89.32 kB            | 24.27 kB                                    | 20.74 kB | 26.00 kB |
| `./testing` | `build/testing.mjs` | `build/testing.cjs` | `build/testing.d.mts`, `build/testing.d.ts` |

## TypeScript

Types ship for ESM (`.d.mts`) and CommonJS (`.d.ts`), checked by `attw`. `OpsOf<typeof
channels>` reads each channel's schemas through the Standard Schema interface: an operation
receives what the input schema gives and answers what the output schema accepts, and a table
that misses a channel does not compile. `defineSector<Component, Points>` and
`composeSector<Item, Component, Points>` keep the program's own component, sidebar item and
registration point types; `createEngineContext<Events>` types the event hooks, so a hook
receives the event of its type. The declarations of the sqlite entry name `@handijitcom/data`'s
types; a consumer has Node's types (`"types": ["node"]`).

## FAQ and troubleshooting

- **"composeSector: the engine has no sidebar section …"**: the sector hides or renames a
  section id the engine does not have; ids are compared exactly.
- **"emit: … was raised outside a transaction"**: raise events inside `ctx.transaction(…)`;
  domain packages raise theirs inside their writes, so `onEvent: ctx.events.emit` is enough.
- **"table product_axis already exists" migrating a 1.x file**: the 1.x table has the name a
  package takes; set it aside in `beforeModules` (`setAsideTables`).
- **A sector module has no `paket_<sector>_schema` declaration**: `@handijitcom/data` declares
  no auxiliary table under a `paket_` prefix; the version table is still made and read by
  `migrateModule`.

## Migrating to 2.0.0

2.0.0 removes the trial and the add-ons (the license-key model, ORTAK §11: a program is either
licensed and writable or read-only, and every feature ships to everyone):

| 1.x                                                                                                                                                                                                  | 2.0.0                                                                                                          |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `defineTrialCounters`, `composeTrialCounters`, `createTrialGuard`, `trialRefusal`, `trialPeriod`, `describeTrialUsage`, `recordTrialRules`, `recordTrialCount` and their types                       | Removed; app-kit's guard refuses a write while `license.isWritable()` is false                                 |
| `/sqlite`'s `createTrialUsage`, `exemptFromTrial`, `isTrialExempt`, `countedRowsSql`, `notExemptSql`, `ENGINE_KIT_TABLES`, `ENGINE_KIT_TRIAL_EXEMPT`, `ENGINE_KIT_SCHEMA`, `ENGINE_KIT_SCHEMA_STEPS` | Removed with the `enginekit_trial_exempt` and `enginekit_schema` tables; the chain is data's, then the modules |
| `RecordDefinition.trialCounter`, `RecordImportRequest.maxCreates`, the import's `LIMIT_REACHED`                                                                                                      | Removed: an import adds every row                                                                              |
| `SectorSpec.trialCounters`, `EngineShell.trialCounters`, `ComposedSector.trialCounters`/`trialCounts`                                                                                                | Removed                                                                                                        |
| `RegistrationItem.addon`, `composeSector({ isAddonEnabled })`                                                                                                                                        | Removed: every registered item is attached                                                                     |
| `EngineErrorCode` `NOT_ENTITLED` and `LIMIT_REACHED`, `ENGINE_KIT_TEXTS.notEntitled`/`limitReached`/`importTooMany`                                                                                  | Removed                                                                                                        |

## Migrating from @handijit/engine-kit

`@handijitcom/engine-kit` 1.0.0 is `@handijit/engine-kit` 0.3.0 (never published) under the new
scope, with the same entries, exports and signatures and these differences:

| 0.3.0                                                                                                 | 1.0.0                                                                                                                                                                                            |
| ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `@handijit/engine-kit`, `/sqlite`, `/testing`                                                         | `@handijitcom/engine-kit`, `/sqlite`, `/testing`                                                                                                                                                 |
| Peers `@handijit/data` ^0.9, `@handijit/decimal` ^0.1.1, `@handijit/tr` ^1.3                          | `@handijitcom/data` ^2.0.0, `@handijitcom/date` ^1.0.0, `@handijitcom/decimal` ^1.0.0, `@handijitcom/tr` ^1.1.0                                                                                  |
| `FieldDef.sensitive` (an encrypted field)                                                             | Removed: no field is encrypted (ORTAK §9); every value is stored as it is                                                                                                                        |
| A `<field>_sort` column from `turkishSortKey`                                                         | From `sortKeyTr`, which follows `compareTr`: texts of letters and digits sort as before; a text with spaces, punctuation or marks may sort elsewhere. Rebuild stored sort keys after the upgrade |
| A date cell `01/12/2026` in an import was refused                                                     | Read as 1 December 2026 (`parseDateTr` takes `/` as well as `.`)                                                                                                                                 |
| `RegistrationItem` `{ id }`                                                                           | `{ id, addon? }`; `composeSector` takes `isAddonEnabled`                                                                                                                                         |
| —                                                                                                     | `/sqlite` exports `createEngineDataHost` and `defineRecordsModule` (in 0.3.0's source, not its build)                                                                                            |
| A field, counter, channel or point named like an `Object` member (`constructor`) read Object's member | Own properties only                                                                                                                                                                              |
| A code taken on its own and in a unique group was named twice                                         | Once                                                                                                                                                                                             |

## Contributing

```bash
npm install
npm run verify   # lint, architecture, types, 433 tests at 100 % coverage, build, build check,
                 # size, package lint, tarball smoke test
```

The package has unit tests only (NPM_PACKAGE.md §12); a real data process in Electron is the
program's own test.

## Releasing

Update `CHANGELOG.md`, bump the version, push to `master`; `publish.yml` verifies, publishes to
npm with provenance (the repository's `NPM_ACCESS_TOKEN` secret), tags `v<version>` and writes
the GitHub Release. A push whose version is already on npm is skipped.

## License

MIT
