import { globSync } from "node:fs";

/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
const config = {
  packageManager: "npm",
  testRunner: "vitest",
  plugins: ["@stryker-mutator/vitest-runner"],
  vitest: {
    configFile: "vitest.mutation.config.ts",
    related: false,
  },
  symlinkNodeModules: false,
  coverageAnalysis: "perTest",
  // One runner per core of the hosted CI machine for a public repository (4).
  concurrency: 4,
  disableTypeChecks: "{core,worker,platform,tests}/**/*.ts",
  ignorePatterns: [
    ".stryker-tmp",
    "worker-configuration.d.ts",
    "docs",
    "dist",
    ".wrangler",
    "e2e",
    "playwright-report",
    "test-results",
  ],
  mutate: [
    "core/**/*.ts",
    "!core/index.ts",
    "worker/http/defineRoute.ts",
    "worker/http/httpPolicy.ts",
    "worker/http/routeSteps.ts",
    "worker/routes/rateLimitSeed.ts",
    "platform/contracts/permissions.ts",
    "platform/adapters/auth/SqlUserStore.ts",
    "platform/adapters/audit/SqlAuditLog.ts",
    "platform/adapters/library/SqlLibraryStore.ts",
    "platform/adapters/library/SqlUploadStore.ts",
    "worker/libraryUpload.ts",
    "core/library/audio.ts",
    "core/prepare/tempoEstimate.ts",
    "core/prepare/cuePoints.ts",
    "core/prepare/loudnessMeter.ts",
    "app/features/library-upload/model/prepare/pool.ts",
    "worker/library.ts",
    "platform/adapters/playlists/SqlPlaylistStore.ts",
    "worker/playlists.ts",
    "worker/schedule.ts",
    "platform/adapters/schedule/SqlScheduleStore.ts",
    "worker/audit.ts",
    "platform/adapters/auth/SqlResetCodeStore.ts",
    "platform/adapters/auth/AccountService.ts",
    "platform/adapters/coordinator/SqlCoordinator.ts",
    "platform/adapters/coordinator/validate.ts",
    "platform/adapters/cleanup/CleanupTrigger.ts",
    "platform/db/migrator.ts",
    "platform/db/generatedSecrets.ts",
    "worker/bootstrap.ts",
    "platform/adapters/usage/evaluate.ts",
    "platform/adapters/usage/registry.ts",
    "platform/adapters/usage/validate.ts",
    "platform/adapters/usage/windows.ts",
    "platform/adapters/usage/UsageRecorder.ts",
    "platform/adapters/usage/UsageEvaluator.ts",
    "platform/contracts/objectKey.ts",
    "platform/adapters/voice/planVoice.ts",
    "platform/adapters/voice/providerHttp.ts",
    "platform/adapters/voice/SqlVoiceSessionStore.ts",
    "platform/adapters/voice/usageBinding.ts",
    "platform/adapters/voice/VoiceRouter.ts",
    "platform/adapters/daily/DailyVoiceTransport.ts",
    "platform/adapters/livekit/LiveKitVoiceTransport.ts",
    "platform/adapters/libsql/LibsqlDatabase.ts",
    "worker/storageConfig.ts",
    "hosts/node/clientAddress.ts",
    "worker/voiceShows.ts",
    "worker/routes/voice.ts",
  ],
  reporters: ["clear-text", "progress"],
  // Print the score table only. The list of every surviving mutant and test is over 1 MB at this size, and GitHub drops the run summary above that limit.
  clearTextReporter: { reportTests: false, reportMutants: false, reportScoreTable: true },
  thresholds: {
    high: 85,
    low: 70,
    break: 70,
  },
};

// CI splits the run into parts that each finish in time: MUTATION_SHARD="2/6" takes every sixth file, starting at the
// second. A part never fails on its score; `scripts/mutation-score.mjs` adds the parts up and applies the pass mark.
const shard = process.env.MUTATION_SHARD;
if (shard) {
  const [part, parts] = shard.split("/").map(Number);
  const excluded = new Set(config.mutate.filter((p) => p.startsWith("!")).map((p) => p.slice(1)));
  // A set: some files are named twice (by name and by a pattern), and must be counted once.
  const matched = config.mutate.filter((p) => !p.startsWith("!")).flatMap((p) => globSync(p));
  const files = [...new Set(matched.map((file) => file.replaceAll("\\", "/")))].filter((file) => !excluded.has(file)).sort();
  config.mutate = files.filter((_, index) => index % parts === part - 1);
  config.reporters = [...config.reporters, "json"];
  config.thresholds = { ...config.thresholds, break: 0 };
}

export default config;
