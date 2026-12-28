# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.33.0] - 2026-12-28

### Added

- An import asks what a save asks. A row its record's owner refuses with a question (`details.accept`, a service or a
  repository with `asks`) is no error any more: the report counts it among the created or updated rows, names its
  question on the row (`asks`) and tells each question once with its number of rows (`askCount`, `asks`:
  `{ accept, count, message }`). `accept` in the import request answers them, and only a row that asks is written with
  its yes; a row that is wrong is refused as before. A commit with a question left is refused (`INVALID`,
  `details.accept`, the question its message) and writes nothing.
- `asks` takes words instead of `true`: `{ insufficient_balance: "kasada yeterli para yok" }` is asked as "12 satırda
  kasada yeterli para yok. Yine de alınsın mı?". Without words the question of the first row is shown.

## [2.32.0] - 2026-12-28

### Added

- `withColumns(record, { columns, read, of?, sorted? })`: the columns a list has beside its record (what was done, the
  amount, what is left to pay), read once for the page that is drawn, in the list, the card and every page of an export.
  `columnReader(data, sql, shown?)` is such a read over one query whose `?1` is the page's ids; `workText` writes "Kesim,
  Fön, Boya +2". A column nothing is found for is null. Asking the list to order by an added column is a `TypeError`:
  give it `sortable: false`, or order by it over every row in the record's own list (`sorts`) and name it in `sorted`.
- `list.totals` of a definition: the number fields added up over every record a search and filters find, for the line
  under the list ("40 iş · 142.300,00 TL · kalan 21.480,00 TL"). The record then has the channel `<channel>:totals`,
  which takes the list's query and answers `{ count, sums }` from one read. `tableView` and `tableRecord` take each sum
  as SQL (`totals: { left: "t.charged - t.paid" }`), another service gives `RecordService.totals`, and
  `createRecordRepository` adds up its own columns. `readTotals` is the read alone. A record without it has no new channel.

### Fixed

- The undo step of a record whose title is a reference is named after the record it refers to ("Ayşe Kaya kaydedildi"),
  in `createRecordRepository` and `serviceRecordOps`. It showed the id. One that cannot be named is called by the
  record's own word.

## [2.31.0] - 2026-12-28

### Fixed

- An ungrouped integer (`grouping: false`, a model year) is a number cell in an export, "2024" without a group
  separator. It was a text cell, which a sheet neither sorts nor counts. Such a column of `RecordExportTable` has no
  `kind`, and `exportKind` answers undefined for it; files exported before are still read.

## [2.30.0] - 2026-12-28

### Added

