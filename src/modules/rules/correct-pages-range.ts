import { getString } from "../../utils/locale";
import { defineRule } from "./rule-base";

export const CorrectPagesRange = defineRule({
  id: "correct-pages-range",
  scope: "field",
  targetItemTypes: ["journalArticle"],
  targetItemField: "pages",
  readOnly: true,
  apply({ item, report }) {
    // Neither a PDF's length nor a single number establishes journal pagination.
    const pages = item.getField("pages").trim();
    if (!pages) {
      report({
        level: "warning",
        message: getString("rule-correct-pages-range-report-empty"),
      });
    }
    else if (/^(?:\d+\s*[-–—]|[-–—]\s*\d+)$/.test(pages)) {
      report({
        level: "warning",
        message: getString("rule-correct-pages-range-report-incomplete", { args: { pages } }),
      });
    }
  },
});
