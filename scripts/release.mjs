/**
 * Publishes the release for the version in package.json, on the commit `SHA`, with the title and notes of
 * RELEASE_NOTES.md. Run by .github/workflows/release.yml.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { releaseFrom } from "./release-notes.mjs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const release = releaseFrom(readFileSync("RELEASE_NOTES.md", "utf8"));
const tag = `v${version}`;

const exists = () => {
  try {
    execFileSync("gh", ["api", `repos/${process.env.GITHUB_REPOSITORY}/releases/tags/${tag}`], { stdio: "pipe" });
    return true;
  } catch (error) {
    if (String(error.stderr).includes("HTTP 404")) return false;
    throw error;
  }
};

if (release === null || release.version !== version) console.log(`::warning::RELEASE_NOTES.md has no notes for ${version}: nothing published.`);
else if (exists()) console.log(`${tag} is already released.`);
else execFileSync("gh", ["release", "create", tag, "--target", process.env.SHA, "--title", release.title, "--notes-file", "-"], { input: release.notes, stdio: ["pipe", "inherit", "inherit"] });
