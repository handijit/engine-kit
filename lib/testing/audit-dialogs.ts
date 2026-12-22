/** What `auditDialogs` reads. */
type DialogAuditOptions = {
  /**
   * The screens' source by path: `import.meta.glob("../lib/react/**\/*.tsx", { query: "?raw",
   * import: "default", eager: true })`.
   */
  readonly pages: Readonly<Record<string, string>>;
  /** Paths (their ends) whose plain `Modal` holds a field and drops nothing: a search in a list. */
  readonly reads?: Iterable<string>;
};

/** What a form is built of. */
const FIELD = /<(?:form|Field|FormGrid|FormGridItem)\b/;

/** The source without its comments, which may name a component. */
const codeOf = (source: string): string =>
  source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");

/** Every element of a name with what stands in it; one that closes itself holds nothing. */
const elements = (code: string, name: string): readonly string[] =>
  code
    .split(new RegExp(`<${name}\\b`))
    .slice(1)
    .map((rest) => rest.slice(0, Math.max(0, rest.indexOf(`</${name}>`))));

/**
 * Finds the dialogs of an engine that lose what is typed in them, one line each: app-kit's
 * `WriteFormDialog` follows what was entered, asks before it is dropped and is closed to writing
 * while the program is read-only; ui's own `FormDialog` and a `Modal` with fields do none of it. A
 * dialog that writes nothing (what to print) is `WriteFormDialog isWrite={false}`.
 */
const auditDialogs = ({
  pages,
  reads = [],
}: DialogAuditOptions): readonly string[] => {
  const allowed = [...reads];
  return Object.entries(pages)
    .flatMap(([path, source]) => {
      const code = codeOf(source);
      return [
        ...elements(code, "FormDialog").map(
          () => `${path}: FormDialog; WriteFormDialog keeps what is typed`
        ),
        ...(allowed.some((end) => path.endsWith(end))
          ? []
          : elements(code, "Modal")
              .filter((body) => FIELD.test(body))
              .map(
                () => `${path}: a Modal with fields; WriteFormDialog keeps them`
              )),
      ];
    })
    .sort();
};

export type { DialogAuditOptions };
export { auditDialogs };
