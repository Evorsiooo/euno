/**
 * Proves that what a listener downloads holds no Studio, upload or Admin code (ADR 0003).
 *
 * It bundles the web app and follows everything a public page can load: the entry file, the files it imports, and
 * whatever those load later. The files `app/App.tsx` loads on demand for staff screens are the one way in that
 * listeners never take, so they are not followed.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { build } from "vite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The screens a listener may get. Every other folder under `features/` and `widgets/` is staff code, a new one too. */
const PUBLIC_FEATURES = "account|auth|embed-player|home|player|replays|schedule-public|voice-listener";
const PUBLIC_WIDGETS = "account-menu|auth-page|connect-page|embed|home|module-slot|on-air|player|replays|session-ended|shell-access";
const STAFF_ONLY = new RegExp(`^app/(features/(?!(${PUBLIC_FEATURES})/)|widgets/(?!(${PUBLIC_WIDGETS})/))`);

/** The module places a listener sees. A component in any other place is staff code. */
const PUBLIC_SLOTS = new Set(["station.homeBlock", "player.belowControls", "replay.details"]);

/** The files behind the module components, split by who sees their place. */
function moduleScreens() {
  const forListeners = [];
  const forStaff = new Set();
  // The modules that ship: `_template` is only an example.
  for (const [, id] of readFileSync(path.join(root, "modules/client.ts"), "utf8").matchAll(/from "\.\/([\w-]+)\/ui"/g)) {
    const read = (file) => readFileSync(path.join(root, "modules", id, file), "utf8");
    const slots = [...read("manifest.ts").matchAll(/slotId:\s*"([^"]+)",\s*componentId:\s*"([^"]+)"/g)];
    if (slots.length === 0) continue;
    const files = new Map([...read("ui/index.ts").matchAll(/["']?([\w-]+)["']?:\s*\(\)\s*=>\s*import\("\.\/([^"]+)"\)/g)].map((m) => [m[1], m[2]]));
    for (const [, slot, component] of slots) {
      const file = files.get(component);
      if (file === undefined) throw new Error(`modules/${id}/ui/index.ts: cannot find the file of "${component}"`);
      const found = `modules/${id}/ui/${file}.tsx`;
      if (PUBLIC_SLOTS.has(slot)) forListeners.push(found);
      else forStaff.add(found);
    }
  }
  for (const file of forListeners) forStaff.delete(file);
  return { forListeners, forStaff };
}

/** `App.tsx` may load staff screens on demand, but no public address may show one. */
function publicAddressesShowingStaff() {
  const source = readFileSync(path.join(root, "app/App.tsx"), "utf8");
  const staff = new Set([...source.matchAll(/^const (\w+) = later\(\(\) => import\("\.\/(features|widgets)\//gm)].map((m) => m[1]));
  if (staff.size === 0) throw new Error("app/App.tsx: found no screen loaded on demand");
  const uses = (text) => [...staff].some((name) => new RegExp(`\\b${name}\\b`).test(text));
  // A wrapper around a staff screen is one too.
  for (const [, name, body] of source.matchAll(/^(?:const|function) (\w+Route|\w+Page)\b([^\n]*(?:\n[ }][^\n]*)*)/gm)) if (uses(body)) staff.add(name);
  const screens = /const SCREENS[\s\S]*?\n};/.exec(source)?.[0];
  if (screens === undefined) throw new Error("app/App.tsx: found no SCREENS list");
  return [...screens.matchAll(/^\s*"(\/[^"]*)":(.*)$/gm)].filter(([, address, body]) => !/^\/(admin|studio)(\/|$)/.test(address) && uses(body)).map(([, address]) => address);
}

/** These files load staff code on demand, and only for a signed-in member of staff (the On air bar is the second). */
const STAFF_DOORS = new Set(["app/App.tsx", "app/widgets/on-air/index.tsx"]);

const graph = new Map();
const readGraph = {
  name: "read-module-graph",
  buildEnd() {
    for (const id of this.getModuleIds()) {
      const { isEntry, importedIds, dynamicallyImportedIds } = this.getModuleInfo(id);
      graph.set(id, { isEntry, importedIds, dynamicallyImportedIds });
    }
  },
};

const result = await build({
  root,
  configFile: false,
  logLevel: "error",
  plugins: [react(), tailwindcss(), readGraph],
  define: { __EUNO_MODULES_ENABLED__: "true" },
  resolve: { alias: { "@euno/client": path.join(root, "packages/client/src/index.ts") } },
  build: { write: false },
});

const inRepo = (id) => path.relative(root, id.split("?")[0]).replaceAll("\\", "/");
/** Modules with code left in the bundle: an import the build dropped downloads nothing. */
const shipped = new Set(
  (Array.isArray(result) ? result[0] : result).output
    .filter((file) => file.type === "chunk")
    .flatMap((chunk) => Object.entries(chunk.modules).filter(([, module]) => module.renderedLength > 0).map(([id]) => id)),
);

/** Each module a listener's page can load, and the one that first asked for it. */
const askedBy = new Map([...graph].filter(([, module]) => module.isEntry).map(([id]) => [id, null]));
for (const [id] of askedBy) {
  const { importedIds, dynamicallyImportedIds } = graph.get(id);
  for (const next of [...importedIds, ...(STAFF_DOORS.has(inRepo(id)) ? [] : dynamicallyImportedIds)]) {
    if (!askedBy.has(next) && graph.has(next)) askedBy.set(next, id);
  }
}

// What a listener's module components reach, on demand or not: no staff screen may be in it.
const screens = moduleScreens();
const byPath = new Map([...graph.keys()].map((id) => [inRepo(id), id]));
const fromModules = new Map(screens.forListeners.filter((file) => byPath.has(file)).map((file) => [byPath.get(file), null]));
const missing = screens.forListeners.filter((file) => !byPath.has(file));
if (missing.length > 0) throw new Error(`module screens for listeners are not in the bundle, so nothing was checked for them: ${missing.join(", ")}`);
for (const [id] of fromModules) {
  const { importedIds, dynamicallyImportedIds } = graph.get(id);
  for (const next of [...importedIds, ...dynamicallyImportedIds]) if (!fromModules.has(next) && graph.has(next)) fromModules.set(next, id);
}
const problems = [...askedBy.keys()].filter((id) => shipped.has(id) && STAFF_ONLY.test(inRepo(id)));
for (const id of fromModules.keys()) {
  if (shipped.has(id) && (screens.forStaff.has(inRepo(id)) || STAFF_ONLY.test(inRepo(id)))) problems.push(id);
}

const trail = (id) => (id === null ? "" : `${trail(askedBy.get(id))} > ${inRepo(id)}`);
if (askedBy.size === 0) throw new Error("no entry file found: nothing was checked");

// A module's screens load only when their place is on screen, so none of them may be part of the first download.
const first = new Set([...graph].filter(([, module]) => module.isEntry).map(([id]) => id));
for (const id of first) for (const next of graph.get(id).importedIds) if (graph.has(next)) first.add(next);
for (const id of first) if (shipped.has(id) && /^modules\/[^/]+\/ui\/(?!index\.ts$)/.test(inRepo(id))) problems.push(id);
const way = (id) => (askedBy.has(id) ? trail(id).slice(3) : inRepo(id));
for (const id of new Set(problems)) console.error(`staff code in a listener bundle: ${way(id)}`);
const addresses = publicAddressesShowingStaff();
for (const address of addresses) console.error(`app/App.tsx shows a staff screen at the public address ${address}`);
if (problems.length > 0 || addresses.length > 0) process.exit(1);
console.log(`listener bundles hold no Studio or Admin code (${[...askedBy.keys()].filter((id) => shipped.has(id)).length} files of code checked)`);
