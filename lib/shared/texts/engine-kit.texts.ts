/** Every sentence the package shows a user, in Turkish; each factory takes `texts` to replace any. */
type EngineKitTexts = {
  /** The heading of the one sidebar group that holds a sector package's screens (G2). */
  sectorGroup: string;
  /** The settings group of a sector package's settings. */
  sectorSettings: string;
  /** An operation's input that its channel's schema refused. */
  invalidInput: string;
  /** A removal refused because another record still points at the record. */
  inUse: string;
  /** A sector setting given a value of the wrong kind or out of its range. */
  invalidSetting: string;
  /** The company's bank accounts (Ayarlar › Firma). */
  bankAccountsMany: (max: number) => string;
  ibanWrong: string;
  ibanTwice: string;
  /** A sector setting the sector does not declare. */
  unknownSetting: string;
  /** A record's required field left empty. */
  fieldRequired: string;
  /** A field given a value of another kind (`kind`: what it takes, in words). */
  fieldKind: (kind: string) => string;
  /** A text longer than the field takes. */
  fieldTooLong: (max: number) => string;
  /** A text shorter than the field takes, and one that is not exactly as long as it must be. */
  fieldTooShort: (min: number) => string;
  fieldLength: (length: number) => string;
  /** A number out of bounds that are not known in the user's unit, and one below zero's bound. */
  fieldTooBig: string;
  fieldTooSmall: string;
  fieldNotNegative: string;
  fieldPositive: string;
  /** A value refused for any other reason. */
  fieldInvalid: string;
  /** A number below the field's least value (as the user reads it). */
  fieldBelow: (min: string) => string;
  /** A number above the field's greatest value (as the user reads it). */
  fieldAbove: (max: string) => string;
  /** A field the record does not have, or one a bulk update may not set. */
  fieldUnknown: string;
  /** A yes to a question the record's save does not read. */
  acceptUnread: string;
  /** A `rows` field's cell refused: the row's number from 1, the column's label, why. */
  rowsCell: (row: number, column: string, message: string) => string;
  /** A `rows` field given more rows than it keeps. */
  rowsTooMany: (max: number) => string;
  /** An export or a printed list with more rows than are given at once. */
  exportTooLong: (max: number) => string;
  /** Fewer rows given than are needed. */
  rowsTooFew: (min: number) => string;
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
  /** An import row whose key matches more than one row of the same file. */
  importDuplicateKey: string;
  /** An import row whose choice updates a record that is not one of its candidates. */
  importNotCandidate: string;
  /** The question of the import's rows that ask one thing: how many, and what is wrong with them. */
  importAsks: (count: number, what: string) => string;
  /** The same where only the first row's own question is known. */
  importAsksFirst: (count: number, question: string) => string;
  /** An import undo step whose record someone changed after the import. */
  importChanged: string;
  /** The undo step of a save, a removal, a restore and a bulk action ("Ürün A kaydedildi"). */
  undoSaved: (title: string) => string;
  undoRemoved: (title: string) => string;
  undoRestored: (title: string) => string;
  undoBulkUpdated: (count: number) => string;
  undoBulkRemoved: (count: number) => string;
  /** A stored setting changed without the version it was read at. */
  versionRequired: string;
  /** The undo step of a setting's change and of the company's details. */
  settingChanged: string;
  companyChanged: string;
  /** An export asked for a kind of record the program does not export. */
  transferKindUnknown: string;
  /** Sample data asked for while it is loaded. */
  sampleLoaded: string;
  /** A sample script stopped by a refusal, whose own sentence follows: the whole load is undone. */
  sampleRefused: string;
  /** Before the sentence of what the setup script was refused with. */
  setupRefused: string;
  /** A kind of business the first start does not offer. */
  setupUnknown: string;
  /** A sample a record of the user's own leans on: it is not removed. */
  sampleUsed: string;
  /** A removal asked with a reading that no longer holds. */
  removalChanged: string;
  /** A removal something holds (its `blockers`). */
  removalHeld: string;
  /** A boolean in an export and a print. */
  yes: string;
  no: string;
};

/** "1.000" for a thousand: Turkish digit grouping, made when a message needs it. */
const formatCount = (value: number): string =>
  new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(value);

