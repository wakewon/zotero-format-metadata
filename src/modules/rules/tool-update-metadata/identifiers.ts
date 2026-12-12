interface BaseIdentifiers {
  DOI?: string;
  ISBN?: string;
  PMID?: string;
  PMCID?: string;
  SemanticScholarID?: string;
  URL?: string;
}

export const ARXIV_DOI_PATTERN = /^10\.48550\/arXiv\./i;
const arxivURL = /^https?:\/\/(?:(?:www|export)\.)?arxiv\.org\/(?:abs|pdf)\//i;

const KNOW_PREPRINTER_SERVICE_IDs = ["arXiv", "bioRxiv", "medRxiv", "ChemRxiv", "SSRN", "OSF", "ResearchSquare"] as const;
type PreprintServiceId = (typeof KNOW_PREPRINTER_SERVICE_IDs)[number];
type PreprintIdentifiers = Partial<Record<PreprintServiceId, string>>;

export interface Identifiers extends BaseIdentifiers, PreprintIdentifiers {}

/**
 * Known preprint services and their matching patterns
 */
const KNOW_PREPRINTER_SERVICES: {
  id: PreprintServiceId;
  urlPattern: RegExp;
  doiPattern: RegExp;
  archiveIDPattern: RegExp;
}[] = [
  {
    id: "arXiv",
    urlPattern: arxivURL,
    doiPattern: ARXIV_DOI_PATTERN,
    archiveIDPattern: /^arxiv:/i,
  },
  {
    // 10.1101 also covers journal DOIs such as 10.1101/gr.123456.123.
    id: "bioRxiv",
    urlPattern: /https?:\/\/(www\.)?biorxiv\.org\/content\//i,
    doiPattern: /^10\.1101\/(?=\d)/,
    // bioRxiv 通常使用 DOI 作为主要标识，但内部常以 biorxiv 标记
    archiveIDPattern: /biorxiv:/i,
  },
  {
    id: "medRxiv",
    urlPattern: /https?:\/\/(www\.)?medrxiv\.org\/content\//i,
    doiPattern: /^10\.1101\/(?=\d)/,
    archiveIDPattern: /medrxiv:/i,
  },
  {
    id: "ChemRxiv",
    urlPattern: /https?:\/\/chemrxiv\.org\/engage\/chemrxiv\/article-details\//i,
    doiPattern: /^10\.26434\/chemrxiv\./i,
    archiveIDPattern: /chemrxiv:/i,
  },
  {
    id: "SSRN",
    urlPattern: /https?:\/\/papers\.ssrn\.com\/sol3\/papers\.cfm\?abstract_id=/i,
    doiPattern: /^10\.2139\/ssrn\./i,
    archiveIDPattern: /ssrn:/i,
  },
  {
    id: "OSF", // 涵盖 PsyArXiv, SocArXiv 等基于 OSF 框架的服务器
    urlPattern: /https?:\/\/osf\.io\/[a-z0]+\//i,
    doiPattern: /^10\.31234\/osf\.io\//i,
    archiveIDPattern: /osf:/i,
  },
  {
    id: "ResearchSquare",
    urlPattern: /https?:\/\/www\.researchsquare\.com\/article\/rs-/i,
    doiPattern: /^10\.21203\/rs\./i,
    archiveIDPattern: /researchsquare:/i,
  },
];

export function normalizeDOI(value: unknown): string {
  return typeof value === "string"
    ? value.trim().replace(/^(?:doi:\s*|https?:\/\/(?:dx\.)?doi\.org\/)/i, "")
    : "";
}

export function isPreprintDOI(doi: string): boolean {
  return KNOW_PREPRINTER_SERVICES.some(service => service.doiPattern.test(doi));
}

