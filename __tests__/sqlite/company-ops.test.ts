import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { newId } from "@handijitcom/data";
import { initCompany, readCompany } from "@handijitcom/data/sqlite";
import type { DataReply, DataRequest } from "@handijitcom/data";
import { afterEach, describe, expect, test } from "vitest";

import {
  COMPANY_CHANNELS,
  ENGINE_KIT_TEXTS,
  EngineError,
} from "../../lib/index";
import {
  companyLetterhead,
  createEngineDataHost,
  defineRecordsModule,
} from "../../lib/sqlite";
import { companyOps } from "../../lib/sqlite/company-ops";
import { openOperationWorld } from "../support/operations";
import { CATEGORY, PRODUCT } from "../support/records";

const ENGINE = { name: "demo", prefix: "demo_" } as const;
const REGISTRY_ID = newId();
const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0))
    rmSync(folder, { recursive: true, force: true });
});

/** A host on a fresh folder and a caller answering the reply as it is. */
const open = (texts?: { fieldRequired: string }) => {
  const data = mkdtempSync(join(tmpdir(), "engine-company-"));
  folders.push(data);
  const host = createEngineDataHost({
    engine: ENGINE,
    modules: [
      defineRecordsModule({
        name: ENGINE.name,
        prefix: ENGINE.prefix,
        records: [CATEGORY, PRODUCT],
      }),
    ],
    records: [CATEGORY, PRODUCT],
    ...(texts === undefined ? {} : { texts }),
  });
  let id = 0;
  const ask = (request: DataRequest): DataReply => {
    id += 1;
    return host.answer(id, request);
  };
  ask({
    type: "init",
    dataDirectory: join(data, "veri"),
    backupDirectory: join(data, "yedek"),
  });
  const reply = (channel: string, input?: unknown) =>
    ask({ type: "op", channel, input, actorId: null });
  const op = (channel: string, input?: unknown): unknown => {
    const answer = reply(channel, input);
    if (!answer.ok) throw new Error(answer.error.message);
    return answer.result;
  };
  return { host, op, reply };
};