- **The company's bank accounts** (Ayarlar › Firma), for the documents somebody pays: kept in the engine's settings
  table under `BANK_ACCOUNTS_SETTING`, so no migration. `settingsOps` checks them (a pasted IBAN loses its spaces, a wrong
  or a repeated one is named under its own field, at most `MAX_BANK_ACCOUNTS`) and offers the ones the program's till
  already has (`bankAccounts`, answered as the entry's `suggested`).
- `companyLetterhead(data, settings)` gives the accounts to be shown as `bankAccounts`, which
  `@handijitcom/doc-template` 1.9 prints with `{{> payment}}`. Without `settings` nothing changes.

## [2.29.0] - 2026-12-28

### Added

- A record's `save` channel takes `accept: string[]` beside the fields: the questions of earlier refusals
  (`details.accept`) answered with yes. It is never kept with the record; anything but a list of words is `INVALID`, and
  a bulk update's patch still refuses it.
- `RecordService.asks`: a service whose `save` reads `save.accept`. `createRecordRepository({ asks })`: the same for a
  hook of the `saved` event, which then carries `accept`. A yes sent to a record without it is refused
  (`acceptUnread`), never dropped in silence.

### Changed

- A record's field may not be called `accept` (`defineRecord` throws, as for `id` and `version`).

## [2.28.2] - 2026-12-28

### Fixed

- An imported number written with a dot for its decimals ("1500.50") was read a hundred times too large: every dot was
  dropped. Only a dot that groups thousands is.
- An imported amount of money reads "1,500" as 1.500, as the screens do.

## [2.28.1] - 2026-12-27

### Fixed

- `tableRecord` and `tableView`: a page of a list is found first, and its columns are worked out for its own rows
  alone. SQLite works out every column of every row found before it sorts them, so a column with a query of its own
  made a long list slow by any order without an index. A column a filter or an order calls by its name is still worked
  out for all, no record has to be written another way, and a page of more than 1,000 rows (an export's) is read as
  before.

## [2.28.0] - 2026-12-24

### Added

- `defineTables(prefix, tables)` of `/sqlite`: the tables an engine adds in a later step, without the settings table
  `defineSchema` always writes.

## [2.27.0] - 2026-12-24

### Added

- `watchScans(db, tables)` of `/testing`: put in an engine's test world, it names every query that reads the
  whole of a table that grows with the business, from SQLite's own plan, which a test's few rows never show.

### Fixed

- The removal of a record that is no longer there carries `details.reason` (`recordNotFound`), as every
  other operation on a missing record does.

## [2.26.0] - 2026-12-24

### Added

- `visibleWhen` may name a number or an integer field, with a list of its values as they are kept: a reason asked
  only at a VAT of zero is `{ field: "vat_rate", is: [0] }`. The record form of app-kit already follows it.

## [2.25.0] - 2026-12-24

### Added

- `watchTransactions(db)` of `/testing`: put in an engine's test world, it fails a test whose operation writes
  outside a transaction or in two of them, however the rows are written. A fault or a power cut halfway
  through such an operation leaves a part of it in the file.

### Changed

- `auditEngineChannels` also names an operation the channel list calls a write and `operationTable` runs as a
  read, in no transaction (neither `write` nor `undo`).

## [2.24.0] - 2026-12-24

### Added

- `readRemoval(options, { type: "contact" | "object", id })`: what would go with a customer or a vehicle, and
  nothing is written. It counts the rows of every table, the photos, the documents with their totals, the
  collections and what each till would have less; names what stays (`stays`) and what holds the removal
  (`blockers`: an invoice that also has work that stays, a cheque that left the portfolio, a row no rule
  knows). The shared packages' tables are known; an engine names its own with `parts`, `customer`, `loose`,
  `roles` and `blockers`.
- `removeRecord(options, { type, id, token })`: removes what `readRemoval` counted, in one transaction and for
  good. The till's and the ledger's rows are taken out by their own packages (`removeMoney`, `removeLedger`),
  what stays loses only its tie, and anything that fails on the way leaves the file as it was. Texts
  `removalChanged` and `removalHeld`.
- A kept paper (`@handijitcom/doc-template`'s `doctemplate_print`) is a part of the record it was printed for: it
  goes with it, and stays with a sample record that stays. A payment that goes whole takes its kept receipt
  and its files along.

## [2.23.0] - 2026-12-23

### Added

- `RecordService.pageSize`: the most rows a service's `list` gives at once; an export reads that many at a
  time. Default 500, as before; `tableView` and `tableRecord` say 30 000. A service that keeps its own list
  gives its number here: every page sorts the whole list again, so small pages make a long export slow.
- `exportTooLong`, `MAX_EXPORT_ROWS` and the text `exportTooLong`.

### Fixed

- An export dropped every row after the 100 000th without a word. It has no limit now: past the rows of an
  Excel sheet the file goes on in a second one (`@handijitcom/data` 2.18.0 or newer writes it).
- With a `maxRows` of the caller's, and for a printed list (100 000 rows unless `maxRows` is less), a longer
  list is refused with a sentence that says how many fit; it is never cut.
- An export counts its rows once instead of on every page.

## [2.22.0] - 2026-12-23

### Added

- `searchOver(parts, search)` and `hasWord(column)`: the search of a list whose words stand in several tables,
  with the same reading of a phone.

### Fixed

- A list's search (`searchClause`, `tableRecord`, `tableView`, the record store) reads a phone however it is
  typed: "0532 555 12 34", "05325551234", "+90 532…", its beginning, its last seven or four digits, also beside
  a name. A card keeps the number as one word ("905325551234"), of which only the beginning was found. Numbers
  find everything they found before; no stored search text changes.

## [2.21.2] - 2026-12-23

### Fixed

- `sampleOps`: a script's `on(today, work)` without a time wrote at 09:00 even when the sample was loaded
  before it, so the records were in the future. Such a load now writes them at the moment it runs, in the
  order the script writes them. A time the script gives (an appointment later today) is kept as it is.

## [2.21.1] - 2026-12-23

### Fixed

- A record whose title is worked out (a read-only title: a lead named after its person and company) was
  doubled when the same file was imported twice and a row filled none of the `import.duplicates` fields.
  Such a row is now compared by every value it gives, as long as one of them is a text; it is marked
  `isLikelySame` and the user can still add it. A row that fills a hint or the title is compared as before.

## [2.21.0] - 2026-12-23

### Added

- `currency` of a `number` field (`FieldCurrency`): a code (`"USD"`, `"HAS-G"`) or the field of the record
  that chooses it (`{ field: "currency" }`). A `kurus` amount is then read, bounded and exported at the
  digits of that currency's smallest unit (fine gold: a milligram). An import that brings an amount
  without its currency reads it in the stored record's.

### Changed

- `@handijitcom/tr-codes` ^1.4 is a peer (every program already has it through `@handijitcom/app-kit`).

## [2.20.1] - 2026-12-23

### Fixed

- "Örnek veriyi sil" no longer keeps a sample record because a number of the business's own (`{"carat":"14"}`) equals
  the small key of the record's search row: a JSON column names a row only by a whole id or a file's hash, and
  nothing is named by the key of a row that is worked out.

## [2.20.0] - 2026-12-23

### Added

- `defineSectorSchema("dis", { chart: { columns } })`: a program's own `paket_<sector>_` tables, their SQL and
  their declarations from one place, as `defineSchema` writes an engine's.

## [2.19.0] - 2026-12-22

### Added

- `setupOps`, `SetupScript` and `SETUP_CHANNELS`: `shell.setup` writes a program's ready lists into a new
  file through the engine's own operations, once, for the kind of business chosen at the first start (none
  in a program that asks none). It is no step "Geri al" takes back, and a refused script leaves nothing.

## [2.18.0] - 2026-12-22

### Added

- `createEngineDataHost({ takenWhenFull })`: the channels whose writes a full encrypted file still takes
  (data 2.17.0): the day's start, and what destroys records to make room.
- `/testing` `dataTables(db)`: the tables of a file that keep rows, without the full-text indexes and the
  tables those keep for themselves.

## [2.17.2] - 2026-12-22

### Fixed

- A record that stays keeps its documents' stored files: since 2.17.1 the documents stayed and their files
  went, so `sample.clear` was refused (`sampleUsed`) wherever such a record had one.
- `sample.clear` takes the sample's words out of the shared packages' full-text indexes too (assets, files,
  products, documents). They stayed: a later record that took the number was found by them.
- `auditSampleRemoval` names an index that is not its rows' (`product_search_row` and
  `product_product_fts`), and no longer reads the number of a search row as the name of a record that
  is a number ("1").

## [2.17.1] - 2026-12-22

### Fixed

- `sample.clear` left a kept record without its parts when an engine did not name them: a kept sale lost
  its payments, stock and debt, a kept group its sessions, a kept person their notes and tags. The parts of
  all the shared domain packages are known now (sales, documents, accounts, till, schedules, contracts,
  approvals and more), and both legs of a transfer stay together. An engine's own list may stay.
- A follow-up the night wrote for a sample person kept that person. One that nobody has touched goes with
  the sample; one somebody called, wrote on or closed is the business's and keeps the person.

### Added

- `auditSampleRemoval` (`/testing`): clears the sample and names what that broke: a link to a row that
  went, a record that stayed without amounts written for it, a balance that is not its movements' sum.

## [2.17.0] - 2026-12-22

### Changed

- `sample.clear` no longer refuses a sample the business has used: a sample record that a row of its
  own leans on (the customer it opened a job for, the till its money is in) stays, whole with its
  parts and with what it stands on in turn, and is the business's from then on; the rest goes. It
  answers `{ rows, kept }`, `kept` when any stay. A link is any column, or a text in a JSON column,
  that names a sample row; a plain text column names one only by a whole UUID. `keep: { parts, followers, loose }` adds an engine's own tables to the
  shared packages'; `afterClear` is told `keptIds` and rebuilds the balances. An engine that takes
  the marks off by itself before the clearing goes on as it did. Only a table the registry does not
  know still refuses it (`sampleUsed`).

## [2.16.0] - 2026-12-22

### Added

- `sampleOps` `alsoCleared`: the rows a night wrote for the sample's people (reminders, rents) go
  with the sample; without a mark they stayed behind.
- `auditRecordFields` (`/testing`): the fields a record keeps and no screen asks for. app-kit's record
  dialog leaves optional `rows` fields out unless `fields` names them, so a price list opened without
  its prices.

### Fixed

- "Örnek veriyi sil" with a record of the user's own on a sample one (their client in a sample hour)
  failed as a fault. It is refused with `sampleUsed` ("Örnek kayıtlardan birini kendi kaydınızda
  kullandınız…") and the sample stays whole.

## [2.15.2] - 2026-12-22

### Fixed

- `tableView` and `tableRecord` asked in the order of a field without a `sorts` entry wrote a second
  direction on a `name` that has its own ("t.date DESC"), and SQLite refused the read (`near "ASC"`);
  an import looks its key and duplicate hint up this way. The term keeps its own direction, and a
  comma inside a function no longer ends it.

## [2.15.1] - 2026-12-22

### Fixed

- An import read an empty cell of a yes or no field as "no": a till written with only its name was not
  in use, and a stored record's "yes" was lost. Such a cell now says nothing: a new record takes the
  field's default, a stored one keeps what it has.

## [2.15.0] - 2026-12-22

### Added

- An import says what each row is like, for every kind of record: a file imported twice no longer
  doubles silently where the definition has no key. A row that would add a record names the live
  records it matches (`candidates`, now with their `title`) by a duplicate hint, by the same title
  when no hint field says otherwise, or, without a hint, by every value the row gives; `repeats`
  names the earlier row of the file it repeats. `isLikelySame` marks the rows a wizard leaves out by
  default; the engine itself still leaves out nothing without a choice.
- `isUnchanged`: an update that changes nothing.
- `choices` are taken by every import, and `skip` also for a row whose key finds a record.
- `recordImportCore`'s `duplicates` takes `known` and `all` (optional).

### Changed

- A candidate has a `title`, and a title match adds the title's field to `fields`: a test that
  compares `candidates` whole needs both.

## [2.14.0] - 2026-12-22

### Added

- A list's count can stop: `countLimit` in a record's query (`LIST_COUNT_LIMIT`, 10,000), taken only
  for a list that is searched or filtered. Past it the page answers `total` 10,000 and
  `isTotalCapped`; the cursor still walks to the last row. A service (`RecordService.list`) gets the
  limit and may count whole. `readPage` takes `countLimit` too. Without it every count is exact, as
  before.

### Changed

- A list whose rows end on the page asked for is not counted a second time.

### Fixed

- The import reads a sheet's own moments (data's `wireRows` with `withTime`): a wall clock, a time
  and an instant with seconds, a day whose column has times. A row with a real date and time in Excel
  was refused; the program's own export could not be read back.
- The import reads an instant as people write it (`05.03.2030 14:30`, in the company's time zone).
- An empty cell of a field that must have a value and has a default takes the default, and leaves a
  stored record's value as it is. The row was refused ("Bu alanı doldurun.").

## [2.13.0] - 2026-12-22

### Added

- `auditDialogs` (`/testing`): the dialogs of an engine that drop what is typed in them without a
  question: ui's own `FormDialog`, and a `Modal` with fields. app-kit's `WriteFormDialog` (8.4.1) asks.

## [2.12.0] - 2026-12-22

### Added

- `auditEngineChannels` (`/testing`): the channels the list, the data process and the screens disagree
  on. An operation left out of the list was refused by main ("Bu işlem bu programda yok.") and no
  engine test saw it, because the tests call the data process directly.

## [2.11.1] - 2026-12-22

### Fixed

- `readPage`, and with it every `tableRecord` and `tableView` list, counts without the LEFT JOINs that the WHERE
  clause does not use; SQLite read each of them for every row of the count. The count is the same.

## [2.11.0] - 2026-12-22

### Added

- What a zod schema refuses reaches the user in Turkish. `createEngineDataHost` sets it up, so no
  engine has to; a sentence written in the schema still comes first, and `texts` replaces any
  (`fieldTooShort`, `fieldLength`, `fieldTooBig`, `fieldTooSmall`, `fieldNotNegative`,
  `fieldPositive`, `fieldInvalid`, `rowsTooFew`).

### Changed

- `zod` ^4.0.0 is a peer. Only `/sqlite` loads it.

## [2.10.0] - 2026-12-22

### Added

- `/sqlite`: `tableRecord`, the record service of an engine's own table, its reading half `tableView`, and
  `replaceChildren` for child rows that keep their ids: five engines had a copy each.
- `/sqlite`: `flagClause` and `rangeClause`, a filter's yes or no and its from-to.

### Changed

- `createEngineDataHost` runs every query over data 2.13's `connection`: a statement is prepared once and
  reused, for the engine, its packages and their stores. A bulk change takes a fraction of its time.
- An import looks for the record a cell names once in a run; a group on every row was looked for on every
  row. One not found is asked for again, and so is one of the record being imported.
- Requires `@handijitcom/data` ^2.13.0.

## [2.9.0] - 2026-12-22

### Added

- `/sqlite`: `column` and `defineSchema(prefix, tables)`: the columns every engine wrote for itself, and the
  migration step and declarations made from one description of a table. The SQL is what the engines' own
  `sqlOf` made, letter for letter.

## [2.8.0] - 2026-12-22

### Added

- A field's `visibleWhen: { field, is }`: it is asked, and with `required` required, only while a choice or a
  yes or no of the record has that value. A save that hides it empties it, whatever came for it, and a file
  need not have its column. `isFieldVisible` answers it for a form.

## [2.7.0] - 2026-12-22

### Added

- A definition's `import.fold`: the form its key and duplicate hint are compared in, so "34ABC123" in a
  file finds "34 ABC 123" (`createFoldIndex`, `importFold`).
- `RecordService.find`: the ids of the records whose field is a value, by the owner's own index. An import
  asks it for its key, its hint and its references; without it every row ran a search over the whole
  list (1,000 rows into 5,000 customers took minutes).

## [2.6.1] - 2026-12-22

### Fixed

- A record's import takes a file in any order: a row that names one further down (a parent, a formula's
  part) is tried again once the others are written. A program's own export, sorted by code, was refused.

## [2.6.0] - 2026-12-22

### Added

- `createEngineDataHost({ beforeWrite })`: a hook before every write of the open file, for a locked
  accounting period (`createPeriodLockGuard`). An engine that gave the guard only to its own stores
  left the undo stack outside it: "Geri al" took back a row of a period locked since.

### Fixed

- `sample.load` says why a script was refused: the operation's own sentence follows "Örnek veri
  yüklenemedi; hiçbir satır eklenmedi."

## [2.5.0] - 2026-12-22

### Added

- A module names the files its rows refer to (`defineEngineModule({ files })`, `ModuleFiles`), and
  `createEngineDataHost` gives them to every backup: an engine that does not pass `attachments` no longer
  loses them without a word.
- `attachments` takes `AttachmentRef`s: a file with the name the user knows, for saying which one is
  missing from a backup.

### Changed

- `@handijitcom/data` 2.11 or later.

### Fixed

- A backup whose module tables a newer version wrote is refused before the restore. The data was replaced
  first, and the program could not open it.

## [2.4.1] - 2026-12-22

### Fixed

- `createEngineDataHost({ attachments })`: a backup carries attachments of every type. Only JPEG, PNG,
  WebP and PDF went in; a Word, Excel, text or XML file was left out without a word.

## [2.4.0] - 2026-12-22

### Added

- `createEngineDataHost({ encrypted, onRestored })`: an engine whose file is encrypted on the disk, and
  the records a restored backup brought back, to be destroyed again. Without them nothing changes.
- `EngineWorld.writeCopy()`: a disposal's last step in an encrypted file (`afterPurge`).

### Changed

- `@handijitcom/data` 2.10 or later.

## [2.3.1] - 2026-12-22

### Fixed

- `serviceRecordOps` never ran a definition's `rules`: a record kept by a domain package or an
  engine's service was saved, and imported, against its own rule. Both now refuse with the
  rule's fields (`INVALID`) before the service is called, as a repository's record does.

## [2.3.0] - 2026-12-22

### Added

- A `rows` field's column may be a `ref` (`record`, `display`, `table`): a recipe's materials, a
  set's services. The save checks that each names a live record, the export writes the display
  text and the import finds it. `readCell`'s `findRef` and `writeCell`'s `refText` are given the
  reference beside the text or the id.

## [2.2.2] - 2026-12-22

### Fixed

- `sampleOps` counted every row it marked, so Ayarlar said "29 örnek kayıt" for 28: the number
  series the sample started was one of them. `rows` counts the records; the series, derived
  totals and settings are still marked and removed with the sample.
- `companyLetterhead`'s `name` is always a text (empty while the file has no company, which a
  document still reports as `company.name` missing), so `document-theme`'s `DocumentCompany`
  takes the letterhead without a cast.

