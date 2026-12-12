import { describe, expect, it, vi } from "vitest";
import { correctCreatorCase } from "./correct-creators-case";

describe("correctCreatorCase", () => {
  const person: _ZoteroTypes.Item.Creator = {
    creatorTypeID: 1,
    fieldMode: 0,
    firstName: "Alice",
    lastName: "McCue",
  };

  it.each([
    "ESA Space Debris Office",
    "NASA Office of Inspector General",
    "IEEE",
    "eLife",
    "a research group",
  ])("keeps the single-field name %s verbatim", (lastName) => {
    const creator = { ...person, fieldMode: 1 as const, firstName: "", lastName };
    const capitalize = vi.fn();
    expect(correctCreatorCase(creator, capitalize)).toBe(creator);
    expect(capitalize).not.toHaveBeenCalled();
  });

  it("capitalizes only uniformly cased parts of personal names", () => {
    const capitalize = vi.fn((name: string) => name[0].toUpperCase() + name.slice(1).toLowerCase());
    const corrected = correctCreatorCase({ ...person, firstName: " ALICE " }, capitalize);
    expect(corrected).toEqual(person);
    expect(capitalize).toHaveBeenCalledExactlyOnceWith("ALICE");
    expect(correctCreatorCase(corrected, capitalize)).toBe(corrected);
    expect(correctCreatorCase({ ...person, firstName: "", lastName: "smith" }, capitalize))
      .toEqual({ ...person, firstName: "", lastName: "Smith" });
  });
});
