import path from "node:path";
import { fileURLToPath } from "node:url";
import boundaries from "eslint-plugin-boundaries";
import tseslint from "typescript-eslint";
import eunoPlugin from "./scripts/eslint-plugin-euno.mjs";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

const VENDOR_SDK_PATTERNS = [
  "cloudflare:*",
  "@cloudflare/*",
  "drizzle-orm",
  "drizzle-orm/*",
  "drizzle-kit",
  "aws4fetch",
  "@aws-sdk/*",
  "@libsql/*",
  "livekit-client",
  "livekit-server-sdk",
  "@daily-co/daily-js",
];

const HONO_PATTERNS = ["hono", "hono/*"];

const UI_NETWORK_BYPASS_SELECTORS = [
  {
    selector:
      "MemberExpression[object.name=/^(window|globalThis|self)$/][property.name=/^(fetch|XMLHttpRequest|WebSocket|EventSource)$/]",
    message:
      "Direct network API access is forbidden in UI presentation layers; delegate through feature model/hooks or @euno/client.",
  },
  {
    selector: "MemberExpression[property.name='sendBeacon']",
    message: "Direct sendBeacon calls are forbidden in UI presentation layers.",
  },
];

export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "node_modules/**",
      ".wrangler/**",
      ".stryker-tmp/**",
      "reports/**",
      "playwright-report/**",
      "test-results/**",
      "worker-configuration.d.ts",
      "scripts/**",
      "eslint.config.mjs",
      "stryker.config.mjs",
    ],
  },
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: rootDir,
      },
    },
    plugins: {
      boundaries,
      euno: eunoPlugin,
    },
    settings: {
      "import/resolver": {
        typescript: {
          alwaysTryTypes: true,
          project: "./tsconfig.json",
        },
      },
      "boundaries/root-path": rootDir,
      "boundaries/legacy-warnings": false,
      "boundaries/elements": [
        { type: "core", pattern: ["core/*", "core"], partialMatch: false },
        { type: "platform-contracts", pattern: "platform/contracts", partialMatch: false },
        { type: "platform-db", pattern: "platform/db", partialMatch: false },
        { type: "platform-settings", pattern: "platform/settings", partialMatch: false },
        { type: "platform-adapters", pattern: "platform/adapters/*", partialMatch: false },
        { type: "module-server", pattern: "modules/*/server", capture: ["moduleName"], partialMatch: false },
        { type: "module-ui", pattern: "modules/*/ui", capture: ["moduleName"], partialMatch: false },
        { type: "module-model", pattern: "modules/*/model", capture: ["moduleName"], partialMatch: false },
        {
          type: "modules-impl",
          pattern: "modules/*",
          capture: ["moduleName"],
          partialMatch: false,
        },
        { type: "modules-meta", pattern: "modules/{types,registry,order}.ts", mode: "full" },
        { type: "modules-server-list", pattern: "modules/{server,serverTypes}.ts", mode: "full" },
        { type: "modules-client-list", pattern: "modules/{client,clientTypes}.ts", mode: "full" },
        { type: "packages-client", pattern: "packages/client/src", partialMatch: false },
        { type: "worker-http", pattern: ["worker/http/*", "worker/http"], partialMatch: false },
        { type: "worker-routes", pattern: ["worker/routes/*", "worker/routes"], partialMatch: false },
        { type: "worker-entry", pattern: ["worker/*.ts", "worker/install/*.ts"], mode: "full" },
        { type: "host-entry", pattern: ["hosts/*/*.ts", "hosts/node/install/*.ts"], mode: "full" },
        // The setup guide is the one document the app reads, so the repository and the app say the same (entities/guides).
        { type: "setup-guide", pattern: "docs/setup.md", mode: "full" },
        { type: "app-shared", pattern: "app/shared/*", partialMatch: false },
        { type: "app-entities", pattern: ["app/entities/*", "app/entities"], partialMatch: false },
        {
          type: "app-features-model",
          pattern: "app/features/*/model",
          capture: ["featureName"],
          partialMatch: false,
        },
        {
          type: "app-features-ui",
          pattern: "app/features/*/ui",
          capture: ["featureName"],
          partialMatch: false,
        },
        { type: "app-widgets", pattern: ["app/widgets/*", "app/widgets"], partialMatch: false },
        { type: "app-navigation", pattern: ["app/navigation/*", "app/navigation"], partialMatch: false },
        { type: "app-shells", pattern: ["app/shells/*", "app/shells"], partialMatch: false },
        { type: "app-styles", pattern: ["app/styles/*", "app/styles"], partialMatch: false },
        { type: "app-custom", pattern: ["app/custom/*", "app/custom"], partialMatch: false },
        { type: "app-root", pattern: "app/*.{ts,tsx}", mode: "full" },
        { type: "tests", pattern: ["tests/**/*.ts", "e2e/**/*.ts"], mode: "full" },
        // Shared with the server's installer, which must use the same record the supervisor reads.
        { type: "rollback", pattern: "scripts/rollback.{mjs,d.mts}", mode: "full" },
        { type: "scripts", pattern: "scripts/*.{mjs,mts}", mode: "full" },
        { type: "config", pattern: "*.{ts,tsx,js,mjs}", mode: "full" },
      ],
    },
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/ban-ts-comment": [
        "error",
        {
          "ts-ignore": true,
          "ts-expect-error": true,
          "ts-nocheck": true,
        },
      ],
      "@typescript-eslint/consistent-type-imports": [
        "error",
        { prefer: "type-imports", fixStyle: "inline-type-imports" },
      ],
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/require-await": "off",
      "no-empty": ["error", { allowEmptyCatch: false }],
      "max-lines": ["error", { max: 300, skipBlankLines: true, skipComments: true }],
      complexity: ["error", 12],
      "boundaries/no-unknown-files": "error",
      "boundaries/dependencies": [
        "error",
        {
          default: "disallow",
          checkInternals: true,
          checkUnknownLocals: true,
          policies: [
            {
              from: { element: { type: "core" } },
              allow: { to: { element: { type: "core" } } },
            },
            {
              from: { element: { type: "platform-contracts" } },
              allow: { to: { element: { types: ["core", "platform-contracts"] } } },
            },
            {
              from: { element: { type: "platform-settings" } },
              allow: { to: { element: { types: ["core", "platform-settings"] } } },
            },
            {
              from: { element: { type: "platform-db" } },
              allow: { to: { element: { types: ["core", "platform-contracts", "platform-db"] } } },
            },
            {
              from: { element: { type: "platform-adapters" } },
              allow: {
                to: {
                  element: {
                    types: ["core", "platform-contracts", "platform-db", "platform-settings", "platform-adapters"],
                  },
                },
              },
            },
            {
              from: { element: { type: "modules-meta" } },
              allow: [
                { to: { element: { types: ["core", "platform-contracts", "modules-meta"] } } },
              ],
            },
            {
              from: { element: { type: "modules-server-list" } },
              allow: [
                { to: { element: { types: ["core", "platform-contracts", "platform-settings", "worker-http", "modules-meta", "modules-server-list", "module-server", "modules-impl"] } } },
              ],
            },
            {
              from: { element: { type: "modules-client-list" } },
              allow: [
                { to: { element: { types: ["core", "modules-meta", "modules-client-list", "module-ui", "modules-impl"] } } },
              ],
            },
            {
              from: { element: { type: "module-server" } },
              allow: [
                { to: { element: { types: ["core", "platform-contracts", "platform-settings", "worker-http", "modules-meta", "modules-server-list"] } } },
                { to: { element: { type: "module-server", captured: { moduleName: "{{ from.element.captured.moduleName }}" } } } },
                { to: { element: { type: "modules-impl", captured: { moduleName: "{{ from.element.captured.moduleName }}" } } } },
              ],
            },
            {
              from: { element: { type: "module-ui" } },
              allow: [
                { to: { element: { types: ["core", "app-shared", "app-entities", "modules-meta", "modules-client-list"] } } },
                { to: { element: { type: "module-ui", captured: { moduleName: "{{ from.element.captured.moduleName }}" } } } },
                { to: { element: { type: "module-model", captured: { moduleName: "{{ from.element.captured.moduleName }}" } } } },
                { to: { element: { type: "modules-impl", captured: { moduleName: "{{ from.element.captured.moduleName }}" } } } },
              ],
            },
            {
              from: { element: { type: "module-model" } },
              allow: [
                { to: { element: { types: ["core", "app-entities", "modules-meta"] } } },
                { to: { element: { type: "module-model", captured: { moduleName: "{{ from.element.captured.moduleName }}" } } } },
                { to: { element: { type: "modules-impl", captured: { moduleName: "{{ from.element.captured.moduleName }}" } } } },
              ],
            },
            {
              from: { element: { type: "modules-impl" } },
              allow: [
                { to: { element: { types: ["core", "platform-contracts", "modules-meta"] } } },
                { to: { element: { type: "modules-impl", captured: { moduleName: "{{ from.element.captured.moduleName }}" } } } },
              ],
            },
            {
              from: { element: { type: "packages-client" } },
              // The headless player is the built-in player without its screens (ADR 0003): one engine, not two.
              allow: { to: { element: { types: ["core", "packages-client", "app-entities", "app-features-model"] } } },
            },
            {
              from: { element: { type: "worker-http" } },
              allow: {
                to: {
                  element: {
                    types: ["core", "platform-contracts", "worker-http"],
                  },
                },
              },
            },
            {
              from: { element: { type: "worker-routes" } },
              allow: {
                to: {
                  element: {
                    types: [
                      "core",
                      "platform-contracts",
                      "platform-settings",
                      "modules-meta",
                      "worker-http",
                      "worker-routes",
                    ],
                  },
                },
              },
            },
            {
              from: { element: { type: "worker-entry" } },
              allow: {
                to: {
                  element: {
                    types: [
                      "core",
                      "platform-contracts",
                      "platform-db",
                      "platform-settings",
                      "platform-adapters",
                      "modules-server-list",
                      "modules-meta",
                      "worker-http",
                      "worker-routes",
                      "worker-entry",
                    ],
                  },
                },
              },
            },
            {
              from: { element: { type: "host-entry" } },
              allow: {
                to: {
                  element: {
                    types: [
                      "core",
                      "platform-contracts",
                      "platform-db",
                      "platform-settings",
                      "platform-adapters",
                      "worker-entry",
                      "host-entry",
                      "rollback",
                    ],
                  },
                },
              },
            },
            {
              from: { element: { type: "app-shared" } },
              allow: { to: { element: { types: ["core", "app-shared"] } } },
            },
            {
              from: { element: { type: "app-entities" } },
              allow: {
                to: { element: { types: ["core", "platform-contracts", "app-shared", "app-entities", "setup-guide"] } },
              },
            },
            {
              from: { element: { type: "app-features-model" } },
              allow: [
                {
                  to: {
                    element: {
                      types: [
                        "core",
                        "platform-contracts",
                        "packages-client",
                        "app-shared",
                        "app-entities",
                      ],
                    },
                  },
                },
                {
                  to: {
                    element: {
                      type: "app-features-model",
                      captured: { featureName: "{{ from.element.captured.featureName }}" },
                    },
                  },
                },
              ],
            },
            {
              from: { element: { type: "app-features-ui" } },
              allow: [
                { to: { element: { types: ["core", "app-shared", "app-entities"] } } },
                {
                  to: {
                    element: {
                      types: ["app-features-model", "app-features-ui"],
                      captured: { featureName: "{{ from.element.captured.featureName }}" },
                    },
                  },
                },
              ],
            },
            {
              from: { element: { type: "app-widgets" } },
              allow: {
                to: {
                  element: {
                    types: [
                      "core",
                      "modules-client-list",
                      "modules-meta",
                      "app-shared",
                      "app-entities",
                      "app-features-model",
                      "app-features-ui",
                      "app-widgets",
                    ],
                  },
                },
              },
            },
            {
              from: { element: { type: "app-navigation" } },
              allow: { to: { element: { types: ["modules-meta", "app-navigation"] } } },
            },
            {
              from: { element: { type: "app-shells" } },
              allow: {
                to: {
                  element: {
                    types: [
                      "core",
                      "modules-meta",
                      "app-shared",
                      "app-entities",
                      "app-navigation",
                      "app-widgets",
                      "app-shells",
                    ],
                  },
                },
              },
            },
            {
              from: { element: { type: "app-custom" } },
              allow: {
                to: {
                  element: {
                    types: ["core", "modules-meta", "app-shared", "app-entities", "app-custom"],
                  },
                },
              },
            },
            {
              from: { element: { type: "app-root" } },
              allow: {
                to: {
                  element: {
                    types: [
                      "core",
                      "modules-client-list",
                      "modules-meta",
                      "packages-client",
                      "app-shared",
                      "app-entities",
                      "app-features-model",
                      "app-features-ui",
                      "app-widgets",
                      "app-navigation",
                      "app-shells",
                      "app-styles",
                      "app-custom",
                      "app-root",
                    ],
                  },
                },
              },
            },
            {
              from: { element: { type: "tests" } },
              allow: {
                to: {
                  element: {
                    types: [
                      "rollback",
                      "core",
                      "platform-contracts",
                      "platform-db",
                      "platform-settings",
                      "platform-adapters",
                      "modules-server-list",
                      "modules-client-list",
                      "module-server",
                      "module-ui",
                      "module-model",
                      "modules-meta",
                      "modules-impl",
                      "packages-client",
                      "worker-http",
                      "worker-routes",
                      "worker-entry",
                      "host-entry",
                      "app-shared",
                      "app-entities",
                      "app-features-model",
                      "app-features-ui",
                      "app-widgets",
                      "app-navigation",
                      "app-shells",
                      "app-styles",
                      "app-custom",
                      "app-root",
                      "scripts",
                      "tests",
                    ],
                  },
                },
              },
            },
            {
              from: { element: { type: "config" } },
              allow: { to: { element: { types: ["platform-db", "config"] } } },
            },
          ],
        },
      ],
    },
  },
  {
    files: ["core/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            ...VENDOR_SDK_PATTERNS,
            ...HONO_PATTERNS,
            "react",
            "react-dom",
            "react/*",
            "zod",
          ],
        },
      ],
      "no-restricted-globals": [
        "error",
        "window",
        "document",
        "navigator",
        "localStorage",
        "sessionStorage",
        "HTMLElement",
      ],
    },
  },
  {
    files: [
      "platform/contracts/**/*.ts",
      "modules/**/*.ts",
      "modules/**/*.tsx",
      "packages/**/*.ts",
      "app/**/*.ts",
      "app/**/*.tsx",
      "worker/routes/**/*.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [...VENDOR_SDK_PATTERNS, ...HONO_PATTERNS],
        },
      ],
    },
  },
  {
    // The listener's browser drivers are the one place in `app/` that may import a voice provider's browser library (ADR 0003,
    // decision 7). Each is loaded with a dynamic import, only when a join for that provider arrives.
    files: ["app/features/voice-listener/model/drivers/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                ...VENDOR_SDK_PATTERNS.filter((pattern) => !["livekit-client", "@daily-co/daily-js"].includes(pattern)),
                // The one `@cloudflare/*` package allowed here: the listener's RealtimeKit library.
                "!@cloudflare/realtimekit",
                ...HONO_PATTERNS,
              ],
            },
          ],
        },
      ],
    },
  },
  {
    files: ["worker/http/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [...VENDOR_SDK_PATTERNS, ...HONO_PATTERNS],
        },
      ],
    },
  },
  {
    files: ["worker/http/defineRoute.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: VENDOR_SDK_PATTERNS,
        },
      ],
    },
  },
  {
    files: [
      "app/shared/ui/**/*.ts",
      "app/shared/ui/**/*.tsx",
      "app/features/*/ui/**/*.ts",
      "app/features/*/ui/**/*.tsx",
      "app/widgets/**/*.ts",
      "app/widgets/**/*.tsx",
      "app/shells/**/*.ts",
      "app/shells/**/*.tsx",
      "modules/*/ui/**/*.ts",
      "modules/*/ui/**/*.tsx",
    ],
    rules: {
      "no-restricted-globals": ["error", "fetch", "XMLHttpRequest", "WebSocket", "EventSource"],
      "no-restricted-syntax": ["error", ...UI_NETWORK_BYPASS_SELECTORS],
    },
  },
  {
    files: [
      "app/**/*.ts",
      "app/**/*.tsx",
      "modules/**/*.ts",
      "modules/**/*.tsx",
      "packages/**/*.ts",
      "packages/**/*.tsx",
    ],
    rules: {
      "euno/no-forbidden-classname": "error",
      "euno/no-raw-style-value": "error",
    },
  },
  {
    files: ["worker/**/*.ts", "hosts/**/*.ts"],
    ignores: ["worker/http/defineRoute.ts"],
    rules: {
      "euno/no-raw-hono-routes": ["error", { forbidCallbackRouteCalls: true }],
    },
  },
  {
    // The shared app files must stay host-neutral: no vendor SDKs, and not the Cloudflare adapter barrel
    // (it pulls in the Durable Object, which only exists on Workers). Import single adapter files instead.
    files: ["worker/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: VENDOR_SDK_PATTERNS },
            {
              regex: "/adapters/cloudflare(/(index|ChannelCoordinator)?(\\.[jt]s)?)?$",
              message: "Import single adapter files, not the Cloudflare barrel, so shared code stays host-neutral.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["worker/**/*.ts", "hosts/**/*.ts"],
    ignores: ["worker/http/defineRoute.ts", "worker/app.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "NewExpression[callee.name='Hono']",
          message: "Instantiating new Hono() is forbidden outside worker/app.ts.",
        },
      ],
    },
  },
);
