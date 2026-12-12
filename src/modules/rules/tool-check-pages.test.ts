import { afterEach, describe, expect, it, vi } from "vitest";
import { ToolCheckPages } from "./tool-check-pages";

vi.mock("../../utils/locale", () => ({
  getString: (key: string, opts?: { args: object }) =>
    [key.replace("rule-tool-check-pages-", ""), ...Object.values(opts?.args ?? {})].join(" "),
}));

const doi = "10.1109/tssc.1968.300136";
const crossref = (fields: Record<string, unknown>) => ({ status: 200, response: { message: { DOI: doi, ...fields } } });
function openalex(first: string | null, last: string | null) {
  return {
    status: 200,
    response: {
      doi: `https://doi.org/${doi.toUpperCase()}`,
      biblio: { first_page: first, last_page: last },
    },
  };
}

async function batch() {
  const request = vi.fn();
  vi.stubGlobal("Zotero", { HTTP: { request } });
  const prepared = await ToolCheckPages.prepare!({ items: [], debug: vi.fn() });
  if (!prepared)
    throw new Error("Cancelled");
  const options = prepared;
  const report = vi.fn();
  async function check(pages: string, DOI = doi) {
    const fields: Record<string, string> = { DOI, pages };
    const item = {
      getField: (key: string) => fields[key] ?? "private text",
      setField: vi.fn(),
    } as unknown as Zotero.Item;
    await ToolCheckPages.apply({ options, item, debug: vi.fn(), report });
    expect(item.setField).not.toHaveBeenCalled();
  }
  return { check, report, request };
}

afterEach(() => vi.unstubAllGlobals());

describe("manual DOI page comparison", () => {
  it("only runs as a read-only tool and shares requests across duplicate items", async () => {
    expect(ToolCheckPages.category).toBe("tool");
    expect(ToolCheckPages.readOnly).toBe(true);
    const { check, report, request } = await batch();
    request.mockResolvedValueOnce(crossref({ page: "100-107" })).mockResolvedValueOnce(openalex("100", "107"));
    await Promise.all([check("100 – 107", `DOI: ${doi}`), check("101-107", `https://doi.org/${doi.toUpperCase()}`)]);
    expect(request.mock.calls.map(call => call[1])).toEqual([
      `https://api.crossref.org/works/${doi}`,
      `https://api.openalex.org/works/https://doi.org/${doi}?select=doi,biblio`,
    ]);
    expect(report).toHaveBeenCalledExactlyOnceWith({ level: "warning", message: "compare 101-107 100-107 100-107" });
  });

  it.each(["", "doi.org", "http://example.org/10.1234/x", "10.1234/../x", "10.1234/a?secret", "10.1234/a#pdf", "10.1234/b private"])("never sends invalid input '%s'", async (input) => {
    const { check, report, request } = await batch();
    await check("42", input);
    expect(request).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledExactlyOnceWith({ level: "warning", message: "no-doi" });
  });

  it("discards the response if the DOI changed during the lookup", async () => {
    const item = {
      getField: vi.fn().mockReturnValueOnce(doi).mockReturnValueOnce("10.1234/other"),
    } as unknown as Zotero.Item;
    const report = vi.fn();
    const lookup = vi.fn().mockResolvedValue(["missing", "missing"]);
    await ToolCheckPages.apply({ item, report, debug: vi.fn(), options: { lookup } });
    expect(report).toHaveBeenCalledExactlyOnceWith({ level: "warning", message: "changed" });
  });

  it("skips a preprint DOI accidentally stored on a journal article", async () => {
    const { check, report, request } = await batch();
    await check("12", "10.48550/arXiv.2401.12345");
    expect(request).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledExactlyOnceWith({ level: "warning", message: "preprint" });
  });

  it("compares article numbers as text and requires corroboration for a lone first page", async () => {
    const { check, report, request } = await batch();
    request.mockResolvedValueOnce(crossref({ "article-number": "0351" })).mockResolvedValueOnce(openalex("0351", null));
    await check("0351");
    expect(report).not.toHaveBeenCalled();
    await check("351");
    expect(report.mock.calls[0][0].message).toBe("compare 351 article 0351 first 0351");
  });

  it("shows page and article-number conflicts even when one agrees with the item", async () => {
    const { check, report, request } = await batch();
    request.mockResolvedValueOnce(crossref({ "article-number": "19", "page": "1-35" })).mockResolvedValueOnce(openalex("1", "35"));
    await check("19");
    expect(report.mock.calls[0][0].message).toBe("compare 19 1-35 / article 19 1-35");
  });

  it("rejects mismatched DOI responses, keeping partial information from the other source", async () => {
    const { check, report, request } = await batch();
    request.mockResolvedValueOnce(crossref({ DOI: "10.1234/other", page: "1-20" })).mockResolvedValueOnce(openalex(null, "107"));
    await check("");
    expect(report.mock.calls[0][0].message).toBe("compare missing mismatch last 107");
  });

  it("does not let a timeout suppress other evidence", async () => {
    const { check, report, request } = await batch();
    request.mockRejectedValueOnce(new Error("timeout")).mockResolvedValueOnce(openalex("20", "34"));
    await check("21-34");
    expect(report.mock.calls[0][0].message).toBe("compare 21-34 unavailable 20-34");
  });

  it("pauses the affected service until the next batch", async () => {
    const { check, report, request } = await batch();
    request.mockResolvedValueOnce({ status: 429 }).mockResolvedValueOnce(openalex(null, null)).mockResolvedValueOnce({ status: 404 });
    await check("");
    await check("13", "10.1234/other");
    expect(request).toHaveBeenCalledTimes(3);
    expect(report.mock.calls.map(call => call[0].message)).toEqual(["compare missing limited missing", "compare 13 limited unavailable"]);
    const next = await batch();
    next.request.mockResolvedValueOnce(crossref({ page: "10" })).mockResolvedValueOnce({ status: 200, response: { doi: "invalid" } });
    await next.check("10");
    expect(next.report.mock.calls[0][0].message).toBe("compare 10 10 mismatch");
  });
});
