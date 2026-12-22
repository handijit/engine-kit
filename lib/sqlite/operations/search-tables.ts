/**
 * The shared packages' full-text indexes, each with the table that numbers its rows. An index is no
 * registered table: no mark covers its words, so what removes the numbered row removes them.
 */
const SEARCH_TABLES: readonly {
  readonly rows: string;
  readonly index: string;
}[] = [
  { rows: "asset_search_row", index: "asset_object_fts" },
  { rows: "attachment_file_search_row", index: "attachment_file_fts" },
  {
    rows: "commercialdocument_search_row",
    index: "commercialdocument_document_fts",
  },
  { rows: "product_search_row", index: "product_product_fts" },
];

export { SEARCH_TABLES };
