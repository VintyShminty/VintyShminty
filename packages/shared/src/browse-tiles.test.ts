import { describe, expect, it } from "vitest";
import { browseRestFor, browseTilesFor, recallSide, rememberSide } from "./browse-tiles.js";

describe("browse panel tiles", () => {
  it("puts every other category behind More, once, and only the side's own", () => {
    for (const gender of ["women", "men"] as const) {
      const shown = browseTilesFor(gender).map((t) => t.key);
      const rest = browseRestFor(gender).map((t) => t.key);
      expect(rest.some((key) => shown.includes(key))).toBe(false);
      expect(new Set(rest).size).toBe(rest.length);
      expect(rest).toContain("home");
      expect(rest).toContain("kids");
    }
    expect(browseRestFor("men").map((t) => t.key)).not.toContain("dresses");
    expect(browseRestFor("women").find((t) => t.key === "bags")?.slugs).toEqual(["women-bags"]);
  });
});

describe("the remembered side", () => {
  it("counts for the person who chose it and for nobody else", () => {
    const saved = rememberSide("user-1", "men");
    expect(recallSide(saved, "user-1")).toBe("men");
    expect(recallSide(saved, "user-2")).toBeNull();
    expect(recallSide(saved, null)).toBeNull();
  });

  it("keeps a visitor's choice for visitors only", () => {
    const saved = rememberSide(null, "women");
    expect(recallSide(saved, null)).toBe("women");
    expect(recallSide(saved, "user-1")).toBeNull();
  });

  it("still reads a choice saved before owners were kept", () => {
    expect(recallSide("men", "user-1")).toBe("men");
    expect(recallSide(null, "user-1")).toBeNull();
  });
});