## [2.2.1] - 2026-12-22

### Fixed

- `recordImportFields` marked a required field with a default as one the file must have, so the
  import wizard stopped at "Zorunlu alanlar için sütun seçin: Durum" though the import itself
  fills the default. Such a field is optional in the mapping now.

## [2.2.0] - 2026-12-22

### Added

- `EngineWorld.ops`: the data process's live operation table. `sampleOps` and `transferOps` take
  it as their `ops`; before, an engine had to build its records' operations a second time.
- `defineRecordsModule({ tables })`: the engine's other tables (`settingTable(prefix).table`)
  beside its records', so an engine with a settings table needs no module written by hand.

## [2.1.2] - 2026-12-22

### Fixed

- `companyLetterhead` took a city or district that only names a street, neighbourhood or building
  in the address ("İstanbul Cad. 12") as written, and left it out. It follows the address now.

## [2.1.1] - 2026-12-22

### Fixed

- `companyLetterhead` left out the postal code, district and city kept apart from the address.
  They follow it ("Atatürk Cad. 5, 34000 Kadıköy / İstanbul"); a part the address already has as
  whole words is not written again.
- A refused sample load no longer empties the undo stack: the script's steps leave it with their
  writes (`@handijitcom/data` ^2.6.1), the user's own stay.

