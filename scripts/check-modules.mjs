/**
 * Refuses a build with a module that reaches past what it declares (ADR 0005, decision 4). It reads the module files
 * and runs none of them.
 *
 * This catches mistakes and the plain ways around the limits. Module code runs inside the app, so somebody determined
 * can still write something this does not recognise (modules/README.md says so).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { transform } from "esbuild";
import postcss from "postcss";
import ts from "typescript";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const sqlSource = readFileSync(path.join(root, "worker/moduleSql.ts"), "utf8");
const { code } = await transform(sqlSource, { loader: "ts", format: "esm" });
const { refusedNames, createdTables } = await import(`data:text/javascript,${encodeURIComponent(code)}`);

const NEEDS = new Set(["library.read", "library.add", "library.off_air", "autodj", "listeners.refuse", "queue", "voice", "people.names", "people.act"]);
const DECLARATIONS = new Set(["needs", "connects", "appCalls"]);
const SQL = /^\s*(SELECT\s|INSERT\s|UPDATE\s\S+\s+SET\s|DELETE\s+FROM\s|WITH\s|REPLACE\s+INTO\s|CREATE\s+((UNIQUE|VIRTUAL|TEMP|TEMPORARY)\s+)?(TABLE|INDEX|TRIGGER|VIEW)\s|ALTER\s+TABLE\s|DROP\s|PRAGMA\s|ATTACH\s|FROM\s|JOIN\s)/i;

/** What module code may import besides its own folder; types may come from anywhere. */
const SHARED = {
  server: ["core", "platform/contracts", "platform/settings", "modules/types", "modules/serverTypes", "worker/http/defineRoute", "worker/http/log", "worker/http/uploadSchemas"],
  browser: ["core", "app/shared", "app/entities", "modules/types", "modules/clientTypes"],
};
const PACKAGES = { server: new Set(["zod"]), browser: new Set(["react", "zod"]) };

/** Names that reach the host, the network or other code without asking the app. */
const BANNED = {
  server: new Set(["process", "globalThis", "eval", "Function", "require", "fetch", "WebSocket", "caches", "self", "window"]),
  browser: new Set(["process", "eval", "Function", "require", "createPortal"]),
};
/** Server hooks that only run for a module that asks. */
const HOOKS = { autoDj: "autodj", mayListen: "listeners.refuse" };
/** Elements and attributes that are drawn above everything, outside any box. */
const TOP_LAYER = new Set(["popover", "popoverTarget", "popoverTargetAction", "dangerouslySetInnerHTML"]);
const BANNED_ELEMENTS = new Set(["style", "dialog"]);

/** Ways to draw over the rest of the page, or to reach outside the module's own place. */
const BANNED_MEMBERS = new Set(["constructor", "__proto__"]);
const BANNED_BROWSER_MEMBERS = new Set(["querySelector", "querySelectorAll", "getElementById", "innerHTML", "outerHTML", "insertAdjacentHTML", "showModal", "showPopover", "togglePopover", "serviceWorker"]);
/** Fine on other things (`response.body`), not on the page itself. */
const BANNED_PAGE_MEMBERS = new Set(["body", "documentElement", "head", "cookie"]);

const filesIn = (folder) =>
  readdirSync(folder, { recursive: true })
    .map((name) => String(name).replaceAll("\\", "/"))
    .filter((name) => statSync(path.join(folder, name)).isFile());

const parse = (file) => ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);

/** The value of an expression made only of literals, else undefined. */
function literal(node) {
  if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node)) return literal(node.expression);
  if (ts.isStringLiteralLike(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (ts.isArrayLiteralExpression(node)) {
    const items = node.elements.map(literal);
    return items.includes(undefined) ? undefined : items;
  }
  if (!ts.isObjectLiteralExpression(node)) return undefined;
  const entries = node.properties.map((p) => (ts.isPropertyAssignment(p) && !ts.isComputedPropertyName(p.name) ? [p.name.text, literal(p.initializer)] : [null, undefined]));
  return entries.some(([, value]) => value === undefined) ? undefined : Object.fromEntries(entries);
}

function readManifest(folder, id, problem) {
  const source = parse(path.join(folder, "manifest.ts"));
  let manifest;
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && statement.importClause?.isTypeOnly) continue;
    const value = ts.isVariableStatement(statement) ? statement.declarationList.declarations[0]?.initializer : undefined;
    manifest = manifest === undefined && value !== undefined ? literal(value) : undefined;
    if (manifest === undefined) break;
  }
  if (manifest === undefined) return problem("manifest.ts", "must hold only type imports and one plain object of fixed values");
  if (manifest.id !== (id === "_template" ? "template" : id)) problem("manifest.ts", `the id must be the folder name, "${id}"`);
  if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(manifest.id) || manifest.id.length > 40) problem("manifest.ts", "the id is lower-case words joined by -, 40 characters at most");
  if (manifest.apiPrefix !== `/api/modules/${manifest.id}`) problem("manifest.ts", `"apiPrefix" must be /api/modules/${manifest.id}`);
  if (!Array.isArray(manifest.needs) || !manifest.needs.every((need) => NEEDS.has(need))) problem("manifest.ts", `"needs" must list only: ${[...NEEDS].join(", ")}`);
  if (!(manifest.connects ?? []).every((host) => host === "*" || /^[a-z0-9.-]+\.[a-z]{2,}$/.test(host))) problem("manifest.ts", '"connects" takes host names, or "*"');
  return manifest;
}