const ENGINE_KIT_TEXTS: Readonly<EngineKitTexts> = Object.freeze({
  sectorGroup: "Sektör",
  sectorSettings: "Sektör",
  invalidInput: "Girilen bilgiler geçerli değil. İşaretli alanları düzeltin.",
  inUse:
    "Bu kayıt başka kayıtlarda kullanılıyor; silinemez. Silmek yerine pasif yapın.",
  invalidSetting: "Bu ayar için geçerli bir değer seçin.",
  bankAccountsMany: (max: number): string =>
    `En çok ${String(max)} banka hesabı yazılır.`,
  ibanWrong: "IBAN yanlış. TR ile başlayan 26 karakteri denetleyin.",
  ibanTwice: "Bu IBAN yukarıda yazılı.",
  unknownSetting: "Bu ayar bu programda yok.",
  fieldRequired: "Bu alanı doldurun.",
  fieldKind: (kind: string): string => `Bu alana ${kind} girin.`,
  fieldTooLong: (max: number): string =>
    `En çok ${formatCount(max)} karakter girin.`,
  fieldTooShort: (min: number): string =>
    `En az ${formatCount(min)} karakter girin.`,
  fieldLength: (length: number): string =>
    `Tam ${formatCount(length)} karakter girin.`,
  fieldTooBig: "Bu değer çok büyük. Daha küçük bir değer girin.",
  fieldTooSmall: "Bu değer çok küçük. Daha büyük bir değer girin.",
  fieldNotNegative: "Sıfır ya da daha büyük bir değer girin.",
  fieldPositive: "Sıfırdan büyük bir değer girin.",
  fieldInvalid: "Geçerli bir değer girin.",
  fieldBelow: (min: string): string => `En az ${min} girin.`,
  fieldAbove: (max: string): string => `En çok ${max} girin.`,
  fieldUnknown: "Bu alan burada değiştirilemez.",
  acceptUnread: "Verdiğiniz onay burada işlenemiyor; kayıt yapılmadı.",
  rowsCell: (row: number, column: string, message: string): string =>
    `${formatCount(row)}. satır, ${column}: ${message}`,
  exportTooLong: (max: number): string =>
    `Tek seferde en çok ${formatCount(max)} kayıt alınabilir. Listeyi süzerek parça parça alın.`,
  rowsTooMany: (max: number): string =>
    `En çok ${formatCount(max)} satır girin.`,
  rowsTooFew: (min: number): string => `En az ${formatCount(min)} satır girin.`,
  valueTaken: "Bu değer başka bir kayıtta kullanılıyor. Başka bir değer girin.",
  refMissing: "Seçilen kayıt bulunamadı ya da silinmiş. Başka bir kayıt seçin.",
  recordNotFound:
    "Kayıt bulunamadı. Silinmiş olabilir; listeyi yenileyip yeniden deneyin.",
  restoreByUndo:
    'Bu kayıt çöp kutusundan geri getirilemez. Silindiği ekrandaki "Geri al" ile geri getirin.',
  moduleOff: "Bu bölüm bu programda kapalı.",
  staleCursor: "Liste değişti. Listeyi baştan yükleyin.",
  importRounded: "Ondalık haneler alanın hassasiyetine yuvarlandı.",
  importDuplicateKey:
    "Bu anahtar dosyada birden çok satırda var. Satırlardan birini çıkarın.",
  importNotCandidate:
    "Seçilen kayıt bu satırın olası mükerrerleri arasında değil. Önizlemeyi yenileyip yeniden seçin.",
  importAsks: (count: number, what: string): string =>
    `${formatCount(count)} satırda ${what}. Yine de alınsın mı?`,
  importAsksFirst: (count: number, question: string): string =>
    `${formatCount(count)} satırda onay gerekiyor. İlkinde yazan: ${question}`,
  importChanged:
    "Kayıt içe aktarmadan sonra değiştirildiği için geri alınmadı.",
  undoSaved: (title: string): string => `${title} kaydedildi`,
  undoRemoved: (title: string): string => `${title} silindi`,
  undoRestored: (title: string): string => `${title} geri getirildi`,
  undoBulkUpdated: (count: number): string =>
    `${formatCount(count)} kayıt toplu güncellendi`,
  undoBulkRemoved: (count: number): string =>
    `${formatCount(count)} kayıt toplu silindi`,
  versionRequired: "Kaydı değiştirmek için okunduğu sürümü de gönderin.",
  settingChanged: "Ayar değiştirildi",
  companyChanged: "Firma bilgileri değiştirildi",
  transferKindUnknown: "Bu kayıt türü dışa ya da içe aktarılmaz.",
  sampleLoaded:
    "Örnek veri zaten yüklü; yeniden yüklemek için önce örnek veriyi silin.",
  sampleRefused: "Örnek veri yüklenemedi; hiçbir satır eklenmedi.",
  setupRefused: "Hazır listeler yazılamadı; hiçbir satır eklenmedi.",
  setupUnknown: "Bu seçenek programda yok.",
  sampleUsed:
    "Örnek kayıtlardan birini kendi kaydınızda kullandınız; örnek veri silinmedi. Önce o kaydınızı silin ya da başka kayda bağlayın.",
  removalChanged:
    "Siz bakarken kayıtlar değişti; hiçbir şey silinmedi. Silinecekleri yeniden gözden geçirin.",
  removalHeld:
    "Buna bağlı, önce sizin sonuçlandırmanız gereken kayıtlar var; hiçbir şey silinmedi.",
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
