import { afterEach, describe, expect, it, vi } from "vitest";
import { ToolCheckPages } from "./rules/tool-check-pages";
import { LintRunner } from "./runner";

vi.mock("../utils/data-loader", () => ({ DataLoader: { clearCache: vi.fn() } }));
vi.mock("../utils/logger", () => ({ createLogger: () => ({ debug: vi.fn(), error: vi.fn() }) }));
vi.mock("../utils/prefs", () => ({ getPref: () => 1 }));
vi.mock("../utils/locale", () => ({ getString: (key: string) => key }));
vi.mock("../utils/zotero", () => ({}));
vi.mock("./rules", () => ({}));
vi.mock("./progress", () => ({
  ProgressUI: class {
    init = vi.fn();
    linting = vi.fn();
    saving = vi.fn();
    finish = vi.fn();
  },
}));
vi.mock("./reporter", () => ({ Reporter: class { report = vi.fn(); } }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("batch saves", () => {
  it("leaves pre-existing changes unsaved in a read-only batch but saves ordinary edits", async () => {
    const executeTransaction = vi.fn(async (fn: () => Promise<void>) => fn());
    const stageAction = vi.fn();
    vi.stubGlobal("Zotero", { DB: { executeTransaction }, UndoHistory: { stageAction } });
    const save = vi.fn();
    const item = {
      id: 42,
      itemType: "journalArticle",
      isRegularItem: () => true,
      getField: () => "",
      getDisplayTitle: () => "Unsaved",
      hasChanged: () => true,
      save,
    } as unknown as Zotero.Item;
    const runner = new LintRunner();
    const records = await runner.add({ items: item, rules: ToolCheckPages });
    expect(records).toEqual([expect.objectContaining({ message: "rule-tool-check-pages-no-doi", itemID: 42 })]);
    expect(executeTransaction).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(stageAction).not.toHaveBeenCalled();

    await runner.add({
      items: item,
      rules: { id: "tool-update-metadata", scope: "item", apply: ({ skipSave }) => skipSave?.() },
    });
    expect(executeTransaction).not.toHaveBeenCalled();

    await runner.add({
      items: item,
      rules: [ToolCheckPages, { id: "no-field-misuse", scope: "item", apply: vi.fn() }],
    });
    expect(executeTransaction).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledOnce();
    expect(stageAction).toHaveBeenCalledOnce();
  });

  it("expires slow lookups before they can mutate an item or append late reports", async () => {
    vi.useFakeTimers();
    const item = {
      id: 42,
      isRegularItem: () => true,
      getDisplayTitle: () => "Timeout",
    } as unknown as Zotero.Item;
    const write = vi.fn();
    const pending = new LintRunner().add({
      items: item,
      rules: {
        id: "tool-update-metadata",
        scope: "item",
        async apply({ isExpired, report }) {
          await new Promise(resolve => setTimeout(resolve, 65_000));
          if (!isExpired?.())
            write();
          report({ message: "Late report" });
        },
      },
    });
    await vi.advanceTimersByTimeAsync(60_001);
    const records = await pending;
    expect(records[0].message).toMatch(/timeout/i);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(write).not.toHaveBeenCalled();
    expect(records).toHaveLength(1);
  });
});
