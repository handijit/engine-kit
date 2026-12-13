import type { TrialWindow } from "../../types/trial";

/** Every sentence the package shows a user, in Turkish; each factory takes `texts` to replace any. */
type EngineKitTexts = {
  /** The heading of the one sidebar group that holds a sector package's screens (G2). */
  sectorGroup: string;
  /** The settings group of a sector package's settings. */
  sectorSettings: string;
  /** A write refused because no license (trial or subscription) is in force. */
  notEntitled: string;
  /** A write refused because a trial counter is used up. */
  limitReached: (label: string, window: TrialWindow, max: number) => string;
  /** An operation's input that its channel's schema refused. */
  invalidInput: string;
  /** A removal refused because another record still points at the record. */
  inUse: string;
  /** A sector setting given a value of the wrong kind or out of its range. */
  invalidSetting: string;
  /** A sector setting the sector does not declare. */
  unknownSetting: string;
  /** A record's required field left empty. */
  fieldRequired: string;
  /** A field given a value of another kind (`kind`: what it takes, in words). */
  fieldKind: (kind: string) => string;
  /** A text longer than the field takes. */
  fieldTooLong: (max: number) => string;
  /** A number below the field's least value (as the user reads it). */
  fieldBelow: (min: string) => string;
  /** A number above the field's greatest value (as the user reads it). */
  fieldAbove: (max: string) => string;
  /** A field the record does not have, or one a bulk update may not set. */
  fieldUnknown: string;
  /** A `rows` field's cell refused: the row's number from 1, the column's label, why. */
  rowsCell: (row: number, column: string, message: string) => string;
  /** A `rows` field given more rows than it keeps. */
  rowsTooMany: (max: number) => string;
  /** A code or a unique field another live record has. */
  valueTaken: string;
  /** A reference to a record that is not there or is deleted. */
  refMissing: string;
  /** A record that is not there (or is in the bin when a live one was asked for). */
  recordNotFound: string;
  /** A restore of a record whose owner brings a removal back only by the undo. */
  restoreByUndo: string;
  /** An operation of a module the program has turned off. */
  moduleOff: string;
  /** A list's page asked for with a cursor of another order or another query. */
  staleCursor: string;
  /** An import cell rounded to the field's scale (data contract §4.4). */
  importRounded: string;
  /** An import that would add more records than the trial leaves. */
  importTooMany: (max: number) => string;
  /** An import row whose key matches more than one row of the same file. */
  importDuplicateKey: string;
  /** An import row whose choice updates a record that is not one of its candidates. */
  importNotCandidate: string;
  /** An import undo step whose record someone changed after the import. */
  importChanged: string;
  /** The undo step of a save, a removal, a restore and a bulk action ("Ürün A kaydedildi"). */
  undoSaved: (title: string) => string;
  undoRemoved: (title: string) => string;
  undoRestored: (title: string) => string;
  undoBulkUpdated: (count: number) => string;
  undoBulkRemoved: (count: number) => string;
  /** A boolean in an export and a print. */
  yes: string;
  no: string;
};

/** "1.000" for a thousand: Turkish digit grouping, made when a message needs it. */
const formatCount = (value: number): string =>
  new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(value);

const WINDOW_PHRASE: Readonly<Record<TrialWindow, string>> = {
  total: "en çok",
  structure: "en çok",
  monthly: "ayda en çok",
  daily: "günde en çok",
};

const ENGINE_KIT_TEXTS: Readonly<EngineKitTexts> = Object.freeze({
  sectorGroup: "Sektör",
  sectorSettings: "Sektör",
  notEntitled:
    "Deneme süreniz doldu. Kayıt eklemek ve değiştirmek için abone olun; verileriniz yerinde duruyor.",
  limitReached: (label: string, window: TrialWindow, max: number): string =>
    `Deneme sürümünde ${WINDOW_PHRASE[window]} ${formatCount(max)} ${label} kullanılabilir. Sınırsız kullanım için abone olun.`,
  invalidInput: "Girilen bilgiler geçerli değil. İşaretli alanları düzeltin.",
  inUse:
    "Bu kayıt başka kayıtlarda kullanılıyor; silinemez. Silmek yerine pasif yapın.",
  invalidSetting: "Bu ayar için geçerli bir değer seçin.",
  unknownSetting: "Bu ayar bu programda yok.",
  fieldRequired: "Bu alanı doldurun.",
  fieldKind: (kind: string): string => `Bu alana ${kind} girin.`,
  fieldTooLong: (max: number): string =>
    `En çok ${formatCount(max)} karakter girin.`,
  fieldBelow: (min: string): string => `En az ${min} girin.`,
  fieldAbove: (max: string): string => `En çok ${max} girin.`,
  fieldUnknown: "Bu alan burada değiştirilemez.",
  rowsCell: (row: number, column: string, message: string): string =>
    `${formatCount(row)}. satır, ${column}: ${message}`,
  rowsTooMany: (max: number): string =>
    `En çok ${formatCount(max)} satır girin.`,
  valueTaken: "Bu değer başka bir kayıtta kullanılıyor. Başka bir değer girin.",
  refMissing: "Seçilen kayıt bulunamadı ya da silinmiş. Başka bir kayıt seçin.",
  recordNotFound:
    "Kayıt bulunamadı. Silinmiş olabilir; listeyi yenileyip yeniden deneyin.",
  restoreByUndo:
    'Bu kayıt çöp kutusundan geri getirilemez. Silindiği ekrandaki "Geri al" ile geri getirin.',
  moduleOff: "Bu bölüm bu programda kapalı.",
  staleCursor: "Liste değişti. Listeyi baştan yükleyin.",
  importRounded: "Ondalık haneler alanın hassasiyetine yuvarlandı.",
  importTooMany: (max: number): string =>
    `Deneme sürümünde en çok ${formatCount(max)} yeni kayıt daha eklenebilir. Dosyayı bölün ya da abone olun.`,
  importDuplicateKey:
    "Bu anahtar dosyada birden çok satırda var. Satırlardan birini çıkarın.",
  importNotCandidate:
    "Seçilen kayıt bu satırın olası mükerrerleri arasında değil. Önizlemeyi yenileyip yeniden seçin.",
  importChanged:
    "Kayıt içe aktarmadan sonra değiştirildiği için geri alınmadı.",
  undoSaved: (title: string): string => `${title} kaydedildi`,
  undoRemoved: (title: string): string => `${title} silindi`,
  undoRestored: (title: string): string => `${title} geri getirildi`,
  undoBulkUpdated: (count: number): string =>
    `${formatCount(count)} kayıt toplu güncellendi`,
  undoBulkRemoved: (count: number): string =>
    `${formatCount(count)} kayıt toplu silindi`,
  yes: "Evet",
  no: "Hayır",
});

/** The package's texts with any of them replaced. */
const textsWith = (texts: Partial<EngineKitTexts> = {}): EngineKitTexts => ({
  ...ENGINE_KIT_TEXTS,
  ...texts,
});

export type { EngineKitTexts };
export { ENGINE_KIT_TEXTS, textsWith };
