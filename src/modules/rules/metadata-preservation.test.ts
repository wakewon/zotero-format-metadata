import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPref } from "../../utils/prefs";
import { getTextLanguage } from "../../utils/str";
import { CorrectCreatorsPunctuation } from "./correct-punctuation";
import { NoFieldMisuse } from "./no-field-misuse";
import { RequireLanguage } from "./require-language";
import { RequireShortTitle } from "./require-short-title";

vi.mock("../../utils/prefs", () => ({ getPref: vi.fn() }));
vi.mock("../../utils/str", () => ({ getTextLanguage: vi.fn(() => "en") }));
vi.mock("../../utils/zotero", () => ({ getUsedItemFields: () => ["shortTitle", "libraryCatalog", "seriesTitle", "archiveID", "rights", "callNumber", "abstractNote"] }));

beforeEach(() => vi.clearAllMocks());

function context(fields: Record<string, string>) {
  const setField = vi.fn((key: string, value: string) => {
    fields[key] = value;
  });
  const item = {
    getField: (field: string) => fields[field] ?? "",
    setField,
  } as unknown as Zotero.Item;
  return { item, options: {}, debug: vi.fn(), report: vi.fn(), setField };
}

describe("language before sentence casing", () => {
  it.each(["de", "DE-de", " de_DE ", "zh-Hant-TW", "en", "fr"])("keeps %s even if detection is restricted", async (language) => {
    vi.mocked(getPref).mockReturnValue(true);
    const ctx = context({ language, title: "Ein Beispiel" });
    await RequireLanguage.apply(ctx);
    expect(ctx.setField).not.toHaveBeenCalled();
    expect(getTextLanguage).not.toHaveBeenCalled();
  });

  it.each(["", "default", "English", "qq", "de-"])("does not take the first two letters of '%s' as a language tag", async (language) => {
    vi.mocked(getPref).mockReturnValue(true);
    const ctx = context({ language, title: "A new paper" });
    await RequireLanguage.apply(ctx);
    expect(ctx.setField).toHaveBeenCalledExactlyOnceWith("language", "en");
  });

  it("can redetect when the user opts in, but never infers from an empty title", async () => {
    vi.mocked(getPref).mockReturnValue(false);
    const empty = context({ title: " ", language: "de" });
    await RequireLanguage.apply(empty);
    expect(empty.setField).not.toHaveBeenCalled();
    const titled = context({ title: "A new paper", language: "de" });
    await RequireLanguage.apply(titled);
    expect(titled.setField).toHaveBeenCalledExactlyOnceWith("language", "en");
  });
});

describe("preserving literal metadata", () => {
  it.each(["航天器轨道转移", "AEIT"])("keeps an independent short title %s through cleanup and autofill", async (shortTitle) => {
    const ctx = context({ title: "An example: A subtitle", shortTitle, libraryCatalog: "Q1" });
    await NoFieldMisuse.apply(ctx);
    await RequireShortTitle.apply(ctx);
    expect(ctx.setField).toHaveBeenCalledExactlyOnceWith("libraryCatalog", "");
  });

  it("keeps series names, archive IDs, call numbers and legitimate abstracts", async () => {
    const ctx = context({
      seriesTitle: "Lecture Notes in Computer Science",
      archiveID: "2401.12345",
      rights: "© 2026",
      callNumber: "629.1",
      libraryCatalog: "Science",
      abstractNote: "本研究探讨摘要翻译方法。",
    });
    await NoFieldMisuse.apply(ctx);
    expect(ctx.setField).not.toHaveBeenCalled();
  });

  it("still recognizes explicit ranking labels and a separate generated translation", async () => {
    const ctx = context({ seriesTitle: "SCI", abstractNote: "Original.\n【摘要翻译】译文" });
    await NoFieldMisuse.apply(ctx);
    expect(ctx.setField).toHaveBeenCalledWith("seriesTitle", "");
    expect(ctx.setField).toHaveBeenCalledWith("abstractNote", "Original.");
  });

  it("still fills an empty short title", async () => {
    const ctx = context({ title: "An example: A subtitle" });
    await RequireShortTitle.apply(ctx);
    expect(ctx.setField).toHaveBeenCalledExactlyOnceWith("shortTitle", "An example");
  });

  it("preserves literal punctuation in an organization next to a personal name", async () => {
    const creators = [
      { fieldMode: 1, lastName: "NASA‑ESA" },
      { fieldMode: 0, lastName: "Lee‑Smith" },
    ];
    const setCreators = vi.fn();
    const item = { getCreators: () => creators, setCreators } as unknown as Zotero.Item;
    await CorrectCreatorsPunctuation.apply({ ...context({}), item });
    expect(setCreators).toHaveBeenCalledExactlyOnceWith([
      { fieldMode: 1, lastName: "NASA‑ESA" },
      { fieldMode: 0, lastName: "Lee-Smith" },
    ]);
  });
});
