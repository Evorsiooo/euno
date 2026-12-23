// Adds up the JSON reports of the mutation run's parts and applies the pass mark of `stryker.config.mjs`.
// Usage: node scripts/mutation-score.mjs <folder with the reports> <number of parts>
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import config from "../stryker.config.mjs";

const [folder, parts] = process.argv.slice(2);
const reports = readdirSync(folder, { recursive: true }).filter((name) => name.endsWith(".json"));
if (reports.length !== Number(parts)) {
  console.error(`Expected ${parts} reports, found ${reports.length}: a part did not finish.`);
  process.exit(1);
}

const count = {};
for (const name of reports) {
  const { files } = JSON.parse(readFileSync(path.join(folder, name), "utf8"));
  for (const { mutants } of Object.values(files)) {
    for (const { status } of mutants) count[status] = (count[status] ?? 0) + 1;
  }
}
// Stryker's own score: detected over all that compile and run.
const detected = (count.Killed ?? 0) + (count.Timeout ?? 0);
const valid = detected + (count.Survived ?? 0) + (count.NoCoverage ?? 0);
const score = valid === 0 ? 0 : (detected / valid) * 100;
console.log(count);
console.log(`Mutation score ${score.toFixed(2)} (pass mark ${config.thresholds.break}).`);
process.exit(score >= config.thresholds.break ? 0 : 1);
