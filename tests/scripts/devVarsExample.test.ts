import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { describe, expect, it } from "vitest";

describe(".dev.vars.example", () => {
  it("names the setup code for the deploy button, holds no value, and is not ignored by git", () => {
    const lines = fs.readFileSync(".dev.vars.example", "utf8").split("\n").filter((line) => line !== "" && !line.startsWith("#"));
    expect(lines).toEqual(["SETUP_CODE="]);
    const ignored = (file: string) => {
      try {
        execFileSync("git", ["check-ignore", "--no-index", "-q", file]);
        return true;
      } catch {
        return false;
      }
    };
    expect([ignored(".dev.vars.example"), ignored(".dev.vars")]).toEqual([false, true]);
  });
});
