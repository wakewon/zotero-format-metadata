import { getUsedItemFields } from "../../utils/zotero";
import { defineRule } from "./rule-base";

/**
 * Strip plugin-generated ranking data from standard fields. A short title
 * may be an acronym or a translation, so do not infer misuse from its text.
 *
 * @see https://github.com/northword/zotero-format-metadata/issues/49
 * @see https://gitee.com/zotero-chinese/zotero-chinese/issues/I6W1QY
 */
export const NoFieldMisuse = defineRule({
  id: "no-field-misuse",
  scope: "item",
  apply({ item, debug }) {
    const fields = getUsedItemFields(item);

    for (const field of fields) {
      const value = item.getField(field);

      if (value === "")
        continue;

      if (field === "extra")
        continue;

      let cleaned = value;

      switch (field) {
        case "series":
        case "seriesNumber":
        case "seriesText":
        case "seriesTitle":
          if (/^(?:EI|SCI|SCIE|SSCI)$/i.test(value.trim()))
            cleaned = "";
          break;

        // IDs, shelf marks, archive locations and rights can all look like
        // metrics. Restrict cleanup to explicit labels in the catalog field.
        case "libraryCatalog":
          if (
            /^(?:Q[1-4]|\d+\s+citations?|\d+\.\d+\s*\(SQ[1-4]\))$/i.test(value.trim())
            || /^(?:北大核心|南大核心|CSCD 核心库)$/.test(value.trim())
          ) {
            cleaned = "";
          }
          break;

        case "abstractNote":
          if (/\n\s*【摘要翻译】/.test(value)) {
            cleaned = value.replace(/\n\s*【摘要翻译】[\s\S]*$/, "").trim();
          }
          break;

        default:
          break;
      }

      if (cleaned !== value) {
        debug(`Field '${field}' was cleaned from '${value}' to '${cleaned}'`);
        item.setField(field, cleaned);
      }
    }
  },
});