## [2.1.0] - 2026-12-22

The shell every engine shares: the operations, checks and helpers each engine wrote for itself.
Nothing is removed; the engine gives the table, the words, the queries and the channel names.

### Added

- `/sqlite` `operationTable`, `operation`: a module's hand-written operations over any Standard
  Schema, with the module's switch, the transaction or undo step and the refusal answered.
- `/sqlite` `settingTable`, `createSettingStore`, `settingsOps`: the `<engine>_setting` table
  (`key`, `value_json`; the table and its columns are options) and `core.settings.get`,
  `core.settings.save` with a schema per key, `core.terms.get`.
- `/sqlite` `firstRunOps`, `searchOps` (`shell.search`, `shell.scan.route`), `transferOps`,
  `sampleOps`, `createCompanyClock`, `createDailyCounter`.
- `/sqlite` `companyLetterhead`; `allOf`, `inClause`, `readPage`, `searchClause`; `fieldOf`,
  `textOf`.
- `engineChannels`, `ENGINE_KIT_OPERATIONS`, `ENGINE_KIT_INTERNAL_CHANNELS` and the channel names
  `SETTINGS_CHANNELS`, `FIRST_RUN_CHANNELS`, `SEARCH_CHANNELS`, `TRANSFER_CHANNELS`,
  `SAMPLE_CHANNELS`; `checkProfile`, `createTerms`, `localizeTexts`, `readablePhone`,
  `inputSchema`, `parseInput`.
- `EngineErrorCode` `BLOCKED`, `PERIOD_LOCKED`, `LOCKED`, and the list `ENGINE_ERROR_CODES`.
- `RecordService.undoInsert`: takes back a record an import added when `remove` would refuse it
  for what the import itself wrote beside it (an opening debt).
- `core.company.save` takes `district`, `city`, `postal_code`, `first_name`, `last_name`.

### Changed

- `core.company.save` checks a tax number (a VKN or a T.C. number; the one already kept is not
  judged again), keeps a phone as people read it and is one undo step.
- Requires `@handijitcom/data` ^2.6.0 (the company's new details, the sample data's removal).

### Fixed

- An import that changes only a value kept outside the record's row (an opening debt moves no
  version) keeps its undo step, and its undo puts the value back; a value changed again after the
  import is left as it is.
- An import's undo of an update restores what the record had in full (`get`), not what the list's
  row showed.

## [2.0.0] - 2026-12-19

The license-key model (D43): no trial, no free limits, no add-ons. A program is licensed and
writable, or read-only; app-kit 7's guard refuses a write while `license.isWritable()` is false.

### Removed

- The trial counters: `defineTrialCounters`, `composeTrialCounters`, `createTrialGuard`,
  `trialRefusal`, `trialPeriod`, `describeTrialUsage`, `recordTrialRules`, `recordTrialCount`
  and the types `TrialCounter`, `TrialCounterSpec`, `TrialCounterSource`, `TrialCounters`,
  `TrialCountQuery`, `TrialCountDeclaration`, `SectorTrialCounter`, `ComposeTrialCountersOptions`,
  `ComposedTrialCounters`, `TrialWindow`, `TrialPeriod`, `TrialVerdict`, `TrialUsageRow`,
  `TrialGuard`, `TrialGuardOptions`, `TrialRule`, `LicenseLike`, `AccessCheckLike`,
  `DescribeTrialUsageOptions`.
