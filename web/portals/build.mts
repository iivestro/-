import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const __dirname = import.meta.dirname;
interface PortalBuild {
  html: string;
  sources: string[];
  outputs: string[];
  worker?: boolean;
}
const root = path.resolve(__dirname, "../..");
const options: ts.CompilerOptions = {
  strict: true,
  noUncheckedIndexedAccess: true,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  types: [],
  skipLibCheck: true,
  noEmitOnError: true,
  lib: ["lib.dom.d.ts", "lib.dom.iterable.d.ts", "lib.es2022.d.ts"],
};
const groups = fs.readdirSync(root).filter((name) => name.endsWith(".html"));
const jobs: PortalBuild[] = [];
for (const page of groups) {
  const html = fs.readFileSync(path.join(root, page), "utf8");
  const scripts = [
    ...html.matchAll(
      /<script\b[^>]* src="\.\/assets\/js\/((?:pages|admin|patient|medical-center|doctor)\/[^"?]+)"/g,
    ),
  ].map((m) => m[1]!);
  if (!scripts.length) continue;
  const sources = scripts.map((s) =>
    path.join(__dirname, s.replace(/\.js$/, ".ts")),
  );
  jobs.push({
    html,
    sources,
    outputs: scripts.map((s) => path.join(root, "assets/js", s)),
  });
}
for (const [name, dest, page] of [
  ["bell", "bell.js"],
  ["inbox", "inbox.js", "notifications.html"],
  ["nav", "visual/hader-role-nav.js"],
  ["offers", "visual/portal-offers.js"],
  ...["booking-read", "booking-write", "service-gateway"].map((name) => [
    name,
    "assets/js/api/" + name + ".js",
  ]),
  ["native-home", "assets/js/api/native-home.js"],
  ["baghdad-dates", "assets/js/api/baghdad-dates.js"],
  ["push", "push-worker.js"],
]) {
  jobs.push({
    html: page ? fs.readFileSync(path.join(root, page), "utf8") : "",
    sources: name === "inbox"
      ? [path.join(root, "src/shared/api/native-session.ts"), path.join(__dirname, "browser", name + ".ts")]
      : [path.join(__dirname, "browser", name + ".ts")],
    outputs: name === "inbox"
      ? [path.join(root, "assets/js/api/native-session.js"), path.join(root, dest!)]
      : [path.join(root, dest!)],
    worker: name === "push",
  });
}
const stage = path.join(root, "services/booking-api/native/stage_portals");
jobs.push({
  html: ["patients.html", "doctor.html"].map(name => fs.readFileSync(path.join(stage, name), "utf8")).join("\n"),
  sources: [path.join(__dirname, "browser/stage-bookings.ts")],
  outputs: [path.join(stage, "portals.js")],
});
// Every local script loaded by a production page must have a strict compilation job.

