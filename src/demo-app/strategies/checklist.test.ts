import { describe, expect, it } from "vitest";
import type { PlaybookSetup } from "../components/PlaybookPanel.js";
import { checklistItemKey, checklistStatus } from "./checklist.js";

const setup: PlaybookSetup = {
  id: "s1",
  name: "Test setup",
  marketStyle: "Any",
  matchTag: "followed-plan",
  checklist: ["A", "B"],
};
const k0 = checklistItemKey("s1", 0);
const k1 = checklistItemKey("s1", 1);

describe("checklistStatus", () => {
  it("is no-checklist without a setup or with an empty checklist", () => {
    expect(checklistStatus(null, {})).toBe("no-checklist");
    expect(checklistStatus({ ...setup, checklist: [] }, {})).toBe("no-checklist");
  });

  it("is ungraded when nothing or only some items are marked met", () => {
    expect(checklistStatus(setup, {})).toBe("ungraded");
    expect(checklistStatus(setup, { [k0]: true })).toBe("ungraded");
  });

  it("is on when every item is met", () => {
    expect(checklistStatus(setup, { [k0]: true, [k1]: true })).toBe("on");
  });

  it("is off when any item is not met, even if others are ungraded", () => {
    expect(checklistStatus(setup, { [k1]: false })).toBe("off");
    expect(checklistStatus(setup, { [k0]: true, [k1]: false })).toBe("off");
  });

  it("ignores grades keyed to another setup", () => {
    expect(checklistStatus(setup, { [checklistItemKey("s2", 0)]: true, [checklistItemKey("s2", 1)]: true })).toBe(
      "ungraded",
    );
  });

  it("builds distinct keys per setup and index", () => {
    expect(k0).not.toBe(k1);
    expect(checklistItemKey("s2", 0)).not.toBe(k0);
  });
});
