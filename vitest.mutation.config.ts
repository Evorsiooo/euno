import { configDefaults, defineConfig, mergeConfig } from "vitest/config";
import base from "./vitest.config";

/**
 * The unit tests as Stryker runs them. Two tests are about the checkout itself (they need `node_modules/vite` beside
 * them, and git's ignore rules), which Stryker's copy of the files does not have. They test no mutated code.
 */
export default mergeConfig(base, defineConfig({ test: { exclude: [...configDefaults.exclude, "tests/scripts/buildClient.test.ts", "tests/scripts/devVarsExample.test.ts"] } }));
