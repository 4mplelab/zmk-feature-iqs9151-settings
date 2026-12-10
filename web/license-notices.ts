// Third-party licence notices for the built site: every npm package that ends
// up in the bundle, with its licence and notice files, written as
// licenses.txt next to index.html. MIT, ISC, Apache-2.0 and the like ask for
// their notices to go with every copy, and the minified bundle drops the
// comments that carried them. The dev server answers licenses.txt too, from
// the packages the app depends on (it has no bundle to look at). (The same as
// 4mple Keeb Studio's build.)
import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { dirname, join, sep } from "node:path";
import type { Plugin } from "vite";

const NOTICE_FILE = /^(licen[cs]e|copying|notice)/i;

type Pkg = {
  name: string;
  version: string;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  peerDependenciesMeta?: Record<string, { optional?: boolean }>;
  license?: string;
  homepage?: string;
  author?: string | { name?: string };
};
const authorOf = (pkg: Pkg) =>
  typeof pkg.author === "string" ? pkg.author : pkg.author?.name;

/** The package folder a bundled file is in, or null. */
function packageDir(file: string): string | null {
  const parts = file.split(sep);
  const i = parts.lastIndexOf("node_modules");
  if (i < 0 || i + 1 >= parts.length) return null;
  const n = parts[i + 1].startsWith("@") ? 3 : 2;
  return parts.slice(0, i + n).join(sep);
}

/** The text of licenses.txt for these package folders. */
function noticesOf(dirs: Set<string>, extra: string[]): string {
  const packages = new Map<string, { pkg: Pkg; texts: string[] }>();
  for (const dir of dirs) {
    const pkg = JSON.parse(
      readFileSync(join(dir, "package.json"), "utf8")
    ) as Pkg;
    const key = `${pkg.name}@${pkg.version}`;
    if (packages.has(key)) continue;
    const files = readdirSync(dir)
      .filter((f) => NOTICE_FILE.test(f) && statSync(join(dir, f)).isFile())
      .sort();
    packages.set(key, {
      pkg,
      texts: files.map((f) => readFileSync(join(dir, f), "utf8").trim()),
    });
  }
  const sections = [...packages.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, { pkg, texts }]) =>
      [
        `${key} ${/^\(/.test(pkg.license ?? "") ? pkg.license : `(${pkg.license ?? "see below"})`}${pkg.homepage ? `\n${pkg.homepage}` : ""}`,
        texts.length
          ? texts.join("\n\n")
          : `${pkg.license ?? "Unknown"} licence${authorOf(pkg) ? `, by ${authorOf(pkg)}` : ""} (the package has no licence file).`,
      ].join("\n\n")
    );
  const rule = "\n\n" + "-".repeat(78) + "\n\n";
  return (
    [
      "Third-party software in this site, and their licences.",
      ...sections,
      ...extra,
    ].join(rule) + "\n"
  );
}

/** Where Node finds a package from a folder: the nearest node_modules/<name>. */
function resolveFrom(from: string, name: string): string | null {
  for (let d = from; ; d = dirname(d)) {
    const dir = join(d, "node_modules", name);
    if (existsSync(join(dir, "package.json"))) return dir;
    if (dirname(d) === d) return null;
  }
}

/** The npm packages the app needs at run time, with theirs, all the way down. */
function dependencyDirs(root: string): Set<string> {
  const dirs = new Set<string>();
  const seen = new Set<string>();
  const visit = (dir: string, own: boolean) => {
    const real = realpathSync(dir);
    if (seen.has(real)) return;
    seen.add(real);
    if (!own) dirs.add(dir);
    const pkg = JSON.parse(
      readFileSync(join(dir, "package.json"), "utf8")
    ) as Pkg;
    // Optional peers are not part of the app; type definitions never reach it.
    const peers = Object.keys(pkg.peerDependencies ?? {}).filter(
      (name) => !pkg.peerDependenciesMeta?.[name]?.optional
    );
    for (const name of [...Object.keys(pkg.dependencies ?? {}), ...peers])
      if (!name.startsWith("@types/")) {
        const found = resolveFrom(real, name) ?? resolveFrom(root, name);
        if (found) visit(found, false);
      }
  };
  visit(root, true);
  return dirs;
}

/** extra: more text to add at the end (this module's own licence). */
export function licenseNotices(extra: () => string[] = () => []): Plugin {
  let base = "/";
  return {
    name: "license-notices",
    configResolved(config) {
      base = config.base;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split("?")[0] !== `${base}licenses.txt`) return next();
        res.setHeader("Content-Type", "text/plain; charset=utf-8");
        res.end(noticesOf(dependencyDirs(process.cwd()), extra()));
      });
    },
    generateBundle(_, bundle) {
      const dirs = new Set<string>();
      for (const chunk of Object.values(bundle))
        if (chunk.type === "chunk")
          for (const id of chunk.moduleIds) {
            const dir = packageDir(id.replace(/^\0/, "").split("?")[0]);
            if (dir) dirs.add(dir);
          }
      this.emitFile({
        type: "asset",
        fileName: "licenses.txt",
        source: noticesOf(dirs, extra()),
      });
    },
  };
}