describe("the company's operations", () => {
  test("should set a new file up as the registry's company once", () => {
    const { host, op } = open();
    expect(host.channels()).toEqual(
      expect.arrayContaining(Object.values(COMPANY_CHANNELS))
    );
    expect(op(COMPANY_CHANNELS.get)).toBeNull();
    const made = op(COMPANY_CHANNELS.ensure, {
      id: REGISTRY_ID,
      name: "  Demir Gıda ",
    });
    expect(made).toMatchObject({
      id: REGISTRY_ID,
      name: "Demir Gıda",
      time_zone: "Europe/Istanbul",
      base_currency: "TRY",
      version: 1,
    });
    expect(op(COMPANY_CHANNELS.ensure, { id: newId(), name: "Başka" })).toEqual(
      made
    );
    expect(op(COMPANY_CHANNELS.get)).toEqual(made);
    host.close();
  });

  test("should name a company set up without a name or an id Firmam", () => {
    const { host, op } = open();
    expect(op(COMPANY_CHANNELS.ensure, { name: " " })).toMatchObject({
      name: "Firmam",
    });
    host.close();
    const second = open();
    expect(second.op(COMPANY_CHANNELS.ensure)).toMatchObject({
      name: "Firmam",
    });
    second.host.close();
  });

  test("should save the details checked, under the lock", () => {
    const { host, op, reply } = open();
    op(COMPANY_CHANNELS.ensure, { id: REGISTRY_ID, name: "Demir Gıda" });
    const saved = op(COMPANY_CHANNELS.save, {
      version: 1,
      phone: " 0532 123 45 67 ",
      address: "",
      tax_number: null,
      email: "bilgi@demir.com",
    });
    expect(saved).toMatchObject({
      version: 2,
      phone: "0532 123 45 67",
      address: null,
      email: "bilgi@demir.com",
    });
    expect(op(COMPANY_CHANNELS.save, { tax_office: "Kadıköy" })).toMatchObject({
      version: 3,
      tax_office: "Kadıköy",
    });
    const stale = reply(COMPANY_CHANNELS.save, { version: 1, name: "X" });
    expect(stale).toMatchObject({
      ok: false,
      error: { code: "VERSION_CONFLICT" },
    });
    const refused = reply(COMPANY_CHANNELS.save, {
      version: 0,
      name: " ",
      phone: 5,
      email: "posta",
      legal_name: "a".repeat(201),
      color: "mavi",
    });
    expect(refused).toMatchObject({
      ok: false,
      error: {
        code: "INVALID",
        fields: [
          { field: "version", message: "Bu alana sayı girin." },
          { field: "name", message: "Bu alanı doldurun." },
          { field: "phone", message: "Bu alana metin girin." },
          { field: "email", message: "Bu alana e-posta adresi girin." },
          { field: "legal_name", message: "En çok 200 karakter girin." },
          { field: "color", message: "Bu alan burada değiştirilemez." },
        ],
      },
    });
    host.close();
  });

  test("should set the file up at the first save and refuse a save of nothing", () => {
    const { host, op, reply } = open({ fieldRequired: "Firma adını yazın." });
    expect(op(COMPANY_CHANNELS.save, { phone: "0212" })).toMatchObject({
      name: "Firmam",
      phone: "0212",
      version: 1,
    });
    expect(reply(COMPANY_CHANNELS.save, "metin")).toMatchObject({
      ok: false,
      error: {
        code: "INVALID",
        fields: [{ field: "name", message: "Firma adını yazın." }],
      },
    });
    host.close();
    const named = open();
    expect(named.op(COMPANY_CHANNELS.save, { name: "Kaya" })).toMatchObject({
      name: "Kaya",
    });
    named.host.close();
  });

  test("should keep the address's parts and the owner's names, the phone as it is read", () => {
    const { host, op, reply } = open();
    expect(
      op(COMPANY_CHANNELS.save, {
        name: "Usta Oto",
        district: "Kadıköy",
        city: "İstanbul",
        postal_code: "34710",
        first_name: "Ali",
        last_name: "Usta",
        phone: "02124445566",
        tax_number: "123 456 7890",
      })
    ).toMatchObject({
      district: "Kadıköy",
      city: "İstanbul",
      postal_code: "34710",
      first_name: "Ali",
      last_name: "Usta",
      phone: "0212 444 55 66",
      tax_number: "1234567890",
      version: 1,
    });
    // One that is not a Turkish number stays as typed; a save without the phone keeps it.
    expect(op(COMPANY_CHANNELS.save, { phone: " 444 1 234 " })).toMatchObject({
      phone: "444 1 234",
    });
    expect(op(COMPANY_CHANNELS.save, { name: "Usta 2" })).toMatchObject({
      phone: "444 1 234",
    });
    expect(op(COMPANY_CHANNELS.save, { phone: "" })).toMatchObject({
      phone: null,
    });
    expect(
      op(COMPANY_CHANNELS.save, { tax_number: "10000000146" })
    ).toMatchObject({ tax_number: "10000000146" });
    for (const tax_number of ["12", "1234567891", "10000000147"])
      expect(reply(COMPANY_CHANNELS.save, { tax_number })).toMatchObject({
        ok: false,
        error: { code: "INVALID", fields: [{ field: "tax_number" }] },
      });
    host.close();
  });

  test("should not judge again a tax number the file already keeps", () => {
    const { data } = openOperationWorld();
    const company = initCompany(data, {
      id: REGISTRY_ID,
      name: "Eski",
      tax_number: "111",
    });
    const save = companyOps(data, ENGINE_KIT_TEXTS, (_label, work) => work())[
      COMPANY_CHANNELS.save
    ];
    expect(
      save?.({ version: company.version, tax_number: "111", city: "Van" })
    ).toMatchObject({ tax_number: "111", city: "Van" });
    expect(() => save?.({ tax_number: "112" })).toThrow(EngineError);
  });

  test("should take a change of the details back as one step", () => {
    const { data, undo } = openOperationWorld();
    initCompany(data, { id: REGISTRY_ID, name: "Demir" });
    const ops = companyOps(data, ENGINE_KIT_TEXTS, undo.track);
    ops[COMPANY_CHANNELS.save]?.({ name: "Kaya", city: "Van" });
    expect(undo.undo()?.label).toBe("Firma bilgileri değiştirildi");
    expect(readCompany(data)).toMatchObject({ name: "Demir", city: null });
  });

  test("should give a printout the company's letterhead", () => {
    const { data } = openOperationWorld();
    // As `document-theme`'s `DocumentCompany` asks for it, without a cast; an empty name is
    // what doc-template reports as missing.
    const letterhead: {
      name: string;
      legalName?: string | null;
      address?: string | null;
      taxOffice?: string | null;
      taxNumber?: string | null;
      phone?: string | null;
      email?: string | null;
      logo?: string | null;
    } = companyLetterhead(data);
    expect(letterhead).toEqual({ name: "" });
    const company = initCompany(data, {
      id: REGISTRY_ID,
      name: "Demir",
      legal_name: "",
      address: "Moda Cad. 5",
      phone: "05321234567",
    });
    expect(companyLetterhead(data)).toEqual({
      name: company.name,
      legalName: null,
      address: "Moda Cad. 5",
      taxOffice: null,
      taxNumber: null,
      phone: "0532 123 45 67",
      email: null,
      logo: null,
    });
  });

  test.each([
    [
      "Atatürk Cad. 5",
      "34000",
      "Kadıköy",
      "İstanbul",
      "Atatürk Cad. 5, 34000 Kadıköy / İstanbul",
    ],
    [
      "Moda Cad. 5, ",
      null,
      "Kadıköy",
      "İstanbul",
      "Moda Cad. 5, Kadıköy / İstanbul",
    ],
    [
      "Moda Cad. 5 KADIKÖY/ISTANBUL",
      null,
      "Kadıköy",
      "İstanbul",
      "Moda Cad. 5 KADIKÖY/ISTANBUL",
    ],
    [
      "Moda Cad. 5 Kadıköy",
      "34710",
      "Kadıköy",
      "İstanbul",
      "Moda Cad. 5 Kadıköy, 34710 İstanbul",
    ],
    ["Vanlı Sok. 3", null, null, "Van", "Vanlı Sok. 3, Van"],
    [
      "İstanbul Cad. 12, Bakırköy",
      null,
      "Bakırköy",
      "İstanbul",
      "İstanbul Cad. 12, Bakırköy, İstanbul",
    ],
    [
      "İSTANBUL CADDESİ 12",
      "34140",
      "Bakırköy",
      "İstanbul",
      "İSTANBUL CADDESİ 12, 34140 Bakırköy / İstanbul",
    ],
    [
      "Bakırköy Mah. Ankara Yolu 3",
      null,
      "Bakırköy",
      "Ankara",
      "Bakırköy Mah. Ankara Yolu 3, Bakırköy / Ankara",
    ],
    [
      "İstanbul Cad. 12 Bakırköy/İstanbul",
      null,
      "Bakırköy",
      "İstanbul",
      "İstanbul Cad. 12 Bakırköy/İstanbul",
    ],
    ["Ankara Cad", null, null, "Ankara", "Ankara Cad, Ankara"],
    ["Ankara Caddebostan 3", null, null, "Ankara", "Ankara Caddebostan 3"],
    ["Çarşı 1", null, "Bolu", "Bolu", "Çarşı 1, Bolu"],
    [null, "34000", "Kadıköy", null, "34000 Kadıköy"],
    ["Moda Cad. 5", " ", "", null, "Moda Cad. 5"],
    [null, null, null, null, null],
  ])(
    "should head a letter with the address %j, %j, %j, %j",
    (address, postal_code, district, city, line) => {
      const { data } = openOperationWorld();
      initCompany(data, {
        id: REGISTRY_ID,
        name: "Demir",
        address,
        postal_code,
        district,
        city,
      });
      expect(companyLetterhead(data).address).toBe(line);
    }
  );

  test.each([
    "Cad.",
    "Cadde",
    "Caddesi",
    "Sok.",
    "Sokak",
    "Sokağı",
    "Sk.",
    "Bulv.",
    "Bulvar",
    "Bulvarı",
    "Blv.",
    "Mah.",
    "Mahalle",
    "Mahallesi",
    "Meydan",
    "Meydanı",
    "Yolu",
    "Apt.",
    "Sitesi",
  ])("should not take the city before %j as the address's city", (word) => {
    const { data } = openOperationWorld();
    initCompany(data, {
      id: REGISTRY_ID,
      name: "Demir",
      address: `İzmir ${word} 5`,
      city: "İzmir",
    });
    expect(companyLetterhead(data).address).toBe(`İzmir ${word} 5, İzmir`);
  });

  // 1.10: Ayarlar › Firma's logo, shown on printouts only.
  test("should keep, give and remove the logo printouts carry, and refuse what is no image", () => {
    const { host, op, reply } = open();
    const png = `data:image/png;base64,${Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2,
    ]).toString("base64")}`;
    const svg = `data:image/svg+xml;base64,${Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 4 2"/>'
    ).toString("base64")}`;
    expect(op(COMPANY_CHANNELS.logo)).toBeNull();
    /* A file with no company yet is set up first. */
    expect(op(COMPANY_CHANNELS.saveLogo, { logo: png })).toBe(png);
    expect(op(COMPANY_CHANNELS.get)).toMatchObject({ name: "Firmam" });
    expect(op(COMPANY_CHANNELS.logo)).toBe(png);
    expect(op(COMPANY_CHANNELS.saveLogo, { logo: svg })).toBe(svg);
    expect(op(COMPANY_CHANNELS.saveLogo, { logo: null })).toBeNull();
    expect(op(COMPANY_CHANNELS.logo)).toBeNull();
    for (const input of [
      { logo: "data:text/plain;base64,AAAA" },
      { logo: 7 },
      {},
      null,
    ]) {
      const answer = reply(COMPANY_CHANNELS.saveLogo, input);
      expect(answer.ok).toBe(false);
    }
    const script = `data:image/svg+xml;base64,${Buffer.from(
      "<svg><script>x()</script></svg>"
    ).toString("base64")}`;
    expect(reply(COMPANY_CHANNELS.saveLogo, { logo: script }).ok).toBe(false);
    host.close();
  });
});