- `/sqlite`: `createTrialUsage`, `exemptFromTrial`, `isTrialExempt`, `countedRowsSql`,
  `notExemptSql` (types `TrialCount`, `TrialCountScope`, `TrialUsage`, `TrialUsageOptions`), and
  this package's tables with them: `ENGINE_KIT_TABLES`, `ENGINE_KIT_TRIAL_EXEMPT`,
  `ENGINE_KIT_SCHEMA`, `ENGINE_KIT_SCHEMA_STEPS` (`enginekit_trial_exempt`, `enginekit_schema`).
  `migrateModules` reports `data`, then the modules; `"enginekit"` is no longer a module name.
- `RecordDefinition.trialCounter`, `RecordImportRequest.maxCreates` and the import commit's
  `LIMIT_REACHED` refusal: an import adds every row it reads.
- `SectorSpec.trialCounters`, `Sector.trialCounters`, `EngineShell.trialCounters`,
  `ComposedSector.trialCounters` and `trialCounts`.
- Add-ons: `RegistrationItem.addon` and `composeSector`'s `isAddonEnabled`; every registered
  item is attached.
- `EngineErrorCode` `NOT_ENTITLED` and `LIMIT_REACHED`; `ENGINE_KIT_TEXTS.notEntitled`,
  `limitReached` and `importTooMany`. A write while the program is read-only is refused in main
  by app-kit's guard with `@handijitcom/license`'s `READ_ONLY`.

### Migration

- A program drops its trial wiring (counters, usage channel, rules, `exemptFromTrial` in a sync
  apply hook) and passes `license` to app-kit 7's `startProgram`; an engine drops
  `trialCounters` and `isAddonEnabled`, and a record its `trialCounter`.

## [1.10.0] - 2026-12-16

### Added

- **The company's logo** (the owner, 16 Dec 2026: Ayarlar › Firma "Logo yükle", printouts only).
  Every engine's data process answers `COMPANY_CHANNELS.logo` (the logo as a `data:` URL, or
  null) and `COMPANY_CHANNELS.saveLogo` (`{ logo: data URL }` sets it, `{ logo: null }` removes it;
  PNG, JPEG, WebP or a drawing-only SVG, at most 1 MB; a write). `companyLogoUrl(data)` (sqlite
  entry) gives a document's renderer the `company.logo` doc-template's letterhead takes.
- Requires `@handijitcom/data` ^2.4.0 (the SVG logo).

### Fixed

- `RecordImportUndo.skipped[].id` is a number or a text, as `@handijitcom/data` 2.3+ gives it.

## [1.9.0] - 2026-12-15

The company in every engine's data process (template pilot). Additive.

### Added

- `createEngineDataHost` answers `COMPANY_CHANNELS` (pure entry): `core.company.get`,
  `core.company.ensure({ id, name })` (a file with no company is set up as the registry's, the
  name "Firmam" when none is given; answers the company either way) and `core.company.save`
  (Ayarlar > Firma's details trimmed, an empty one cleared, the name required, lengths and the
  e-mail address checked, unknown fields refused, every refused field named as `INVALID`; under
  the optimistic lock; the file set up first when it has no company). Types `CompanyDetails`,
  `CompanyEnsureInput`. A program or an engine no longer writes its own company operations.

## [1.8.0] - 2026-12-15

### Added

- `integer` fields' `grouping` (default true): false for a number that is no quantity, written as
  it is (a model year "2019", never "2.019"; audit N06). The export writes it as a text cell,
  which the import reads back.
