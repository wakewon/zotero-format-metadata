import { afterEach, describe, expect, it, vi } from "vitest";
import { ToolUpdateMetadata } from "./index";

vi.mock("../../../utils/dialog", () => ({}));
vi.mock("../../../utils/locale", () => ({ getString: (key: string) => key }));
vi.mock("../../../utils/prefs", () => ({ getPref: () => "" }));
vi.mock("../../../utils/throttle", () => ({ withThrottle: (fn: unknown) => fn }));
vi.mock("../../../utils/zotero", () => ({ isFieldValidForItemType: () => true }));

const published = "10.1234/Example";
const arxiv = "10.48550/arXiv.2401.12345";
const authors = [{ creatorType: "author", lastName: "Smith" }];

function setup(fields: Record<string, string>, itemType = "journalArticle") {
  const translate = vi.fn().mockResolvedValue([]);
  const request = vi.fn().mockResolvedValue({ status: 404, response: "{}" });
  const setIdentifier = vi.fn();
  class Translator {
    getTranslators = () => [{}];
    setTranslator = vi.fn();
    setSearch = vi.fn();
    setIdentifier = setIdentifier;
    translate = translate;
  }

  vi.stubGlobal("ztoolkit", {
    ExtraField: { getExtraField: (_: unknown, key: string) => fields[`extra_${key}`] },
  });
  vi.stubGlobal("Zotero", {
    HTTP: { request },
    ItemTypes: { getID: () => 1 },
    Translate: { Search: Translator },
    Utilities: { Internal: { itemToExportFormat: () => ({ ...fields }) } },
  });

  const item = {
    itemType,
    hasChanged: vi.fn().mockReturnValue(false),
    version: 1,
    isRegularItem: () => true,
    getField: (key: string) => fields[key] ?? "",
    getCreators: () => [{ creatorType: "author", lastName: "Lee" }],
    setCreators: vi.fn(),
    setType: vi.fn(),
    setField: vi.fn(),
  };

  const report = vi.fn();
  const skipSave = vi.fn();
  const isExpired = vi.fn().mockReturnValue(false);
  const apply = (mode: "all" | "blank" = "all", allowTypeChanged = true) => ToolUpdateMetadata.apply({
    item: item as unknown as Zotero.Item,
    options: { mode, allowTypeChanged },
    skipSave,
    isExpired,
    report,
    debug: vi.fn(),
  });

  return { item, apply, request, report, setIdentifier, translate, skipSave, isExpired };
}

function mockEntries(...ids: string[]) {
  vi.stubGlobal("DOMParser", class {
    parseFromString() {
      return {
        querySelectorAll: () => ids.map(id => ({
          querySelector: (name: string) => ({ textContent: name === "id" ? id : ` ${published} ` }),
        })),
      };
    }
  });
}

afterEach(() => vi.unstubAllGlobals());

