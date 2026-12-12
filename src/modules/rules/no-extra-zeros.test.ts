import { describe, expect, it, vi } from "vitest";
import { NoIssueExtraZeros, NoVolumeExtraZeros, removeLeadingZeros } from "./no-extra-zeros";

describe("removeLeadingZeros", () => {
  it.each([
    ["0012", "12"],
    ["0005", "5"],
    ["123", "123"],
    ["9", "9"],
    ["0-20", "0-20"],
    ["0012-0020", "12-20"],
    ["0005-0010", "5-10"],
    ["0005,0010", "5,10"],
    ["Vol. 0012", "Vol. 12"],
    ["p.0007", "p.7"],
    ["0010-0020", "10-20"],
    ["400-410", "400-410"],
    ["9010-9025", "9010-9025"],
  ])("normalizes issue or volume %s to %s", (input, expected) => {
    expect(removeLeadingZeros(input)).toBe(expected);
    expect(removeLeadingZeros(expected)).toBe(expected);
  });
});

describe("issue and volume rules", () => {
  it.each([
    ["issue", NoIssueExtraZeros],
    ["volume", NoVolumeExtraZeros],
  ] as const)("only normalizes the %s field", async (field, rule) => {
    const getField = vi.fn().mockReturnValueOnce("010-012").mockReturnValue("10-12");
    const setField = vi.fn();
    const item = { getField, setField } as unknown as Zotero.Item;
    const context = { item, report: vi.fn(), debug: vi.fn(), options: {} };
    await rule.apply(context);
    await rule.apply(context);
    expect(getField).toHaveBeenCalledWith(field);
    expect(setField).toHaveBeenCalledExactlyOnceWith(field, "10-12");
  });
});