// Accept one DOI, without URL query parameters, fragments or path traversal.
export function isSupportedDOI(doi: string): boolean {
  return /^10\.\d{4,9}\/[^\s?#\\]+$/.test(doi)
    && doi.split("/").every(part => !!part && part !== "." && part !== "..");
}

export function isPublicationDOI(doi: string): boolean {
  return isSupportedDOI(doi) && !isPreprintDOI(doi);
}

/** Accept only a single modern or legacy arXiv identifier, optionally versioned. */
export function extractArxivID(value: unknown): string | undefined {
  if (typeof value !== "string")
    return;

  let id = value.trim();
  if (arxivURL.test(id))
    id = id.replace(arxivURL, "").split(/[?#]/)[0].replace(/\.pdf$/i, "");
  else
    id = id.replace(/^arxiv:\s*/i, "").replace(ARXIV_DOI_PATTERN, "");

  if (/^(?:\d{4}\.\d{4,5}|[a-z]+(?:-[a-z]+)*(?:\.[a-z]+)?\/\d{7})(?:v[1-9]\d*)?$/i.test(id))
    return id;
}

export function matchesArxivID(requested: string, returned: unknown): boolean {
  const id = extractArxivID(returned)?.toLowerCase();
  const expected = requested.toLowerCase();
  if (!id)
    return false;

  // Atom often specifies the latest version. Semantic Scholar may omit it.
  if (/v\d+$/.test(expected) && /v\d+$/.test(id))
    return expected === id;
  return expected.replace(/v\d+$/, "") === id.replace(/v\d+$/, "");
}

/**
 * Extract identifiers from a Zotero item
 */
export function extractIdentifiers(item: Zotero.Item): Identifiers {
  const result: Identifiers = {};

  const archiveID = item.getField("archiveID") || "";

  const URL = item.getField("url") || "";
  if (URL)
    result.URL = URL;

  // Determine final DOI (priority: main -> extra -> extracted from URL)
  const DOI_Field = normalizeDOI(item.getField("DOI"));
  const DOI_Extra = normalizeDOI(ztoolkit.ExtraField.getExtraField(item, "DOI"));
  const DOI_From_URL = extractDOIFromUrl(URL);
  const DOI = DOI_Field || DOI_Extra || DOI_From_URL;
  if (DOI)
    result.DOI = DOI;

  // Detect preprint services based on DOI, archiveID, extra DOI, or URL
  for (const service of KNOW_PREPRINTER_SERVICES) {
    let matchedValue: string | null = null;

    if (service.id === "arXiv") {
      const id = DOI ? extractArxivID(DOI) : extractArxivID(archiveID) || extractArxivID(URL);
      if (id)
        result.arXiv = id;
      continue;
    }

    if (DOI?.match(service.doiPattern))
      matchedValue = DOI.replace(service.doiPattern, "");
    else if (!DOI && archiveID.match(service.archiveIDPattern))
      matchedValue = archiveID.replace(service.archiveIDPattern, "");
    else if (!DOI && URL.match(service.urlPattern))
      matchedValue = URL.replace(service.urlPattern, "");

    if (matchedValue) {
      result[service.id] = matchedValue;
    }
  }

  // Other optional fields from Extra
  const PMCID = item.getField("PMCID") || ztoolkit.ExtraField.getExtraField(item, "PMCID");
  if (PMCID)
    result.PMCID = PMCID;

  const PMID = item.getField("PMID") || ztoolkit.ExtraField.getExtraField(item, "PMID");
  if (PMID)
    result.PMID = PMID;

  const SemanticScholarID = ztoolkit.ExtraField.getExtraField(item, "SemanticScholar");
  if (SemanticScholarID)
    result.SemanticScholarID = SemanticScholarID;

  const ISBN = item.getField("ISBN") || ztoolkit.ExtraField.getExtraField(item, "ISBN");
  if (ISBN)
    result.ISBN = ISBN;

  return result;
}

/**
 * Extract DOI from a given URL string
 */
export function extractDOIFromUrl(url: string): string | null {
  if (typeof url !== "string" || !url.trim() || arxivURL.test(url))
    return null;

  // Try decode URL (handle % encoded characters)
  let decoded = url;
  try {
    decoded = decodeURIComponent(decoded);
  }
  catch {
    // If decode fails, use the original URL
  }

  // Standard DOI detection regex compatible with Crossref format
  const doiRegex = /\b10\.\d{4,9}\/[-.\w;()/:]+/;
  const match = decoded.match(doiRegex);
  if (!match)
    return null;

  let doi = match[0];

  // Clean trailing non-DOI characters (common for punctuation)
  doi = doi.replace(/[^-.\w;()/:]/g, "");

  return doi;
}

export function isPreprint(item: Zotero.Item, identifiers: Identifiers): boolean {
  if (!item.isRegularItem())
    return false;

  if (item.itemType === "preprint")
    return true;

  if (identifiers.DOI)
    return isPreprintDOI(identifiers.DOI);

  return KNOW_PREPRINTER_SERVICE_IDs.some(id => identifiers[id]);
}
