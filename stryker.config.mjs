/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
  packageManager: "npm",
  testRunner: "vitest",
  plugins: ["@stryker-mutator/vitest-runner"],
  vitest: {
    configFile: "vitest.config.ts",
    related: false,
  },
  symlinkNodeModules: false,
  coverageAnalysis: "perTest",
  concurrency: 2,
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
    "platform/adapters/usage/{evaluate,registry,validate,windows,UsageRecorder,UsageEvaluator}.ts",
  ],
  reporters: ["clear-text", "progress"],
  thresholds: {
    high: 85,
    low: 70,
    break: 70,
  },
};