describe("metadata updates", () => {
  it("keeps existing authors when a matching record has an empty creator list", async () => {
    const { apply, item, translate } = setup({ DOI: published });
    translate.mockResolvedValueOnce([{ DOI: published, creators: [], title: "New title" }]);
    await apply();
    expect(item.setCreators).not.toHaveBeenCalled();
    expect(item.setField).toHaveBeenCalledExactlyOnceWith("title", "New title");
  });

  it.each([undefined, "", "10.1234/unrelated", arxiv])("rejects the entire record for returned DOI %s", async (DOI) => {
    const { apply, item, report, translate } = setup({ DOI: published });
    translate.mockResolvedValueOnce([{ DOI, itemType: "preprint", creators: authors, pages: "11-20" }]);
    await apply();
    expect(item.setType).not.toHaveBeenCalled();
    expect(item.setCreators).not.toHaveBeenCalled();
    expect(item.setField).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledExactlyOnceWith({
      level: "error",
      message: "rule-tool-update-metadata-doi-mismatch",
    });
  });

  it("tries the next service and selects a matching DOI without changing its spelling", async () => {
    const { apply, item, report, translate } = setup({ DOI: ` DOI: ${published} ` });
    translate.mockResolvedValueOnce([{ DOI: "10.1234/other" }]).mockResolvedValueOnce([
      { title: "Unrelated" },
      { DOI: "https://doi.org/10.1234/example", title: "Matched", creators: authors },
    ]);
    await apply();
    expect(report).not.toHaveBeenCalled();
    expect(item.setField).toHaveBeenCalledExactlyOnceWith("title", "Matched");
    expect(item.setCreators).toHaveBeenCalledExactlyOnceWith(authors);
  });

  it.each([
    ["preprint", published],
    ["conferencePaper", published],
    ["journalArticle", "10.1101/gr.123456.123"],
  ])("protects a published DOI even with an arXiv URL (%s)", async (itemType, DOI) => {
    const { apply, item, request, translate } = setup({ extra_DOI: DOI, url: "https://arxiv.org/abs/2401.12345" }, itemType);
    translate.mockResolvedValueOnce([{ DOI, itemType: "journalArticle", title: "Published" }]);
    await apply();
    expect(request).not.toHaveBeenCalled();
    expect(item.setField).toHaveBeenCalledWith("title", "Published");
  });

  it("allows a preprint to be upgraded via its arXiv entry", async () => {
    const { apply, item, request, translate, setIdentifier } = setup({ DOI: `https://doi.org/${arxiv}` }, "preprint");
    mockEntries("http://arxiv.org/abs/2401.12345v3");
    request.mockResolvedValueOnce({ response: "<feed/>" });
    translate.mockResolvedValueOnce([{ DOI: published, itemType: "journalArticle" }]);
    await apply();
    expect(setIdentifier).toHaveBeenCalledWith({ arXiv: "2401.12345", DOI: published });
    expect(item.setType).toHaveBeenCalledOnce();
    expect(item.setField).toHaveBeenCalledWith("DOI", published);
  });

  it.each([undefined, "10.48550/arXiv.2401.99999"])("keeps the original arXiv DOI when Semantic Scholar returns %s", async (DOI) => {
    const { apply, item, request, translate, setIdentifier } = setup({ DOI: arxiv }, "preprint");
    request.mockResolvedValueOnce({ response: "" }).mockResolvedValueOnce({
      status: 200,
      response: JSON.stringify({ paperId: "paper", externalIds: { DOI, ArXiv: "2401.12345" } }),
    });
    translate.mockResolvedValueOnce([{ DOI: arxiv, itemType: "preprint", title: "Preprint" }]);
    await apply();
    expect(setIdentifier).toHaveBeenCalledWith({ arXiv: "2401.12345", DOI: arxiv });
    expect(item.setType).not.toHaveBeenCalled();
    expect(item.setField).toHaveBeenCalledExactlyOnceWith("title", "Preprint");
  });

  it("still fills blank fields on items without a DOI", async () => {
    const { apply, item, translate } = setup({ PMID: "12345678" });
    translate.mockResolvedValueOnce([{ title: "Matched via PMID", creators: authors }]);
    await apply("blank");
    expect(item.setCreators).not.toHaveBeenCalled();
    expect(item.setField).toHaveBeenCalledExactlyOnceWith("title", "Matched via PMID");
  });
});

