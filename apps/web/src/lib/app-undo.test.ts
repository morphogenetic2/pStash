import { describe, expect, it } from "vitest";
import { APP_UNDO_ATTR, prefersAppUndo } from "./app-undo";

function fakeEl(opts: {
  tagName?: string;
  type?: string;
  role?: string;
  markedSelfOrAncestor?: boolean;
}) {
  return {
    tagName: opts.tagName ?? "INPUT",
    type: opts.type ?? "text",
    getAttribute: (name: string) => (name === "role" ? (opts.role ?? null) : null),
    closest: (selector: string) =>
      selector === `[${APP_UNDO_ATTR}]` && opts.markedSelfOrAncestor ? {} : null,
  };
}

describe("prefersAppUndo", () => {
  it("sends Ctrl+Z to the workbench from marked search and filter boxes", () => {
    expect(prefersAppUndo(fakeEl({ markedSelfOrAncestor: true }))).toBe(true);
    expect(prefersAppUndo(fakeEl({ type: "search" }))).toBe(true);
    expect(prefersAppUndo(fakeEl({ tagName: "DIV", role: "searchbox" }))).toBe(true);
  });

  it("leaves text undo to ordinary fields", () => {
    expect(prefersAppUndo(fakeEl({}))).toBe(false);
    expect(prefersAppUndo(fakeEl({ tagName: "TEXTAREA", type: "textarea" }))).toBe(false);
    expect(prefersAppUndo(fakeEl({ tagName: "DIV", type: "search" }))).toBe(false);
    expect(prefersAppUndo(null)).toBe(false);
    expect(prefersAppUndo("input")).toBe(false);
  });
});
