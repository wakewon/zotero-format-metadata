import type { MetadataContext, TransformedData } from "./services/base-service";
import { useSettingsDialog } from "../../../utils/dialog";
import { getString } from "../../../utils/locale";
import { getPref } from "../../../utils/prefs";
import { isFieldValidForItemType } from "../../../utils/zotero";
import { defineRule } from "../rule-base";
import { ARXIV_DOI_PATTERN, extractIdentifiers, isPreprint, isPreprintDOI, isPublicationDOI, isSupportedDOI, matchesArxivID, normalizeDOI } from "./identifiers";
import { services } from "./services";

interface UpdateMetadataOption {
  mode: "selected" | "blank" | "all";
  allowTypeChanged: boolean;
}

export const ToolUpdateMetadata = defineRule<UpdateMetadataOption>({
  id: "tool-update-metadata",
  scope: "item",
  targetItemTypes: ["journalArticle", "preprint", "conferencePaper", "webpage"],
  category: "tool",
  cooldown: 0,
  async apply({ item, options, report, debug, isExpired, skipSave }) {
    const initialType = item.itemType;
    const initialDOI = item.getField("DOI");
    const initialVersion = item.version;
    function cannotWrite() {
      if (isExpired?.()) {
        skipSave?.();
        return true;
      }

      if (item.hasChanged() || item.version !== initialVersion || item.itemType !== initialType || item.getField("DOI") !== initialDOI) {
        skipSave?.();
        report({ level: "warning", message: getString("rule-tool-update-metadata-item-changed") });
        return true;
      }

      return false;
    }

    if (cannotWrite())
      return;

    // 1. extract identifiers
    const identifiers = extractIdentifiers(item);
    const sourceIsPreprint = isPreprint(item, identifiers);
    const allowConversion = options.mode === "all" && options.allowTypeChanged === true;
    if (identifiers.DOI && (!isSupportedDOI(identifiers.DOI) || (ARXIV_DOI_PATTERN.test(identifiers.DOI) && !identifiers.arXiv))) {
      report({ level: "error", message: getString("rule-tool-update-metadata-doi-mismatch") });
      return;
    }
    debug("Identifier types:", Object.keys(identifiers));
    if (Object.entries(identifiers).length === 0) {
      report({
        level: "error",
        message: "No valid identifiers found",
      });
      return;
    }

    function createServiceContext(service: typeof services[number]): MetadataContext {
      return {
        item,
        identifiers,
        isPreprint: sourceIsPreprint,
        debug: (msg: string) => debug(`[${service.id}] ${msg}`),
      };
    }

    let errorMessage: string = "";

    // 2. get available metadata services
    const availableServices = services.filter(s => s.shouldApply(createServiceContext(s)));
    debug(`Available services: ${availableServices.map(s => s.id).join(", ")}`);

    // 3. Resolve preprints, but never replace a published DOI via a stale URL or archive ID.
    for (const service of availableServices) {
      if (!allowConversion || !sourceIsPreprint || (identifiers.DOI && !isPreprintDOI(identifiers.DOI)))
        break;

      if (!service.updateIdentifiers)
        continue;

      const status = await service.updateIdentifiers(createServiceContext(service))
        .catch((error) => {
          debug(`Failed to update identifiers via ${service.name}: ${error.message}`);
          errorMessage += `${service.name}: ${error.message}\n`;
        });

      if (cannotWrite())
        return;

      // To save resources, we expect that once a service has obtained a general identifier,
      // it will not attempt further operations.
      // This can prevent some items that could have been updated via DOI service from being
      // forced to use a rate-limited semantic scholar service.
      // When the number of services increases further, we may be able to change this logic.
      if (status) {
        debug(`Identifiers updated via service ${service.name}`);
        break;
      }
    }

    // 4. Check every source against the resolved DOI before changing any fields.
    const expectedDOI = identifiers.DOI?.toLowerCase();
    function compatibleVersion(candidate: TransformedData, doi: string) {
      const type = candidate.itemType || initialType;
      if (type !== initialType && !allowConversion)
        return false;

      if (type === "preprint") {
        if (!sourceIsPreprint || (doi && !isPreprintDOI(doi)))
          return false;
        if (!expectedDOI && identifiers.arXiv)
          return matchesArxivID(identifiers.arXiv, doi || candidate.archiveID || candidate.url);
        return !!doi || candidate.itemType === "preprint";
      }

      if (isPreprintDOI(doi))
        return false;

      // Only a resolved publication DOI plus a concrete published type can upgrade a preprint.
      if (sourceIsPreprint) {
        return allowConversion && !!expectedDOI && isPublicationDOI(doi)
          && (candidate.itemType === "journalArticle" || candidate.itemType === "conferencePaper");
      }

      return true;
    }

    let skippedMessage: string | undefined;
    let data: TransformedData | null = null;
    let successService: string;
    for (const service of availableServices) {
      if (!service.fetch)
        continue;

      debug(`Service ${service.name} processing...`);

      const res = await service.fetch(createServiceContext(service))
        .catch((error) => {
          debug(`Service ${service.name} failed: ${error.message}`);
          errorMessage += `${service.name}: ${error.message}\n`;
        });

      if (cannotWrite())
        return;

      if (!res) {
        debug(`Service ${service.name} failed: no response`);
        continue;
      }

      const transformedData = service.transform?.(res);
      if (transformedData) {
        const doi = normalizeDOI(transformedData.DOI);
        if ((doi && !isSupportedDOI(doi)) || (expectedDOI && doi.toLowerCase() !== expectedDOI)) {
          skippedMessage = getString("rule-tool-update-metadata-doi-mismatch");
          debug(`Skipped ${service.name}: missing or mismatched DOI`);
          continue;
        }
        if (!compatibleVersion(transformedData, doi)) {
          skippedMessage = getString("rule-tool-update-metadata-version-mismatch");
          debug(`Skipped ${service.name}: incompatible version or item type`);
          continue;
        }
        data = transformedData;
        successService = service.name;
        break;
      }
    }

    if (!data) {
      report({
        level: "error",
        message: skippedMessage ?? `No metadata found. \n${errorMessage}`,
      });
      return;
    }
    else if (errorMessage) {
      report({
        level: "warning",
        message: `Metadata updated successfully via ${successService!} (${data.libraryCatalog}), but some services encountered errors:\n\n${errorMessage}`,
      });
    }

    debug("Clean data: ", data);

    // 5. apply field changes
    function applyItemCreators(data: TransformedData) {
      if (!Array.isArray(data.creators) || !data.creators.length) {
        debug("Service doesn't return creators");
        return;
      }

      if (item.getCreators().length && options.mode !== "all") {
        debug("Original item has creators, blank mode, skip to update creators.");
        return;
      }

      item.setCreators(data.creators);
    }

    function applyItemFields(data: Omit<TransformedData, "itemType" | "creators">) {
      for (const [field, value] of Object.entries(data)) {
        if (!isFieldValidForItemType(field as _ZoteroTypes.Item.ItemField, item.itemType))
          continue;

        let newFieldValue = "";
        const oldFieldValue = item.getField(field);

        if (options.mode !== "all" && !!oldFieldValue)
          continue;

        switch (field) {
          case "DOI":
            newFieldValue = normalizeDOI(value);
            if (normalizeDOI(oldFieldValue).toLowerCase() === newFieldValue.toLowerCase())
              continue;
            break;

          case "accessDate":
            // https://github.com/northword/zotero-format-metadata/issues/239
            // https://forums.zotero.org/discussion/117940/zoteroobjectuploaderror#latest
            newFieldValue = Zotero.Date.dateToSQL(new Date(data[field] ?? ""), true);
            break;

          case "abstractNote":
            // https://github.com/northword/zotero-format-metadata/issues/404
            newFieldValue = Zotero.Utilities.trimInternal(data[field] || "");
            break;

          default:
            newFieldValue = value;
            break;
        }

        if (!newFieldValue)
          continue;

        debug(`Update "${field}" from "${oldFieldValue}" to "${newFieldValue}"`);
        item.setField(field, newFieldValue);
      }
    }

    if (data.itemType && data.itemType !== item.itemType) {
      const typeID = Zotero.ItemTypes.getID(data.itemType);
      if (!typeID) {
        report({ level: "error", message: getString("rule-tool-update-metadata-version-mismatch") });
        return;
      }
      item.setType(typeID);
    }
    applyItemCreators(data);
    const { itemType, creators, ...fields } = data;
    applyItemFields(fields);
  },

  async prepare() {
    // Get Default Settings
    const isSlient = getPref("rule.tool-update-metadata.option.slient");
    const defaultOptions: UpdateMetadataOption = {
      mode: getPref("rule.tool-update-metadata.option.mode") as UpdateMetadataOption["mode"],
      allowTypeChanged: getPref("rule.tool-update-metadata.option.allow-type-changed"),
    };

    if (isSlient)
      return defaultOptions;

    // Create Dialog
    const { dialog, openForSettings } = useSettingsDialog<UpdateMetadataOption>();

    dialog.addSetting(getString("rule-tool-update-metadata-dialog-mode"), "mode", {
      tag: "select",
      children: [{
        tag: "option",
        properties: {
          value: "all",
          innerHTML: getString("rule-tool-update-metadata-dialog-mode-all"),
        },
        attributes: {
          ...defaultOptions.mode === "all" && { selected: "" },
        },
      }, {
        tag: "option",
        properties: {
          value: "blank",
          innerHTML: getString("rule-tool-update-metadata-dialog-mode-blank"),
        },
        attributes: {
          ...defaultOptions.mode === "blank" && { selected: "" },
        },
      }],
    })
      .addSetting(getString("rule-tool-update-metadata-dialog-allow-type-changed"), "allowTypeChanged", {
        tag: "input",
        attributes: {
          type: "checkbox",
          ...defaultOptions.allowTypeChanged && { checked: defaultOptions.allowTypeChanged },
        },
      }, { valueType: "boolean" })
      .addStaticRow(getString("rule-tool-update-metadata-dialog-notes"), {
        tag: "ul",
        children: [{
          tag: "li",
          properties: {
            textContent: getString("rule-tool-update-metadata-dialog-note-rate-limit"),
          },
        }, {
          tag: "li",
          properties: {
            textContent: getString("rule-tool-update-metadata-dialog-note-chinese-limit"),
          },
        }],
      });

    return await openForSettings(getString("rule-tool-update-metadata-dialog-title"));
  },
});
