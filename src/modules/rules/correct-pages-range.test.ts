import { describe, expect, it, vi } from "vitest";
import { CorrectPagesConnector } from "./correct-pages-connector";
import { CorrectPagesRange } from "./correct-pages-range";
import { NoPagesExtraZeros } from "./no-extra-zeros";

vi.mock("../../utils/locale", () => ({
  getString: (id: string, options?: { args: { pages: string } }) =>
    options ? `${id}: ${options.args.pages}` : id,
}));

async function checkPages(pages: string) {
  const getBestAttachment = vi.fn();
  const setField = vi.fn();
  const report = vi.fn();
  const item = {
    getField: () => pages,
    setField,
    getBestAttachment,
  } as unknown as Zotero.Item;
  const context = { item, report, debug: vi.fn(), options: {} };

  // Existing profiles may still have both rules enabled.
  await CorrectPagesRange.apply(context);
  await NoPagesExtraZeros.apply(context);
  expect(getBestAttachment).not.toHaveBeenCalled();
  expect(setField).not.toHaveBeenCalled();
  return report;
}

describe("journal page checks", () => {
  // Published ranges ending their first page in zero, article numbers,
  // and a blank online-first record (tested below) cover 52 past failures.
  const ranges = [
    "400-410 1220-1230 400-409 1550-1578 95020-95034 60-75 310-319 760-763",
    "550-555 9820-9827 9010-9025 930-938 5470-5477 340-352 720-743 440-446",
    "250-257 1410-1424 580-586 100-114 440-448 6090-6097 8720-8727 1750-1759",
    "100-107 2410-2439 550-591 390-401 1280-1297 460-472 400-422 30-38",
    "2810-2816 90-93 710-720 1700-1706",
  ].join(" ").split(" ");
  const articleNumbers = ["19", "7", "04024074", "0351", "0157", "028027", "015025", "071013", "36", "13", "223", "22", "23", "214", "38"];
  const controls = ["311-320", "111-122", "10–20", "S10-S19", "01-05", "0012-0020", "0", "50", "299", "604", "e0111", "19, 21", "0-18,20", "e10-16"];

  it.each([...ranges, ...articleNumbers, ...controls])("preserves page ranges, single pages and article identifiers (%s)", async (pages) => {
    const report = await checkPages(pages);
    expect(report).not.toHaveBeenCalled();
  });

  it.each(["", "  "])("reports missing pagination without guessing it (%s)", async (pages) => {
    const report = await checkPages(pages);
    expect(report).toHaveBeenCalledExactlyOnceWith({
      level: "warning",
      message: "rule-correct-pages-range-report-empty",
    });
  });

  it.each(["123-", "–145", "  400 — ", "- 25"])("reports a missing endpoint (%s)", async (pages) => {
    const report = await checkPages(pages);
    expect(report).toHaveBeenCalledExactlyOnceWith({
      level: "warning",
      message: `rule-correct-pages-range-report-incomplete: ${pages.trim()}`,
    });
  });

  it.each(["0-20", "0 – 11", " 0—1 "])("reports a zero start without replacing it (%s)", async (pages) => {
    const report = await checkPages(pages);
    expect(report).toHaveBeenCalledExactlyOnceWith({
      level: "warning",
      message: `rule-no-pages-extra-zeros-report-message: ${pages.trim()}`,
    });
  });

  it("preserves a first page ending in zero after connector normalization", async () => {
    let pages = "400~410";
    const item = {
      getField: () => pages,
      setField: (_: string, value: string) => { pages = value; },
    } as unknown as Zotero.Item;
    const context = { item, report: vi.fn(), debug: vi.fn(), options: {} };
    await CorrectPagesConnector.apply(context);
    expect(pages).toBe("400-410");
    const report = await checkPages(pages);
    expect(report).not.toHaveBeenCalled();
  });
});
