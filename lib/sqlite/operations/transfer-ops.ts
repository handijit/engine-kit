import type { ImportField } from "@handijitcom/data";
import type { Journal, JournalVerification } from "@handijitcom/data/sqlite";
import {
  EngineError,
  inputSchema,
  recordChannelNames,
  recordImportFields,
  TRANSFER_CHANNELS,
} from "@handijitcom/engine-kit";
import type {
  RecordDefinition,
  RecordExportTable,
  TextRef,
} from "@handijitcom/engine-kit";

import { isRecord, noInput, sentencesOf } from "./operation-inputs";
import { operation, operationTable } from "./operation-table";
import type { OperationTable, OperationWorld } from "./operation-table";

/** Options of `transferOps`. */
type TransferOpsOptions = {
  /** The records a user exports, a sheet each, in order; each declares an export. */
  readonly exports: readonly RecordDefinition[];
  /** The records a spreadsheet imports, in order; each declares an import. */
  readonly imports: readonly RecordDefinition[];
  /** The data process's operations, read when an export runs: each record's own `:export`. */
  readonly ops: OperationTable;
  /** The file's journal, whose chain the integrity check verifies. */
  readonly journal: Pick<Journal, "verify">;
  /** A term in the program's words (`createTerms(…).of(sector.terms)`). */
  readonly term: (key: string) => string;
  /** The module the operations belong to. Default `transfer`. */
  readonly module?: string;
  readonly channels?: Partial<Record<keyof typeof TRANSFER_CHANNELS, string>>;
};

/** A kind of record an import takes, for the import wizard's column mapping. */
type TransferImportKind = {
  /** The record's channel base (`party.account`); its import channels follow it. */
  readonly kind: string;
  readonly label: string;
  readonly fields: readonly ImportField[];
};

/** A record's channel base, from its list's channel (`party.account:list`). */
const kindOf = (record: RecordDefinition): string =>
  (recordChannelNames(record).list as string).slice(0, -":list".length);

/**
 * The transfer's shared operations: `transfer.export.tables` (`{ kinds? }`) answers the records'
 * tables for one Excel file, a sheet each under the record's plural; `transfer.import.kinds` what
 * can be imported with each kind's fields (the dry run, the commit and the undo are the record's
 * own channels); `transfer.integrity` checks a restored file's journal chain. A record of a module
 * that is off is in none of them. The backup and its schedule are main's.
 */
const transferOps = (
  world: OperationWorld,
  {
    exports,
    imports,
    ops,
    journal,
    term,
    module = "transfer",
    channels,
  }: TransferOpsOptions
): OperationTable => {
  const names = { ...TRANSFER_CHANNELS, ...channels };
  const sentences = sentencesOf(world.texts);
  for (const record of exports)
    if (recordChannelNames(record).export === undefined)
      throw new TypeError(`transferOps: "${record.id}" declares no export`);
  for (const record of imports)
    if (recordChannelNames(record)["import-preview"] === undefined)
      throw new TypeError(`transferOps: "${record.id}" declares no import`);
  const isOn = (record: RecordDefinition): boolean =>
    world.isModuleOn(record.module);
  const text = (ref: TextRef): string =>
    typeof ref === "string" ? ref : term(ref.term);

  const tablesInput = inputSchema<{ readonly kinds?: readonly string[] }>(
    (value) => {
      const kinds = isRecord(value) ? value["kinds"] : undefined;
      if (kinds === undefined && (value === undefined || isRecord(value)))
        return { value: {} };
      return Array.isArray(kinds) &&
        kinds.length > 0 &&
        kinds.every((kind) => typeof kind === "string")
        ? { value: { kinds: kinds as string[] } }
        : { issues: [{ field: "kinds", message: sentences.invalidInput }] };
    }
  );
  const exported = (kind: string): RecordDefinition => {
    const live = exports.filter(isOn);
    const record = live.find((known) => kindOf(known) === kind);
    if (record === undefined)
      throw new EngineError(sentences.transferKindUnknown, "INVALID", {
        fields: [{ field: "kind", message: sentences.transferKindUnknown }],
        details: { reason: "kindUnknown", kinds: live.map(kindOf) },
      });
    return record;
  };
  const tableOf = (record: RecordDefinition): RecordExportTable => {
    const channel = recordChannelNames(record).export as string;
    const run = ops[channel];
    if (run === undefined)
      throw new TypeError(`transferOps: no operation "${channel}"`);
    return {
      ...(run({}) as RecordExportTable),
      name: term(record.terms.many),
    };
  };

  return operationTable(world, module, {
    [names.tables]: operation({
      input: tablesInput,
      run: ({ kinds }) =>
        (kinds?.map(exported) ?? exports.filter(isOn)).map(tableOf),
    }),
    [names.kinds]: operation({
      input: noInput(world.texts),
      run: (): TransferImportKind[] =>
        imports.filter(isOn).map((record) => ({
          kind: kindOf(record),
          label: term(record.terms.many),
          fields: recordImportFields(record, text),
        })),
    }),
    [names.integrity]: operation({
      input: noInput(world.texts),
      run: (): { journal: JournalVerification } => ({
        journal: journal.verify(),
      }),
    }),
  });
};

export type { TransferImportKind, TransferOpsOptions };
export { transferOps };