const pages = groups;
jobs.push({
  html: "",
  sources: [path.join(__dirname, "config", "production.ts")],
  outputs: [path.join(root, "assets/js/supabase-config.js")],
});
const stageSession = path.join(stage, "native-session.js");
const covered = new Set(jobs.flatMap((job) => job.outputs));
covered.add(stageSession);
if (process.argv.includes("--outputs")) {
  console.log(JSON.stringify([...covered].map(file => path.relative(root, file))));
  process.exit(0);
}
for (const file of pages) {
  const html = fs.readFileSync(path.join(root, file), "utf8");
  for (const [, attrs, body] of html.matchAll(
    /<script\b([^>]*)>([\s\S]*?)<\/script(?:[ \t\r\n\f/][^>]*)?>/gi,
  )) {
    const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(attrs!)?.[1];
    if (!src) {
      if (
        body!.trim() &&
        !/type=["']application\/(?:ld\+)?json["']/i.test(attrs!)
      )
        throw new Error("Inline script needs a TypeScript entry in " + file);
      continue;
    }
    const url = new URL(src, "https://portal.invalid/" + file);
    if (
      url.origin === "https://portal.invalid" &&
      !covered.has(path.join(root, url.pathname))
    )
      throw new Error("Missing TypeScript entry for " + file + " -> " + src);
  }
}
for (const { html, sources, outputs, worker } of jobs) {
  const ids = [...html.matchAll(/<([\w-]+)\b[^<>]*?\sid="([^"]+)"/gi)].map(
    (m) => [m[2]!, m[1]!.toLowerCase()],
  );
  for (const source of sources) {
    const code = fs.readFileSync(source, "utf8");
    const syntax = ts.createSourceFile(source, code, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node): void => {
      const member = ts.isPropertyAccessExpression(node) ? node.name.text :
        ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression)
          ? node.argumentExpression.text : undefined;
      if (member === "innerHTML") {
        const line = syntax.getLineAndCharacterOfPosition(node.getStart(syntax)).line + 1;
        throw new Error(`Unsafe HTML rendering API: ${path.relative(root, source)}:${line}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(syntax);
    for (const m of code.matchAll(
      /<([a-z0-9]+)\b[^<>]*?\sid="([a-zA-Z][\w-]*)"/gi,
    ))
      ids.push([m[2]!, m[1]!.toLowerCase()]);
    for (const m of code.matchAll(
      /haderNode\("([a-z0-9]+)",\s*\{[^{}\n]*?"id":\s*"([\w-]+)"/g,
    )) {
      ids.push([m[2]!, m[1]!]);
    }
    for (const m of code.matchAll(
      /(?:const|let) (\w+)\s*=\s*document\.createElement\("([a-z0-9]+)"\);\s*\1\.id\s*=\s*"([\w-]+)"/g,
    ))
      ids.push([m[3]!, m[2]!]);
  }
  const virtual = path.join(__dirname, "page-elements.d.ts");
  const map = Object.entries(Object.fromEntries(ids))
    .map(
      ([id, tag]) =>
        JSON.stringify(id) +
        ": HTMLElementTagNameMap[" +
        JSON.stringify(tag) +
        "];",
    )
    .join("\n");
  const dom =
    "interface PageElements {\n" +
    map +
    "\n}\ninterface Document {getElementById<K extends keyof PageElements>(id: K): PageElements[K]}";
  const settings = worker
    ? { ...options, lib: ["lib.webworker.d.ts", "lib.es2022.d.ts"] }
    : options;
  const host = ts.createCompilerHost(settings);
  const canonicalPath = (file: string): string => {
    const normalized = path.resolve(file).replace(/\\/g, "/");
    return ts.sys.useCaseSensitiveFileNames
      ? normalized
      : normalized.toLowerCase();
  };
  const virtualPath = canonicalPath(virtual);
  const isVirtual = (file: string): boolean =>
    canonicalPath(file) === virtualPath;
  const original = host.readFile.bind(host);
  const originalExists = host.fileExists.bind(host);
  host.readFile = (file) => isVirtual(file) ? dom : original(file);
  host.fileExists = (file) => isVirtual(file) || originalExists(file);
  const shared = path.join(__dirname, "shared.ts");
  const controls = path.join(__dirname, "browser/control-bindings.ts");
  const hasControls = sources.some(source => source.endsWith("-actions.ts"));
  const normalizedSources = sources.map(source => source.replace(/\\/g, "/"));
  const program = ts.createProgram(
    worker
      ? sources
      : [
          shared,
          ...(hasControls ? [controls] : []),
          ...sources,
          ...(html.includes("./assets/js/api/baghdad-dates.js")
            ? [path.join(__dirname, "browser/baghdad-dates.ts")]
            : []),
          ...(normalizedSources.some((source) => /\/(visit-services|emergency|home-services|home-provider|home-admin|representatives?|admin-representatives)-inline-01\.ts$/.test(source) || /\/browser\/(offers|native-home|stage-bookings)\.ts$/.test(source))
            ? [path.join(root, "src/shared/api/native-session.ts")]
            : []),
          ...(normalizedSources.some((source) => /\/home-(services|provider)-inline-01\.ts$/.test(source))
            ? [path.join(__dirname, "browser/native-home.ts")]
            : []),
          path.join(__dirname, "browser.d.ts"),
          ...(outputs[0]!.replace(/\\/g, "/").includes("/js/api/")
            ? []
            : [path.join(__dirname, "gateway-globals.d.ts")]),
          virtual,
        ],
    settings,
    host,
  );
  const issues = ts.getPreEmitDiagnostics(program);
  if (issues.length) {
    process.stderr.write(
      ts.formatDiagnostics(issues, {
        getCurrentDirectory: () => root,
        getCanonicalFileName: (s) => s,
        getNewLine: () => "\n",
      }),
    );
    process.exitCode = 1;
    continue;
  }
  let helpers = "";
  if (!worker)
    program.emit(
      program.getSourceFile(shared),
      (_file, code) => (helpers = code),
    );
  let controlHelpers = "";
  if (hasControls)
    program.emit(program.getSourceFile(controls), (_file, code) => (controlHelpers = code));
  for (const [index, source] of sources.entries()) {
    const dest = outputs[index]!;
    program.emit(program.getSourceFile(source), (_file, code) => {
      if (source.endsWith("-actions.ts")) code = controlHelpers + code.replace(/^"use strict";\n/, "");
      if (
        index === 0 &&
            sources.some((file) =>
              /\b(?:portalErrorMessage|haderNode|haderButton|haderPhoto|haderStat|haderDetail)\s*\(/.test(fs.readFileSync(file, "utf8")),
            )
      )
        code = helpers + code.replace(/^"use strict";\n/, "");
      if (process.argv.includes("--write")) {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, code);
      }
      else if (fs.readFileSync(dest, "utf8") !== code) {
        console.error("Rebuild " + dest);
        process.exitCode = 1;
      }
    });
  }
}

if (!process.exitCode) {
  const browserSession = path.join(root, "assets/js/api/native-session.js");
  if (process.argv.includes("--write")) {
    fs.copyFileSync(browserSession, stageSession);
  } else if (!fs.readFileSync(browserSession).equals(fs.readFileSync(stageSession))) {
    console.error("Rebuild stage native-session.js");
    process.exitCode = 1;
  }
}
