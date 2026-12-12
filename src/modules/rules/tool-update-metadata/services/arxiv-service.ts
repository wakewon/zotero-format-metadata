import { extractArxivID, isPublicationDOI, matchesArxivID, normalizeDOI } from "../identifiers";
import { defineService } from "./base-service";

export const ArxivService = defineService({
  id: "arxiv-service",
  name: "ArXiv Service",
  supportedItemTypes: ["preprint"],
  cooldown: 3_000,
  shouldApply: ({ identifiers }) => {
    return !!identifiers.arXiv;
  },
  async updateIdentifiers({ identifiers, debug }) {
    const id = extractArxivID(identifiers.arXiv);
    if (!id) {
      return false;
    }

    const url = `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(id)}`;

    const res = await Zotero.HTTP.request("GET", url);
    const result = res.response as string;
    if (!result) {
      debug("Failed to get DOI from arXiv");
      return false;
    }

    const doc = new DOMParser().parseFromString(result, "text/xml");
    const entries = doc.querySelectorAll("entry");
    if (entries.length !== 1 || !matchesArxivID(id, entries[0].querySelector("id")?.textContent)) {
      debug("ArXiv did not return the requested entry");
      return false;
    }
    const refDoi = normalizeDOI(entries[0].querySelector("doi")?.textContent);
    if (!isPublicationDOI(refDoi)) {
      debug("ArXiv did not return a publication DOI");
      return false;
    }

    debug("Got DOI from Arxiv", refDoi);
    identifiers.DOI = refDoi;
    return true;
  },
});