- List columns' `priority`: a whole number from 1; when the columns do not fit the list, the
  column with the highest priority gives way first (app-kit hides it); a column without one never
  gives way (audit AK4: a work order's state must not scroll out of a list beside its panel).

## [1.7.2] - 2026-12-14

### Fixed

- The export writes a `phone` field as people write it (`0532 123 45 67`, `@handijitcom/tr`'s
  `formatPhone`) instead of the kept E.164 form; the import reads it back to the same value.

## [1.7.1] - 2026-12-13

### Fixed

- `trialRefusal` now gives `details.reason` (ORTAK §10): `trialLimit` for a used-up counter,
  `readOnly` when no license is in force (`NOT_ENTITLED`, the read-only mode), beside `counter`
  and `max`. Engines no longer add it themselves.

## [1.7.0] - 2026-12-13

### Added

- **Field kind `rows`**: a small table inside a record (a prim rule's stage shares: a stage and
  a percent per row). `columns` are its sub-fields by name, each a `text`, `number`, `integer`,
  `boolean`, `date`, `time-of-day` or `choice` with its label, `required` and the checks of that
  kind (`defineRecord` checks each column as a field); `maxRows` 1 to 1000, default 100. Its
  value is a list of rows, each with every column (none: null, a boolean false; an unknown
  column refused), kept as data's `json` column (the empty list as NULL); no value is the empty
  list. A refused cell names its row and column (new texts `rowsCell`, `rowsTooMany`). The
  export writes the text form `Kabul | 20; Onarım | 80` (rows by `;`, cells by `|` in the
  columns' order, each as its column's cell; JSON when a text holds a separator); the import
  reads that form or JSON. Never searched, filtered, sorted, a unique key or the import key.
  `RowOf` types each row by its columns; new types `RowsColumnDef`, `RowsColumnKind`, `RowsRow`;
  `StoredValue` now includes `readonly RowsRow[]`.

## [1.6.0] - 2026-12-13

### Added

- **Import duplicate hint** (`import.duplicates`, service doc §4.2 "telefon ve vergi noya göre
  mükerrer önerisi"): the fields (a code, a phone, an e-mail, an IBAN, a VKN or a TCKN) by which a
  row that would add a record finds live records it may be, compared in their stored form (a
  phone in E.164, a code by its folded key). The dry run and the commit report each row's
  `candidates` (`{ id, fields }`) and `skipCount`; the request's `choices` add the row anyway
  (default), update a candidate or skip it (`action: "skip"`). A record an earlier row of the
  file adds is no candidate; an id that is not a candidate is the row's issue
  (`importNotCandidate`). Served by the repository and `serviceRecordOps` through
  `recordImportCore` (its new `duplicates` option). New types `RecordImportChoice`,
  `RecordImportCandidate`. A definition without a hint answers as before (`choices` refused).

## [1.5.0] - 2026-12-13

### Added

- **`serviceRecordOps` serves the export and the import** a definition declares (ORTAK §10):
  `<channel>:export` pages through the service's `list` and writes each cell by the record
  store's own rules; `import-preview`, `import-commit` and `import-undo` read and check each row
  as a repository's import does, find the key and a reference by the service's search (folded),
  save each row through the service in a savepoint and take a batch back through `remove` and
  `save`. New options `transaction`, `batches`, `refs`, `timeZone`, `maxRows`; new types
  `RecordServiceImportStep`, `RecordServiceRefs`. A bulk action or a print is still refused.
- **`recordImportCore` and `recordExportTable`**: the import pipeline and the export table the
  repository and the service bridge share (the repository now runs on them, unchanged).
- **`createEngineDataHost`'s `attachments`**: the attachment file names the data refers to,
  passed to `@handijitcom/data`'s host, so a backup's snapshot names them and
  `createBackupService` packs them. `EngineWorld.serviceImports` is the file's import batch
  store for `serviceRecordOps`.

## [1.4.0] - 2026-12-13

### Added

- **Field kind `ref-list`**: several references at once (a card's tags), with `record`,
  `display` and `table` as a `ref`. Its value is a list of distinct ids (at most 1000; no value
  is the empty list, never null), kept as data's `json` column (the empty list as NULL) without
  a foreign key. A save checks only the ids it adds, so a list keeps an id removed since. A
  `ref` filter over it matches a record that has any of its ids (`json_each`). Import reads the
  records' display texts separated by commas or semicolons; export joins them with commas. It
  is never a unique key, the import key or a list order. `RowOf` types it `readonly string[]`;
  `StoredValue` now includes `readonly string[]`.
- **Field kind `wall-time`**: a planned moment on the company's clock (`YYYY-MM-DDTHH:MM`,
  ORTAK §5, never turned to UTC), data's `wall-time` column, the day and the time checked with
  `@handijitcom/data` and `@handijitcom/date`. Import reads `GG.AA.YYYY SS:DD` and
  `YYYY-MM-DD SS:DD`; export writes a date and time.

### Changed

- A missing record's `NOT_FOUND` (`serviceRecordOps` and `createRecordRepository`) carries
  `details.reason: "recordNotFound"`, as the engines' refusals name their rule (ORTAK §10).

## [1.3.0] - 2026-12-13

### Added

- **`serviceRecordOps(definition, service, options)`**: a record's operation table over the
  service that owns its rows (a domain package's table, engine documents §4.1), for a record
  `createRecordRepository` cannot keep. It serves `<channel>:list`, `get`, `save`, `remove` and
  `restore` through the service's `list` (paged by offset; the bin lists nothing), `get`, `save`,
  `remove` and optional `restore`, each input read by its channel's schema first, so
  `recordChannelRules` and `recordTrialRules` guard it as they guard a repository's channels. A
  write is one undo step (`track`) and raises `saved`, `removed` or `restored` in its transaction
  (`emit`); refusals are answered as `recordOps` answers them (a data code such as
  `VERSION_CONFLICT` as it is, a foreign key still held as `CONFLICT`, a module turned off as
  `ENGINE_MODULE_OFF`). A definition with an import, export, bulk or print channel is a
  `TypeError`. Types `RecordService`, `RecordServiceRow`, `RecordServiceQuery`,
  `RecordServiceSave`, `RecordServiceEvent`, `ServiceRecordOpsOptions`.
- `ENGINE_KIT_TEXTS.restoreByUndo`: a restore refused (`WRONG_STATUS`) because the record's owner
  brings a removal back only by the undo.

### Changed

- **A record's `channel` may be `module.record`** (ORTAK §10): two parts of lower-case letters,
  digits and `-` joined by one dot (`party.account` → `party.account:save`). A one-part channel
  stays valid; two dots, an empty part or a leading dot are refused as before.
- The pure entry's gzip budget (`scripts/report-size.mjs`) grows with `serviceRecordOps`: 28,000 B.

## [1.2.0] - 2026-12-13

### Added

- **`bond` field option**: a document's field with `bond: true` is a bond (data contract §2.1,
  like `reversed_by`), the one value a final document may still have written. Its column is
  declared to `@handijitcom/data` with `link: true` (in the table's `linkColumns`), so the sync
  and the merge treat it as a bond (last writer wins); a save, a bulk update and an import write
  it with the store's `link`, a version each. On a final document a save may send the full form:
  its unchanged fields are left alone, its bonds are written, and a changed non-bond field is
  refused as before (`DOCUMENT_FINAL`, nothing of the save written). `defineRecord` refuses a
  bond that its column cannot be: on a `main` record, the `final` field, `required`, with a
  `default`, a `boolean`, `local`, `search`, or a field with a second column (a `code`, a
  `phone`, a text the list orders by).

## [1.1.0] - 2026-12-12

### Changed

- **A phone field is kept in E.164** (data contract §6): a save, a bulk update and an import read
  it with `@handijitcom/tr`'s `normalizePhone` (as `normalizeValue` and `readCell` now return
  it), so "0532 123 45 67", "+90 532 123 45 67", "532 123 45 67" and "0090 532 123 45 67" are
  all stored as `+905321234567`, in the field as in `<field>_e164` (was: the field as typed). A
  number it does not read (a foreign number, a short code, `1-2-3-4-5-6-7`) is refused as
  `INVALID` on the field with "Bu alana geçerli bir telefon numarası girin.", as before. A
  unique group or an import key on a phone now matches the same number in any form. A list
  search that is a whole Turkish number also finds a searched phone by its E.164 form ("0532 123
  45 67" finds `+905321234567`). Rows saved by 1.0.0 keep their typed value until saved again;
  their `<field>_e164` was already E.164.

## [1.0.0] - 2026-12-12

First release under the `@handijitcom` scope: previously `@handijit/engine-kit` 0.3.0,
unpublished. The three entries (`@handijitcom/engine-kit`, `/sqlite`, `/testing`) have the
exports and signatures of 0.3.0's build, with the additions below. An archive build and this one
answered 251,021 random calls of the pure and testing entries and 57,410 compared results of 200 random
SQLite worlds (records saved, changed, removed, restored, bulk-edited, listed, exported,
imported and undone, trial counts, samples, modules, set-aside tables) identically apart from
the differences listed here. [The README's migration table](./README.md#migrating-from-handijitengine-kit)
lists them.

### Added

- **Add-ons at the registration points** (data contract §13): a `RegistrationItem` may name
  the add-on it belongs to (`{ id, addon: "e-fatura" }`), and `composeSector` takes
  `isAddonEnabled(addon)`. An add-on's item is attached only when the predicate answers `true`;
  without a predicate none is. Every item is checked, attached or not. The package holds no
  license logic.
- `/sqlite`: `createEngineDataHost` and `defineRecordsModule` (with the types
  `EngineDataHostOptions`, `EngineDataSummary`, `EngineOperations`, `EngineWorld`,
  `RecordRepositories`, `RecordsModuleSpec`, `SectorData`), which 0.3.0's source had and its
  build had not yet: an engine's data process over `@handijitcom/data`'s data host.

### Changed

- **Renamed** to `@handijitcom/engine-kit`; `/sqlite` imports the pure entry by the new name.
- **Peers**: `@handijitcom/data` ^2.0.0 (was `@handijit/data` ^0.9.0), `@handijitcom/decimal`
  ^1.0.0 (was `@handijit/decimal` ^0.1.1), `@handijitcom/tr` ^1.1.0 (was `@handijit/tr` ^1.3.0)
  and the new `@handijitcom/date` ^1.0.0, which owns the calendar arithmetic `trialPeriod` and
  `writeCell` use and `isTimeOfDay`.
- **Turkish sort keys** of `<field>_sort` columns come from `@handijitcom/tr`'s `sortKeyTr`
  (was `turkishSortKey`): it follows `compareTr` (the `tr` collation). Over 20,000 random pairs
  every pair of letters and digits sorts as before; a text with spaces, punctuation or marks may
  sort elsewhere (210 pairs). Stored keys written by 0.3.0 should be rebuilt.
- An import's date cell is read by `parseDateTr`, which also takes `GG/AA/YYYY`: `01/12/2026`
  is 1 December 2026 (it was refused).
- `RecordDefinition`'s `rules` and `sample` are methods again in the declarations, as in
  0.3.0's build (its source had made them function properties, which no record of its own
  fields passed where any record is taken).
- The tooling comes from `@handijitcom/config`; `verify` adds a build check (each entry imports
  only what its process can load, ESM and CommonJS export the same names) and the tarball smoke
  test installs the peers from npm.

### Fixed

- A record field named like an `Object.prototype` member (`constructor`, which
  `@handijitcom/data` allows) counted as given when the input left it out: its required check
  and default were skipped, and the store was handed Object's function as its value.
  `defineRecord` took such a name for a field the record does not have (a unique group, a list
  column, a sort, a filter), and `recordImportFields` read its header aliases from `Object`.
  Own properties only.
- `describeTrialUsage` and `createTrialGuard` read a counter or a write channel named like an
  `Object` member from `Object` (`used` became a function, a channel without a rule called
  `Object` as its rule); `createOpCaller` took `Object`'s member for the operation of such a
  channel; `composeSector` read it for a point the sector left out. Own properties only.
- A code taken on its own and in a unique group with it was named twice in the `CONFLICT`
  refusal; it is named once.

### Removed

- **Field encryption** (owner's decision D32): `FieldDef.sensitive` and its checks in
  `defineRecord`, the `sensitive` column flag `recordColumns` and `recordTable` passed on, and
  the import undo's re-encryption of earlier values. Every value is stored as it is;
  `@handijitcom/data` 2.0.0 has no field cipher.
- The `contract` step (`@handijit/program-tools`) and `program-tools.config.json`; the data
  contract's checks are the package's own unit tests.
- `test:electron` and its real-Electron smoke test: the package has unit tests only. The
  program's own smoke test covers what it checked (the migration chain, a hook undone with its
  write and the trial counts in a real utility process; the guard in main; CommonJS and ES
  module mains on Electron 45).
- The unfinished `createServiceRepository` (a record kept in another package's table, behind an
  owner's service face) and its helper `record-shared.ts`: they did not compile against the rest
  of 0.3.0's source (their record options `owner` and `writes`, the import's backing and a
  sentence were never written) and no entry exported them.
- Internal exports no module used (`MAX_BATCH`, `escapeLike`, `QuerySql`).

## [0.3.0] - 2026-11-14

The record from its definition (HIZLI_URETIM §3.3, T4): an engine declares a record once and
its table, checks, data side, channels, import and export come from the declaration;
`@handijit/app-kit`'s record screen reads the same declaration.

### Added

- **`defineRecord(definition)`** and the `RecordDefinition` type (`lib/types/records.ts`): the
  fields with their kinds (`text`, `code`, `number` with its data contract scale, `integer`,
  `boolean`, `date`, `instant`, `time-of-day`, `choice`, `ref`, `phone`, `email`, `iban`, `vkn`,
  `tckn`), requirement, default, search, sensitive, local and read-only flags; the title,
  children, unique groups and the record's own `rules`; the list's columns, default order,
  filters and page size; import key and header aliases, export columns, print templates (list,
  detail, label), bulk update fields and bulk removal, `@handijit/access` permissions, the trial
  counter and sample rows. Every mistake is a `TypeError`. With the query, page, answer, bulk,
  import, export, print and `RecordClient` types the record screen shares.
- **Pure helpers**: `recordTable` (the `@handijit/data` declaration: a code's folded key
  `<field>_key`, a phone's `<field>_e164`, a sortable text's Turkish sort key `<field>_sort`),
  `recordColumns`, `recordTableName`, `refTable`, `sortColumn`; `recordSchemas` (Standard
  Schemas without Zod), `checkRecordInput`, `checkRecordQuery`, `normalizeValue`,
  `columnValues`, `fieldDigits`; `readCell`, `writeCell`, `exportKind` (data contract §4.3,
  §4.4); `recordChannels`, `recordChannelNames`, `recordChannelRules` (for `@handijit/access`'s
  `defineChannelRules`), `recordTrialRules`, `recordTrialCount`, `recordImportFields` (for
  `suggestMapping`).
- **`/sqlite`**: `recordModuleStep` (the table's first migration step with its live-rows unique
  indexes, reference indexes and order index), `createRecordRepository` (a keyset list with
  search, filters and a Turkish order, empty values last; get; save under the optimistic lock
  with codes numbered from a series, codes and unique groups held among live records,
  references checked live and the record's rule; remove, restore, bulk update and removal, each
  one undo step; `<engine>.<record>.saved`, `removed`, `restored` raised in the write's
  transaction; export rows; the csv and xlsx import over `@handijit/data`'s pipeline with a row
  by row dry run, a whole-or-nothing commit, `maxCreates` for the trial and an undo by batch
  that leaves what someone changed since; print models; the sample seeder) and `recordOps`
  (the operation table; a module turned off refuses each operation as `ENGINE_MODULE_OFF`).
- The refusal code `ENGINE_MODULE_OFF` and the record sentences in `ENGINE_KIT_TEXTS`.

### Changed

- `@handijit/decimal` (^0.1.1) is a peer: a number field's scale and a spreadsheet cell's
  number are its. `@handijit/data` and `@handijit/tr` stay the other two peers.
- The size budgets of the pure and sqlite entries grow with the records (24.5 kB and 17.75 kB
  gzip).

## [0.2.0] - 2026-11-13

Round 2 of catalog K1 (stock extraction Ö1): the L0 phase of a 1.x file's migration and the
trial counters a sector package adds (SKT's `parti` and `karar_aylik`, Barkodlu's
`okutma_cihazi`).

### Added

- **The L0 phase of the migration chain**: `migrateModules(db, modules, { beforeModules })`
  runs `beforeModules(db, transaction)` in the chain's one transaction, after
  `@handijit/data`'s tables and this package's and before every listed module (PAKET_ADLARI
  §3.3.4: the old ids mapped into `data_legacy_map` first, then the 1.x tables set aside). A
  throw there undoes the whole chain. Types `BeforeModules`, `MigrateModulesOptions`.
- **`setAsideTables(db, { tables, prefix })`** (`/sqlite`): renames each old table
  `<prefix><name>` (`v21_`), drops its own indexes and triggers first (SQLite keeps their names
  on a rename and they share the tables' namespace: v21's `stock_summary_quantity_idx` is a name
  `domain-stock` makes again), drops each virtual table given (the full-text index
  `product_search` with its shadow tables), all or none; a shadow table, a view, a missing table
  or a name already taken is refused. Other tables' references follow the new names.
- **Trial counters of a sector package**: `SectorSpec.trialCounters`, each `{ key, label,
window }` with its `count` (`{ table, where?, time?, includeDeleted? }`, checked in
  `defineSector`) or `source: "main"`. `composeSector` answers `trialCounters` (the engine's
  `engine.trialCounters`, then the sector's; a key the engine has is a `TypeError`) and
  `trialCounts` (the sector's counts for `createTrialUsage`); `composeTrialCounters` answers the
  same for the data process, which composes no sidebar.
- **Counters counted in main**: `TrialCounter.source` (`data`, the default, or `main`).
  `createTrialGuard` takes `mainCounts` (one function per counter counted in main, checked at
  creation) and asks `usage` only for the data process's keys; `guard.usage(keys?)` answers
  every counter's value from both sides for `describeTrialUsage`. `createTrialUsage` has no
  count of such a counter and refuses one. Types `TrialCounterSource`, `TrialCounterSpec`,
  `TrialCountQuery`, `TrialCountDeclaration`, `SectorTrialCounter`, `ComposedTrialCounters`,
  `ComposeTrialCountersOptions`.

### Changed

- `defineTrialCounters` answers each counter with its `source`.
- The gzip budgets of `scripts/report-size.mjs` grow with the new API: 11,750 B for the pure
  entry (11,079 B measured), 7,250 B for `/sqlite` (6,729 B).
- `program-tools.config.json` allows `setAsideTables`' two statements whose table the caller
  names (`unresolved-write`, data contract §14 item 9); every name is checked before it reaches
  the SQL.
- Examples in the documentation use the final English short names (PAKET_ADLARI 2.1:
  `product`, `stock`, `stocksales`; events `product.product.saved`, `stock.movement.posted`).

## [0.1.0] - 2026-11-12

The first version (catalog K1, round 1): the engine scaffolding generalised from Stok Takip
Programı's engine (`src/main/engine/engine.ts`, `src/main/engine/context.ts`,
`src/main/ipc/app.ipc.ts` and `tests/unit/engine/ledger-world.ts` at commit `11241d3`).

### Added

- **The sector package** (`defineSector`, `composeSector`): screens grouped in sections, all of
  them in one "Sektör" sidebar group (stok G2: the engine specification's §14 rule read as "at
  most one top-level group"; the engine sets how many sections it may hold); settings with their
  defaults, lenient reading and strict checking (`sectorSettingDefaults`, `readSectorSettings`,
  `checkSectorSettings`); the engine's words it says otherwise; the engine's sidebar sections it
  hides or renames; what it registers at the engine's registration points. Everything it names
  must exist on the engine's side.
- **The migration chain** (`defineEngineModule`, `defineSectorModule`, `orderModules`,
  `migrateModules`, `moduleTables`, `foreignSectorTables`): `@handijit/data`'s tables, this
  package's, then the modules in the data contract's order (§10.1), each after the ones it
  names, in one transaction; another program's `paket_` tables left alone (§12.2).
- **The engine context** (`createEngineContext`): `@handijit/data`'s context, the file's clock,
  the actor, the journal, one transaction helper that knows when it is inside, and the
  same-transaction event hooks (`createEventBus`, data contract §3.2). An event type is
  `<package>.<event>` or `<package>.<entity>.<event>` (`urun.product.saved`,
  `stok.movement.posted`), so the product card's and the ledger's events go on the hooks as
  they are (stock extraction §5).
- **The trial counter**: `defineTrialCounters` (total, structure, monthly, daily),
  `createTrialUsage` in the data process (live rows, sample data and rows a sync applied left
  out, the company's month and day), `exemptFromTrial`, `countedRowsSql`, `notExemptSql`,
  `createTrialGuard` in main against the license (a lapsed license refuses writes only),
  `trialRefusal`, `trialPeriod`, `describeTrialUsage`; the table `enginekit_trial_exempt`.
- **Operation tables and refusals**: `OpsOf` typed by the channels' Standard Schema schemas (Zod
  4 included), `createOpCaller`, `saved`, `done`, `answered`, `refusedWithin`, `refusalOf`,
  `isForeignKeyError`, `EngineError`, `isEngineError`.
- **Random worlds for an engine's tests** (`/testing`): `createRandom`, `generateSteps`,
  `runWorld`, `checkInvariants`, `shrinkSteps`, `violationKind`, `checkWorlds`,
  `createTransactionAudit`.

### Fixed (against the program's code it generalises)

- The monthly limit's month was read in the computer's time zone; it is the company's (data
  contract §5.2).
- The sample business's records counted against the trial's limits; they do not (§9.5).
- The limit's sentence wrote a thousand as `1000`; it is `1.000`.
- Shrinking a world that broke nothing answered no steps; it answers the steps unchanged.

[Unreleased]: https://github.com/handijit/engine-kit/compare/v1.2.0...HEAD
[1.2.0]: https://github.com/handijit/engine-kit/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/handijit/engine-kit/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/handijit/engine-kit/releases/tag/v1.0.0
