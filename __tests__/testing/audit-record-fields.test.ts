import { expect, test } from "vitest";

import { auditRecordFields } from "../../lib/testing";

const text = { kind: "text" };
const rows = { kind: "rows" };
const audit = (pages: Record<string, string>, elsewhere?: string[]) =>
  auditRecordFields({
    records: [
      {
        id: "price_list",
        fields: {
          name: text,
          lines: rows,
          count: { kind: "integer", readOnly: true },
        },
      },
      { id: "service", fields: { price: text, supplies: rows } },
    ],
    pages,
    ...(elsewhere === undefined ? {} : { elsewhere }),
  });

test("should name the lists the record dialog leaves out, and what no dialog names", () => {
  expect(
    audit({
      "a.tsx": `<RecordListSettings record="price_list" label="Fiyat listeleri" />
        <ProgramRecordDialog record="service" fields={["price"]} />`,
      // Read, answered and spoken of, never asked for.
      "b.tsx": `// "supplies"
        const save = useSave(["services", "supplies"]);
        type Row = { readonly supplies: string }; row["supplies"]; save.fieldError("supplies"); ({ key: "supplies" });`,
    })
  ).toEqual(["price_list.lines", "service.supplies"]);
});

test("should pass what a dialog names and what is written elsewhere", () => {
  expect(
    audit(
      {
        "a.tsx": `<ProgramRecordDialog record="price_list" fields={["name", "lines"]} />
          <ProgramRecordDialog record="service">`,
      },
      ["service.supplies"]
    )
  ).toEqual([]);
  // Which record it draws is known as the page runs: only the lists it leaves out are missing.
  expect(
    audit({ "a.tsx": `<ProgramRecordDialog record={kind} title="Yeni" />` })
  ).toEqual(["price_list.lines", "service.supplies"]);
  // A form of the engine's own, by the keys it saves.
  expect(
    audit({
      "a.tsx": `call("save", { name: "a", lines: [], price: 1, supplies })`,
    })
  ).toEqual(["service.supplies"]);
});
