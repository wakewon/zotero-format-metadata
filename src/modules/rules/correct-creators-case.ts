import { isFullLowerCase, isFullUpperCase } from "../../utils/str";
import { defineRule } from "./rule-base";

export function correctCreatorCase(creator: _ZoteroTypes.Item.Creator, capitalize: (name: string) => string) {
  // Single-field names are literals. An institution can mix acronyms, names and articles.
  // https://github.com/northword/zotero-format-metadata/issues/378
  if (creator.fieldMode !== 0)
    return creator;

  const format = (name: string) => name && (isFullUpperCase(name) || isFullLowerCase(name))
    ? capitalize(name.trim())
    : name;
  const firstName = format(creator.firstName);
  const lastName = format(creator.lastName);
  if (firstName === creator.firstName && lastName === creator.lastName)
    return creator;
  return { ...creator, firstName, lastName };
}

export const CorrectCreatorsCase = defineRule({
  id: "correct-creators-case",
  scope: "field",
  targetItemField: "creators",
  apply({ item }) {
    const creators = item.getCreators();
    const corrected = creators.map(creator => correctCreatorCase(creator, name => Zotero.Utilities.capitalizeName(name)));
    if (corrected.some((creator, i) => creator !== creators[i]))
      item.setCreators(corrected);
  },
});
