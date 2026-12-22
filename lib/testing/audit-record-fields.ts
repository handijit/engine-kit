/** The part of a record's definition the audit reads. */
type AuditedRecord = {
  readonly id: string;
  readonly fields: Readonly<
    Record<string, { readonly kind: string; readonly readOnly?: boolean }>
  >;
};

/** What `auditRecordFields` reads. */
type RecordFieldAuditOptions = {
  readonly records: readonly AuditedRecord[];
  /**
   * The screens' source by path: `import.meta.glob("../lib/react/**\/*.{ts,tsx}", { query: "?raw",
   * import: "default", eager: true })`.
   */
  readonly pages: Readonly<Record<string, string>>;
  /** Fields no form of the engine names, as `record.field`: a package's own page writes them. */
  readonly elsewhere?: Iterable<string>;
};

/**
 * Where a name is read or answered, not asked for: `row["x"]`, `key: "x"`, a save's fields, a
 * type's own line.
 */
const READS =
  /(?<=[\w)\]])\["\w+"\]|\bkey: "\w+"|\bfieldError\("\w+"\)|\buseSave\(\s*\[[^\]]*\]|\breadonly \w+\??:/g;
const COMMENT = /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm;

/**
 * Finds what a record keeps and no screen asks for, `record.field` each: only an import could
 * write it. app-kit's record dialog draws every field when it is given none, but its optional
 * lists (`rows`), which it leaves out without a word: those must be named in `fields`. A name is
 * looked for in all the screens, so one another record has too may hide a missing one.
 */
const auditRecordFields = ({
  records,
  pages,
  elsewhere = [],
}: RecordFieldAuditOptions): readonly string[] => {
  const sources = Object.values(pages).map((source) =>
    source.replace(COMMENT, "").replace(READS, "")
  );
  /** In a form's `fields`, or as a key of what a form of the engine's own saves. */
  const isNamed = (field: string): boolean => {
    const name = new RegExp(`"${field}"|(?<![\\w.])${field}:`);
    return sources.some((source) => name.test(source));
  };
  /** Whether a dialog of the record, or of one named as the page runs, is given no `fields`. */
  const drawsAll = (record: string): boolean =>
    sources.some((source) =>
      source
        .split(new RegExp(`\\brecord=(?:"${record}"|\\{)`))
        .slice(1)
        .some((rest) => {
          const end = rest.indexOf("/>");
          const fields = rest.indexOf("fields=");
          return fields === -1 || (end !== -1 && end < fields);
        })
    );
  const known = new Set(elsewhere);
  return records.flatMap(({ id, fields }) => {
    const isWhole = drawsAll(id);
    return Object.entries(fields)
      .filter(
        ([name, { kind, readOnly }]) =>
          readOnly !== true &&
          !(isWhole && kind !== "rows") &&
          !isNamed(name) &&
          !known.has(`${id}.${name}`)
      )
      .map(([name]) => `${id}.${name}`);
  });
};

export type { AuditedRecord, RecordFieldAuditOptions };
export { auditRecordFields };
