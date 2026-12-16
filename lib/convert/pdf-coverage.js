/** Text coverage is not visual completeness: a textless page may be blank, scanned or a chart. */
export function pdfTextCoverage(pageCount, textPages) {
  if (!Number.isSafeInteger(pageCount) || pageCount <= 0 || !Array.isArray(textPages)) return null;
  const covered = new Set(textPages.filter(page => Number.isSafeInteger(page) && page >= 1 && page <= pageCount));
  const missingTextPages = Array.from({ length: pageCount }, (_, i) => i + 1).filter(page => !covered.has(page));
  return { totalPages: pageCount, textPageCount: covered.size, missingTextPages,
    status: missingTextPages.length > 0 ? "missing-text-pages" : "text-on-all-pages" };
}

export function coverageNotes(coverage) {
  if (!coverage || coverage.missingTextPages.length === 0) return [];
  const pages = coverage.missingTextPages.slice(0, 20).join(", ");
  return [`Text coverage ${coverage.textPageCount}/${coverage.totalPages} pages; no text was extracted from pages ${pages}${coverage.missingTextPages.length > 20 ? " and others" : ""}, which may be blank, scanned or chart pages. Check the original pages and OCR them separately if needed; text on the other pages does not mean charts, formulas and layout are fully preserved.`];
}