describe("publication identity", () => {
  it.each([
    ["all", false],
    ["blank", false],
    ["blank", true],
  ] as const)("does not resolve a preprint in %s mode with allowTypeChanged=%s", async (mode, allowTypeChanged) => {
    const { apply, item, request, translate } = setup({ DOI: arxiv }, "preprint");
    translate.mockResolvedValueOnce([{ DOI: published, itemType: "journalArticle", title: "Published" }])
      .mockResolvedValueOnce([{ DOI: arxiv, itemType: "preprint", title: "Original" }]);
    await apply(mode, allowTypeChanged);
    expect(request).not.toHaveBeenCalled();
    expect(item.setType).not.toHaveBeenCalled();
    expect(item.setField).toHaveBeenCalledExactlyOnceWith("title", "Original");
  });

  it.each([
    [arxiv, "journalArticle"],
    ["10.1101/2025.03.01.123456", "conferencePaper"],
    [published, "preprint"],
    [published, undefined],
  ])("rejects an incompatible preprint result (%s, %s)", async (DOI, itemType) => {
    const { apply, item, translate, report } = setup({ DOI }, "preprint");
    translate.mockResolvedValueOnce([{ DOI, itemType, title: "Do not apply", creators: authors }]);
    await apply();
    expect(item.setType).not.toHaveBeenCalled();
    expect(item.setCreators).not.toHaveBeenCalled();
    expect(item.setField).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith({ level: "error", message: "rule-tool-update-metadata-version-mismatch" });
  });

  it.each([
    ["https://arxiv.org/abs/2401.99999"],
    ["https://arxiv.org/abs/2401.12345", "https://arxiv.org/abs/2401.99999"],
    [""],
  ])("does not accept mismatched or ambiguous Atom entries (%s)", async (...ids) => {
    const { apply, item, request, translate, setIdentifier } = setup({ DOI: arxiv }, "preprint");
    mockEntries(...ids);
    request.mockResolvedValueOnce({ response: "<feed/>" });
    translate.mockResolvedValueOnce([{ DOI: published, itemType: "journalArticle", title: "Unrelated" }]);
    await apply();
    expect(setIdentifier).toHaveBeenCalledWith({ DOI: arxiv, arXiv: "2401.12345" });
    expect(item.setType).not.toHaveBeenCalled();
    expect(item.setField).not.toHaveBeenCalled();
  });

  it.each([undefined, "2401.99999", "2401.12345"])("checks Semantic Scholar's arXiv ID (%s) before upgrading", async (ArXiv) => {
    const { apply, item, request, translate } = setup({ url: "https://arxiv.org/abs/2401.12345?secret=xyz#more" }, "preprint");
    request.mockResolvedValueOnce({ response: "" }).mockResolvedValueOnce({
      status: 200,
      response: JSON.stringify({ paperId: "paper", externalIds: { DOI: published, ArXiv } }),
    });
    translate.mockResolvedValueOnce([{ DOI: published, itemType: "journalArticle" }]);
    await apply();
    expect(request.mock.calls.map(call => call[1]).join(" ")).not.toContain("secret");
    if (ArXiv === "2401.12345") {
      expect(item.setType).toHaveBeenCalledOnce();
      expect(item.setField).toHaveBeenCalledExactlyOnceWith("DOI", published);
    }
    else {
      expect(item.setType).not.toHaveBeenCalled();
      expect(item.setField).not.toHaveBeenCalled();
    }
  });

  it("rejects a malformed arXiv DOI before sending an identifier to any service", async () => {
    const { apply, translate, request } = setup({ DOI: `${arxiv},2401.99999` }, "preprint");
    await apply();
    expect(request).not.toHaveBeenCalled();
    expect(translate).not.toHaveBeenCalled();
  });

  it.each(["10.1234/a?key=private", "10.1234/a#section", "not a doi", "10.1234/../x"])("never forwards a malformed DOI %s", async (DOI) => {
    const { apply, request, translate, item } = setup({ DOI });
    await apply();
    expect(request).not.toHaveBeenCalled();
    expect(translate).not.toHaveBeenCalled();
    expect(item.setField).not.toHaveBeenCalled();
  });

  it("does not send a URL-only item to Semantic Scholar", async () => {
    const { apply, request, translate } = setup({ url: "https://example.org/paper?token=private" }, "conferencePaper");
    translate.mockResolvedValueOnce([{ itemType: "conferencePaper", title: "Paper" }]);
    await apply();
    expect(request).not.toHaveBeenCalled();
  });

  it("ignores multiple candidates without a unique identifier match", async () => {
    const { apply, item, translate } = setup({ PMID: "12345" });
    translate.mockResolvedValueOnce([{ title: "First" }, { title: "Second" }])
      .mockResolvedValueOnce([{ PMID: "12345", title: "A" }, { PMID: "12345", title: "B" }]);
    await apply();
    expect(item.setField).not.toHaveBeenCalled();
  });

  it("selects a unique PMID match without a DOI", async () => {
    const { apply, item, translate } = setup({ PMID: "12345" });
    translate.mockResolvedValueOnce([{ title: "First" }, { PMID: "12345", title: "Matched" }]);
    await apply();
    expect(item.setField).toHaveBeenCalledWith("title", "Matched");
  });
});

describe("in-flight edits", () => {
  it("skips unsaved items before contacting any service", async () => {
    const { apply, item, translate, request, skipSave, report } = setup({ DOI: arxiv }, "preprint");
    item.hasChanged.mockReturnValue(true);
    await apply();
    expect(request).not.toHaveBeenCalled();
    expect(translate).not.toHaveBeenCalled();
    expect(skipSave).toHaveBeenCalledOnce();
    expect(report).toHaveBeenCalledWith({ level: "warning", message: "rule-tool-update-metadata-item-changed" });
  });

  it.each(["unsaved", "version", "type", "DOI", "timeout"])("skips writes after %s changes", async (change) => {
    const fields = { DOI: published };
    const { apply, item, translate, skipSave, report, isExpired } = setup(fields);
    translate.mockImplementationOnce(() => {
      if (change === "unsaved")
        item.hasChanged.mockReturnValue(true);
      if (change === "version")
        item.version++;
      if (change === "type")
        item.itemType = "conferencePaper";
      if (change === "DOI")
        fields.DOI = arxiv;
      if (change === "timeout")
        isExpired.mockReturnValue(true);
      return [{ DOI: published, title: "New title", creators: authors, itemType: "conferencePaper" }];
    });
    await apply();
    expect(item.setType).not.toHaveBeenCalled();
    expect(item.setCreators).not.toHaveBeenCalled();
    expect(item.setField).not.toHaveBeenCalled();
    expect(skipSave).toHaveBeenCalledOnce();
    if (change === "timeout")
      expect(report).not.toHaveBeenCalled();
    else
      expect(report).toHaveBeenCalledWith({ level: "warning", message: "rule-tool-update-metadata-item-changed" });
  });
});
