import { describe, expect, it } from "vitest";
import { extractArxivID, extractDOIFromUrl, extractIdentifiers, matchesArxivID } from "./identifiers";

// Mock Zotero item
function mockItem(fields: Record<string, string>) {
  return {
    getField: (key: string) => fields[key] || "",
  } as Zotero.Item;
}

// Mock ztoolkit ExtraField
(globalThis as any).ztoolkit = {
  ExtraField: {
    getExtraField: (item: Zotero.Item, field: string) =>
      (item as any)[`extra_${field}`] || "",
  },
};

describe("extractDOIFromUrl", () => {
  it("extracts DOI from URL", () => {
    expect(
      extractDOIFromUrl("https://example.com/10.1234/abcd.5678"),
    ).toBe("10.1234/abcd.5678");
  });

  it("returns null for invalid URL", () => {
    expect(extractDOIFromUrl("not-a-url")).toBeNull();
  });

  it("handles encoded DOI", () => {
    expect(
      extractDOIFromUrl("https://example.com/10.1234%2Fabcd.5678"),
    ).toBe("10.1234/abcd.5678");
  });

  it("handles URL with query", () => {
    expect(
      extractDOIFromUrl("https://example.com/10.1234/abcd.5678?abc=11"),
    ).toBe("10.1234/abcd.5678");
  });
});

describe("extractIdentifiers", () => {
  it("extracts DOI, URL and arXiv", () => {
    const item = mockItem({
      DOI: "10.48550/arXiv.1234.5678",
      url: "https://arxiv.org/abs/1234.5678",
    });

    const result = extractIdentifiers(item);

    expect(result.DOI).toBe("10.48550/arXiv.1234.5678");
    expect(result.arXiv).toBe("1234.5678");
    expect(result.URL).toBe("https://arxiv.org/abs/1234.5678");
  });

  it("falls back to DOI from URL if missing", () => {
    const item = mockItem({
      url: "https://example.com/10.9999/xyz567",
    });

    const result = extractIdentifiers(item);
    expect(result.DOI).toBe("10.9999/xyz567");
  });

  it("extracts extra fields like PMID and ISBN", () => {
    const item = mockItem({
      url: "https://example.com",
    });

    (item as any).extra_PMID = "99999";
    (item as any).extra_ISBN = "123-4567";

    const result = extractIdentifiers(item);

    expect(result.PMID).toBe("99999");
    expect(result.ISBN).toBe("123-4567");
  });
});

describe("arXiv identifiers", () => {
  it.each([
    ["https://arxiv.org/abs/2401.12345v2?secret=private#tag", "2401.12345v2"],
    ["https://arxiv.org/pdf/hep-th/9901001.pdf#page=2", "hep-th/9901001"],
    ["arXiv:math.GT/0309136", "math.GT/0309136"],
    ["10.48550/arXiv.2401.12345", "2401.12345"],
  ])("parses a single identifier from %s", (value, id) => {
    expect(extractArxivID(value)).toBe(id);
  });

  it.each([
    "2401.12345,2401.54321",
    "https://arxiv.org/abs/2401.12345%2C2401.54321",
    "https://example.com/https://arxiv.org/abs/2401.12345",
    "https://arxiv.org.invalid/abs/2401.12345",
    "arXiv:2401.12345?session=private",
    "2401.12345v2/extra",
  ])("rejects malformed identifiers (%s)", (value) => {
    expect(extractArxivID(value)).toBeUndefined();
  });

  it("does not mistake URL parameters for a preprint's DOI", () => {
    const { arXiv, DOI } = extractIdentifiers(mockItem({ url: "https://arxiv.org/abs/2401.12345?source=10.1234/other" }));
    expect(arXiv).toBe("2401.12345");
    expect(DOI).toBeUndefined();
  });

  it("rejects conflicting explicit versions", () => {
    expect(matchesArxivID("2401.12345v1", "2401.12345v2")).toBe(false);
    expect(matchesArxivID("2401.12345v1", "2401.12345")).toBe(true);
  });
});
