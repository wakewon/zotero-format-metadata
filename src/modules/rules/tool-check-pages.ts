import pThrottle from "p-throttle";
import { getString } from "../../utils/locale";
import { defineRule } from "./rule-base";
import { isPreprintDOI, isSupportedDOI, normalizeDOI } from "./tool-update-metadata/identifiers";

type Source = "crossref" | "openalex";
type Evidence = { pages?: string; article?: string; first?: string; last?: string }
  | "missing" | "mismatch" | "limited" | "unavailable";

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseEvidence(source: Source, doi: string, data: unknown): Evidence {
  if (!data || typeof data !== "object")
    return "unavailable";

  if (source === "crossref") {
    const record = (data as { message?: Record<string, unknown> }).message;
    if (normalizeDOI(record?.DOI).toLowerCase() !== doi)
      return "mismatch";

    const pages = text(record?.page);
    const article = text(record?.["article-number"]);
    return pages || article ? { pages, article } : "missing";
  }

  const record = data as { doi?: unknown; biblio?: Record<string, unknown> };
  if (normalizeDOI(record.doi).toLowerCase() !== doi)
    return "mismatch";

  const first = text(record.biblio?.first_page);
  const last = text(record.biblio?.last_page);
  if (first && last)
    return { pages: first === last ? first : `${first}-${last}` };
  if (first || last)
    return { first, last };
  return "missing";
}

function describe(evidence: Evidence): string {
  if (typeof evidence === "string")
    return getString(`rule-tool-check-pages-${evidence}`);
  const { pages, article, first, last } = evidence;
  const parts = [];
  if (pages)
    parts.push(pages);
  if (article)
    parts.push(getString("rule-tool-check-pages-article", { args: { value: article } }));
  if (first)
    parts.push(getString("rule-tool-check-pages-first", { args: { value: first } }));
  if (last)
    parts.push(getString("rule-tool-check-pages-last", { args: { value: last } }));
  return parts.join(" / ");
}

function matches(current: string, crossref: Evidence, openalex: Evidence): boolean {
  if (!current || typeof crossref === "string" || typeof openalex === "string")
    return false;
  // Compare as strings. Leading zeros and article-number suffixes are significant.
  const normalize = (value: string) => value.replace(/\s*[-–—]\s*/g, "-");
  if (crossref.article && current !== crossref.article)
    return false;
  if (crossref.pages && normalize(current) !== normalize(crossref.pages))
    return false;
  // A lone first page can also be an article number. Require explicit corroboration.
  return openalex.pages
    ? normalize(current) === normalize(openalex.pages)
    : !!crossref.article && openalex.first === crossref.article;
}

function createLookup() {
  const cache = new Map<string, Promise<[Evidence, Evidence]>>();
  const paused = new Set<Source>();

  async function request(source: Source, doi: string): Promise<Evidence> {
    if (paused.has(source))
      return "limited";
    const path = doi.split("/").map(encodeURIComponent).join("/");
    const url = source === "crossref"
      ? `https://api.crossref.org/works/${path}`
      : `https://api.openalex.org/works/https://doi.org/${path}?select=doi,biblio`;
    try {
      const { status, response } = await Zotero.HTTP.request("GET", url, {
        timeout: 10_000,
        responseType: "json",
        successCodes: false,
        errorDelayMax: 0,
      });
      if (status === 429 || status === 503) {
        paused.add(source);
        return "limited";
      }
      return status === 200 ? parseEvidence(source, doi, response) : "unavailable";
    }
    catch {
      return "unavailable";
    }
  }

  // One request per service per DOI, including concurrent duplicate items.
  const lookup = pThrottle({ limit: 1, interval: 500, strict: true })((doi: string) =>
    Promise.all([request("crossref", doi), request("openalex", doi)]));
  return (doi: string) => {
    if (!cache.has(doi))
      cache.set(doi, lookup(doi));
    return cache.get(doi)!;
  };
}

export const ToolCheckPages = defineRule<{ lookup: ReturnType<typeof createLookup> }>({
  id: "tool-check-pages",
  category: "tool",
  scope: "item",
  targetItemTypes: ["journalArticle", "conferencePaper"],
  readOnly: true,
  prepare: () => ({ lookup: createLookup() }),
  async apply({ item, options, report }) {
    // Only transmit a DOI from the dedicated field, never a title, Extra or item URL.
    const doi = normalizeDOI(item.getField("DOI")).toLowerCase();
    if (!isSupportedDOI(doi)) {
      report({ level: "warning", message: getString("rule-tool-check-pages-no-doi") });
      return;
    }

    if (isPreprintDOI(doi)) {
      report({ level: "warning", message: getString("rule-tool-check-pages-preprint") });
      return;
    }

    const [crossref, openalex] = await options.lookup(doi);
    if (normalizeDOI(item.getField("DOI")).toLowerCase() !== doi) {
      report({ level: "warning", message: getString("rule-tool-check-pages-changed") });
      return;
    }
    const current = item.getField("pages").trim();
    if (!matches(current, crossref, openalex)) {
      report({
        level: "warning",
        message: getString("rule-tool-check-pages-compare", {
          args: {
            current: current || getString("rule-tool-check-pages-missing"),
            crossref: describe(crossref),
            openalex: describe(openalex),
          },
        }),
      });
    }
  },
});
