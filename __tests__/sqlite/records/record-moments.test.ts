// A sheet's own moments (Excel date cells), as main reads the file and hands its rows over, and the
// same moments written as text.
import { readSpreadsheet, writeXlsx } from "@handijitcom/data/sheet";
import { wireRows } from "@handijitcom/data";
import { describe, expect, test } from "vitest";

import { readCell, writeCell } from "../../../lib/index";
import type { FieldDef } from "../../../lib/index";

const FIELDS = {
  wall: { kind: "wall-time", label: "Alış" },
  instant: { kind: "instant", label: "Kayıt" },
  day: { kind: "date", label: "Gün" },
  time: { kind: "time-of-day", label: "Saat" },
} as const satisfies Record<string, FieldDef>;

/** A column of a real .xlsx file, as the data process gets it. */
const columnOf = (cells: readonly (Date | string)[]) => {
  const file = readSpreadsheet(
    writeXlsx([
      {
        name: "S",
        columns: [{ header: "Alan", kind: "datetime" }],
        rows: cells.map((cell) => [cell]),
      },
    ]),
    "a.xlsx"
  );
  if (!file.ok) throw new Error(file.message);
  return wireRows(file.sheets[0]?.rows ?? [], { withTime: true })
    .slice(1)
    .map(([cell]) => cell ?? null);
};
const valuesOf = (
  field: FieldDef,
  cells: readonly (Date | string)[],
  options = {}
) =>
  columnOf(cells).map((cell) => {
    const read = readCell(field, cell, options);
    return read.ok ? read.value : read.message;
  });
const at = (text: string): Date => new Date(`${text}Z`);

describe("a moment from a spreadsheet", () => {
  test("should keep a wall clock's hour and minute, midnight too, and drop its seconds", () => {
    expect(
      valuesOf(FIELDS.wall, [
        at("2030-03-05T14:30:00"),
        at("2030-03-05T00:00:00"),
        at("2030-03-05T14:30:45"),
        "05.03.2030 14:30",
        "05.03.2030 9:05:10",
        "2030-03-05 14:30",
      ])
    ).toEqual([
      "2030-03-05T14:30",
      "2030-03-05T00:00",
      "2030-03-05T14:30",
      "2030-03-05T14:30",
      "2030-03-05T09:05",
      "2030-03-05T14:30",
    ]);
  });

  test("should refuse a day alone: nobody said the hour", () => {
    const words = "Bu alana bir tarih ve saat girin.";
    expect(
      valuesOf(FIELDS.wall, [at("2030-03-05T00:00:00"), "05.03.2030"])
    ).toEqual([words, words]);
  });

  test("should read a day whose column has times, and one without", () => {
    expect(
      valuesOf(FIELDS.day, [
        at("2030-03-05T14:30:00"),
        at("2030-03-06T00:00:00"),
        "07.03.2030",
        "07.03.2030 10:00",
        "yarın",
      ])
    ).toEqual([
      "2030-03-05",
      "2030-03-06",
      "2030-03-07",
      "2030-03-07",
      "Bu alana bir tarih girin.",
    ]);
  });

  test("should read a time alone, with seconds or without", () => {
    // A time cell is a part of a day: read from the day a sheet counts from.
    const cells = wireRows(
      [
        [at("1899-12-30T14:30:00")],
        [at("1899-12-30T09:05:30")],
        ["9:05"],
        ["14:30:00"],
        ["öğlen"],
      ],
      { withTime: true }
    );
    expect(
      cells.map(([cell]) => {
        const read = readCell(FIELDS.time, cell ?? null);
        return read.ok ? read.value : read.message;
      })
    ).toEqual([
      "14:30",
      "09:05",
      "09:05",
      "14:30",
      "Bu alana SS:DD biçiminde bir saat girin.",
    ]);
  });

  test("should read an instant in the company's time zone, and take back what it exports", () => {
    expect(
      valuesOf(FIELDS.instant, [
        at("2030-03-05T14:30:00"),
        "05.03.2030 14:30",
        "2030-03-05T11:30:00.000Z",
        "05.03.2030",
        "31.02.2030 10:00",
        "05.03.2030 25:00",
      ])
    ).toEqual([
      "2030-03-05T11:30:00.000Z",
      "2030-03-05T11:30:00.000Z",
      "2030-03-05T11:30:00.000Z",
      "Bu alana bir tarih ve saat girin.",
      "Bu alana bir tarih ve saat girin.",
      "Bu alana bir tarih ve saat girin.",
    ]);
    expect(
      valuesOf(FIELDS.instant, ["05.03.2030 14:30"], { timeZone: "Etc/UTC" })
    ).toEqual(["2030-03-05T14:30:00.000Z"]);
    for (const [field, value] of [
      [FIELDS.instant, "2030-03-05T11:30:00.000Z"],
      [FIELDS.wall, "2030-03-05T14:30"],
      [FIELDS.day, "2030-03-05"],
    ] as const)
      expect(valuesOf(field, [writeCell(field, value) as Date])).toEqual([
        value,
      ]);
  });
});