/** The fonts a design's style sheet may bring in: bundled with the app, so a visitor's browser asks nobody else. */
const FONT_IMPORT = /^"@fontsource(-variable)?\/[a-z0-9-]+\/[a-z0-9-]+\.css"$/;
/** Ways a style sheet can name something to fetch. */
const FETCHES = /url\s*\(|image-set\s*\(|image\s*\(|cross-fade\s*\(|src\s*\(|expression\s*\(|:\s*\/\/|["']\s*\/\//i;
const PLACES = new Set(["static", "relative", "absolute", "sticky"]);

/** A rule reaches only the design's own page: its root or what is inside it, or the page's own root while that root is on it. */
function ownSelector(selector, root) {
  if (selector === `:root:has(${root})`) return true;
  // A sibling of the root is outside it.
  if (/[~+]/.test(selector)) return false;
  return [root, `:root[data-lighter] ${root}`].some((start) => selector === start || [" ", ":", ".", ">"].some((next) => selector.startsWith(start + next)));
}

function checkRule(rule, root, say) {
  if (rule.parent.type === "rule") return say("may not nest one rule in another");
  if (rule.parent.type === "atrule" && rule.parent.name === "keyframes") return;
  for (const selector of rule.selectors) if (!ownSelector(selector.replace(/\s+/g, " ").trim(), root)) say(`the rule "${selector.trim()}" must start with ${root}`);
}

function checkAtRule(rule, id, say) {
  if (rule.name === "media") return;
  // Animation names are shared by the whole app, so a design's carry its own.
  if (rule.name === "keyframes") return rule.params.startsWith(`${id}-`) ? undefined : say(`name the animation "${rule.params}" starting with ${id}-`);
  if (rule.name !== "import" || !FONT_IMPORT.test(rule.params)) say(`may only import a bundled font and use @media and @keyframes, not: @${rule.name} ${rule.params}`);
}

function checkDeclaration({ prop, value }, say) {
  if (FETCHES.test(value)) say("may not fetch anything");
  if (prop.toLowerCase() === "position" && !PLACES.has(value.trim().toLowerCase())) say("may not place things over the page");
}

/**
 * A design styles the whole public page, so its sheet is held to that page. It is read as CSS, not as text, so comments and
 * strings cannot hide a rule.
 */
function checkStyles(file, { folder, manifest, problem }) {
  const say = (what) => problem(file, what);
  const root = `.${manifest.id}`;
  const text = readFileSync(path.join(folder, file), "utf8");
  // An escape spells a word another way, and a browser ends a string at a line break where this reader would not.
  if (text.includes("\\")) say("may not use escapes");
  if (/"[^"\n\r\f]*[\n\r\f]|'[^'\n\r\f]*[\n\r\f]/.test(text.replace(/\/\*[\s\S]*?\*\/|"[^"\n\r\f]*"|'[^'\n\r\f]*'/g, ""))) say("may not break a line inside quotes");
  let sheet;
  try {
    sheet = postcss.parse(text);
  } catch {
    return say("cannot be read as CSS");
  }
  sheet.walkRules((rule) => checkRule(rule, root, say));
  sheet.walkAtRules((rule) => checkAtRule(rule, manifest.id, say));
  sheet.walkDecls((declaration) => checkDeclaration(declaration, say));
}

const inBrowserPart = (file) => /^(ui|model)(\/|$)/.test(file);

function checkImport(specifier, { file, folder, area, problem }) {
  if (!specifier.startsWith(".")) {
    if (!PACKAGES[area].has(specifier)) problem(file, `may not import "${specifier}"`);
    return;
  }
  const target = path.resolve(folder, path.dirname(file), specifier);
  const within = path.relative(folder, target).replaceAll("\\", "/");
  if (!within.startsWith("..")) {
    // Code the server runs is checked as server code, so it may not live among the screens.
    if (area === "server" && inBrowserPart(within)) problem(file, `may not import "${specifier}": server code cannot use ui/ or model/`);
    return;
  }
  const fromRoot = path.relative(root, target).replaceAll("\\", "/");
  if (!SHARED[area].some((allowed) => fromRoot === allowed || fromRoot.startsWith(`${allowed}/`))) problem(file, `may not import "${specifier}"`);
}

function checkPath(text, { file, area, manifest, problem }) {
  const at = text.indexOf("/api/");
  if (area !== "browser" || at < 0) return;
  const address = text.slice(at).split("?")[0];
  const own = [`/api/modules/${manifest.id}`, `/api/admin/settings/module-${manifest.id}`].some((prefix) => address === prefix || address.startsWith(`${prefix}/`));
  if (!own && !(manifest.appCalls ?? []).includes(address)) problem(file, `calls ${address}, which its manifest does not list in "appCalls"`);
}

function checkClasses(node, { file, problem }) {
  if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
    if (/(^|[\s:])fixed($|\s)|\[[^\]\s]*&[^\]\s]*\]/.test(node.text)) problem(file, "its class names may not place things over the page or style what is outside it");
  }
  ts.forEachChild(node, (child) => checkClasses(child, { file, problem }));
}

/** A name used for itself, not as the name of a property or a declaration's label. */
function isUse(node) {
  const parent = node.parent;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node) return false;
  if ((ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent) || ts.isMethodDeclaration(parent)) && parent.name === node) return false;
  return !ts.isTypeReferenceNode(parent) && !ts.isBindingElement(parent) && !ts.isParameter(parent);
}

function checkText(node, at) {
  if (!ts.isStringLiteralLike(node) && !ts.isTemplateHead(node) && !ts.isTemplateMiddle(node) && !ts.isTemplateTail(node)) return;
  const { file, area, problem } = at;
  checkPath(node.text, at);
  // A class list kept in a variable reaches `className` too. A lone "fixed" is an ordinary word.
  if (area === "browser" && /(^|\s)fixed\s|\sfixed(\s|$)/.test(node.text) && /(^|\s)(inset|top|left|right|bottom|z)-/.test(node.text)) problem(file, "its class names may not place things over the page");
  if (area !== "server" || !SQL.test(node.text)) return;
  const why = /^\s*(PRAGMA|ATTACH|CREATE\s+(TRIGGER|VIEW|VIRTUAL|TEMP|TEMPORARY))\s/i.test(node.text) ? "this kind of statement is not allowed" : (refusedNames(node.text, at.rules) ?? wrongWrite(node.text, at.rules.prefix));
  if (why !== null) problem(file, `its SQL is refused: ${why}`);
}

/** A module only ever writes its own tables, whatever it may read. */
function wrongWrite(sql, prefix) {
  const statements = sql.replace(/--> statement-breakpoint/g, ";").replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, "").split(";");
  for (const statement of statements) {
    const written = /^\s*(?:WITH\b[\s\S]*\)\s*)?(?:(?:INSERT(?:\s+OR\s+\w+)?|REPLACE)\s+INTO|UPDATE(?:\s+OR\s+\w+)?|DELETE\s+FROM)\s+["`[]?(\w+)/i.exec(statement)?.[1]?.toLowerCase();
    if (written !== undefined && written !== "set" && !written.startsWith(prefix)) return `it may only write its own tables, not ${written}`;
  }
  return null;
}

/** `createElement("dialog")` makes what `<dialog>` does. */
function checkCall(node, { file, problem }) {
  const [first] = node.arguments;
  if (node.expression.getText().endsWith("createElement") && first && ts.isStringLiteralLike(first) && BANNED_ELEMENTS.has(first.text)) problem(file, `may not create a <${first.text}>`);
}

function visit(node, at) {
  const { file, area, problem } = at;
  if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node)) return;
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    const typeOnly = node.importClause?.isTypeOnly || node.isTypeOnly;
    if (node.moduleSpecifier && !typeOnly) checkImport(node.moduleSpecifier.text, at);
    return;
  }
  if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
    const [target] = node.arguments;
    if (target && ts.isStringLiteral(target)) checkImport(target.text, at);
    else problem(file, "may only import a file it names outright");
  }
  if (ts.isMetaProperty(node)) problem(file, "may not use import.meta");
  if (ts.isIdentifier(node) && BANNED[area].has(node.text) && isUse(node)) problem(file, `may not use ${node.text}`);
  const member = ts.isPropertyAccessExpression(node) ? node.name.text : ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) ? node.argumentExpression.text : null;
  const owner = member === null ? null : node.expression.getText();
  const page = (owner === "document" && BANNED_PAGE_MEMBERS.has(member)) || ((owner === "window" || owner === "document") && member === "fetch");
  if (member !== null && (page || BANNED_MEMBERS.has(member) || (area === "browser" && BANNED_BROWSER_MEMBERS.has(member)))) problem(file, `may not use .${member}`);
  const key = (ts.isPropertyAssignment(node) || ts.isMethodDeclaration(node) || ts.isShorthandPropertyAssignment(node)) && node.name.getText();
  if (area === "server" && key && Object.hasOwn(HOOKS, key) && !at.manifest.needs?.includes(HOOKS[key])) problem(file, `has ${key}, so its manifest must list "${HOOKS[key]}" in "needs"`);
  if (ts.isPropertyAssignment(node) && DECLARATIONS.has(node.name.getText())) problem(file, `"${node.name.getText()}" belongs in manifest.ts only`);
  if (ts.isJsxOpeningLikeElement(node) && BANNED_ELEMENTS.has(node.tagName.getText())) problem(file, `may not add a <${node.tagName.getText()}>: use the app's own parts`);
  if (ts.isJsxAttribute(node)) {
    const name = node.name.getText();
    if (TOP_LAYER.has(name)) problem(file, `may not use ${name}`);
    if (name === "className") checkClasses(node, at);
  }
  if (ts.isCallExpression(node)) checkCall(node, at);
  checkText(node, at);
  ts.forEachChild(node, (child) => visit(child, at));
}

