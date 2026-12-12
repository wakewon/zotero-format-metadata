import { getString } from "../../utils/locale";
import { defineRule } from "./rule-base";

export function removeLeadingZeros(input: string): string {
  return input.replace(/\b0+(\d+)/g, "$1");
}

function createRule(targetItemField: "issue" | "volume") {
  return defineRule({
    id: `no-${targetItemField}-extra-zeros`,
    scope: "field",
    targetItemTypes: ["journalArticle"],
    targetItemField,
    apply: ({ item }) => {
      const fieldValue = item.getField(targetItemField);
      const newFieldValue = removeLeadingZeros(fieldValue);
      if (newFieldValue !== fieldValue)
        item.setField(targetItemField, newFieldValue);
    },
  });
}

// Pages may contain a publisher's article number, including significant zeros.
// Even an explicit 0-N range may be a placeholder for an online-first article.
export const NoPagesExtraZeros = defineRule({
  id: "no-pages-extra-zeros",
  scope: "field",
  targetItemTypes: ["journalArticle"],
  targetItemField: "pages",
  readOnly: true,
  apply({ item, report }) {
    const pages = item.getField("pages").trim();
    if (/^0\s*[-–—]\s*[1-9]\d*$/.test(pages)) {
      report({
        level: "warning",
        message: getString("rule-no-pages-extra-zeros-report-message", { args: { pages } }),
      });
    }
  },
});

export const NoIssueExtraZeros = createRule("issue");
export const NoVolumeExtraZeros = createRule("volume");