const modulesDir = path.join(root, "modules");
const folders = readdirSync(modulesDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
const migrations = path.join(root, "drizzle/migrations");
const appTables = [
  "schema_migrations",
  ...readdirSync(migrations).filter((name) => name.endsWith(".sql")).flatMap((name) => createdTables(readFileSync(path.join(migrations, name), "utf8"))),
];
const tablesOf = new Map(folders.map((id) => [id, filesIn(path.join(modulesDir, id)).filter((file) => file.endsWith(".ts")).flatMap((file) => createdTables(readFileSync(path.join(modulesDir, id, file), "utf8")))]));

const problems = new Set();
/** Module id to what it needs, to catch a module that was taken out while another still needs it. */
const needed = new Map();
for (const id of folders) {
  const folder = path.join(modulesDir, id);
  const problem = (file, what) => void problems.add(`modules/${id}/${file}: ${what}`);
  const missing = ["manifest.ts", "server/index.ts", "ui/index.ts"].filter((file) => !existsSync(path.join(folder, file)));
  if (missing.length > 0) {
    problem(missing[0], "is missing: a module needs manifest.ts, server/index.ts and ui/index.ts");
    continue;
  }
  const manifest = readManifest(folder, id, problem);
  if (manifest === undefined) continue;
  if (id !== "_template") needed.set(manifest.id, manifest.requires ?? []);
  const prefix = `${manifest.id.replaceAll("-", "_")}_`;
  for (const table of tablesOf.get(id)) if (!table.startsWith(prefix) || appTables.includes(table)) problem("server", `creates the table ${table}; its tables must start with ${prefix}`);
  const rules = {
    prefix,
    protected: new Set([...appTables, ...[...tablesOf].filter(([other]) => other !== id).flatMap(([, tables]) => tables)]),
    mayReadShared: manifest.needs?.includes("library.read") === true,
  };
  for (const entry of ["server/index.ts", "ui/index.ts"]) {
    if (!readFileSync(path.join(folder, entry), "utf8").includes('from "../manifest"')) problem(entry, 'must take its manifest from "../manifest"');
  }
  for (const file of filesIn(folder)) {
    if (file.endsWith(".md")) continue;
    if (file === "ui/design.css" && manifest.uiSlots?.some((slot) => slot.slotId === "public.design")) {
      checkStyles(file, { folder, manifest, problem });
      continue;
    }
    if (!/\.tsx?$/.test(file)) {
      problem(file, "only TypeScript and Markdown files belong in a module");
      continue;
    }
    if (file === "manifest.ts") continue;
    const area = /^(ui|model)\//.test(file) ? "browser" : "server";
    visit(parse(path.join(folder, file)), { file, folder, area, manifest, rules, problem });
  }
}

for (const [id, requires] of needed) {
  const reaches = (from, seen) => (needed.get(from) ?? []).some((next) => next === id || (!seen.has(next) && reaches(next, seen.add(next))));
  for (const other of requires) if (!needed.has(other)) problems.add(`modules/${id}: needs the module "${other}", which is not in modules/`);
  if (reaches(id, new Set())) problems.add(`modules/${id}: needs itself, through the modules it requires`);
}

if (problems.size > 0) {
  console.error(`Module check failed:\n${[...problems].map((line) => `  ${line}`).join("\n")}\nSee modules/README.md.`);
  process.exit(1);
}
console.log(`Module check passed (${folders.length} folders).`);
