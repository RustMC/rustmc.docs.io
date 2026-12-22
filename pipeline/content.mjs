#!/usr/bin/env node
/*
 * Collects everything the pages say about RustMC from the RustMC repository.
 *
 * Why: the site must never drift from the project. Docs, the plan, the
 * benchmark numbers and the list of changes are read from one branch.
 *
 *   node pipeline/content.mjs PATH_TO_RUSTMC [REF]      REF defaults to origin/main
 *
 * Writes site/src/content/docs/ and site/src/data/*.json, nothing else.
 * The newest release and the sponsors come from release.mjs and sponsors.py.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const [repo, ref = "origin/main"] = process.argv.slice(2);
if (!repo) throw new Error("usage: content.mjs PATH_TO_RUSTMC [REF]");
const GITHUB = "https://github.com/RustMC/RustMC";
const git = (...args) => execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 1 << 28 });
const read = (path) => git("show", `${ref}:${path}`);

const GROUPS = [
  ["Play and run a server", [
    ["stage", "Where RustMC is now", "docs/STAGE.md", "What works, what does not, and what comes next."],
    ["quick-start", "Quick start", "docs/QUICK_START.md", "Start a server with one command, also in Pterodactyl."],
    ["server", "Settings", "docs/SERVER.md", "Every setting, where the world is and who may do what."],
    ["configuration", "Example configuration", "config/rustmc.example.toml", "Every configuration key, from the example file."],
    ["commands", "Commands", "docs/COMMANDS.md", "What can be typed, and who may use it."],
    ["changelog", "Changelog", "CHANGELOG.md", "What changed in each release."],
  ]],
  ["How good is it?", [
    ["parity", "Vanilla parity", "docs/PARITY.md", "How close each feature is to the official server, with numbers."],
    ["compatibility", "Compatibility", "docs/COMPATIBILITY.md", "Supported editions and versions, with evidence."],
    ["benchmarks", "Benchmarks", "docs/BENCHMARKS.md", "Measured speed and memory, with method and hardware."],
  ]],
  ["Work on the code", [
    ["contributing", "Contributing", "CONTRIBUTING.md", "How to help, set up and send a change."],
    ["code-of-conduct", "Code of conduct", "CODE_OF_CONDUCT.md", "How people treat each other here."],
    ["security", "Security", "SECURITY.md", "How to report a problem privately."],
    ["development", "Development", "docs/DEVELOPMENT.md", "Build, test and run everything."],
    ["testing", "Testing", "docs/TESTING.md", "What has to be tested, and how."],
    ["architecture", "Architecture", "docs/ARCHITECTURE.md", "How the server is meant to fit together."],
    ["provenance", "Sources", "docs/PROVENANCE.md", "Where every fact and dependency comes from."],
  ]],
  ["Decisions", "docs/decisions"],
  ["Research", "docs/research"],
];

const files = new Set(git("ls-tree", "-r", "--name-only", ref).trim().split("\n"));
/** The first real sentence of a text, for lists of docs and for search engines. */
const firstParagraph = (text) => {
  for (const block of text.replace(/^# .*\n+/, "").split("\n\n")) {
    // How far a decision is and its date come first in many files, but do not say what it is about.
    const line = block.replace(/^#+ .*\n?/, "").split(/\s+/).join(" ").replace(/^(Status: .*?\(\d+ \w+ \d{4}\)\.|Status: \*\*.*?\*\*.*|Date: .*?\.) ?/, "").trim();
    if (!line || /^(#|\||-|\*|```|<|>)/.test(line)) continue;
    const plain = line.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "");
    return plain.length > 150 ? plain.slice(0, 150).replace(/ \S*$/, "") + "…" : plain;
  }
  return "";
};
/** Without the date and without dots: the address the page always had. */
const slugOf = (source) => posix.basename(source, ".md").toLowerCase().replace(/^\d{4}-\d{2}-\d{2}-/, "").replaceAll(".", "-");
const docs = GROUPS.flatMap(([group, pages]) =>
  typeof pages === "string"
    ? [...files].filter((f) => f.startsWith(pages + "/") && f.endsWith(".md")).sort().map((source) => {
        const text = read(source);
        const title = /^# (.+)/.exec(text)?.[1].trim() ?? source;
        // A decision is best described by what was decided; its first part tells of the time before.
        const told = /^## Decision\n([\s\S]+)/m.exec(text)?.[1] ?? text;
        return { group, slug: slugOf(source), title, source, description: firstParagraph(told) || title };
      })
    : pages.map(([slug, title, source, description]) => ({ group, slug, title, source, description })));
const bySource = new Map(docs.map((d) => [d.source, d.slug]));
if (new Set(docs.map((d) => d.slug)).size !== docs.length) throw new Error("two docs pages share a name");

/** Points links between docs at the site, and all others at GitHub. */
const relink = (text, source, up = "../") =>
  text.replace(/\]\((?!https?:\/\/|mailto:|#)([^)\s#]+)(#[^)\s]*)?\)/g, (_, target, anchor = "") => {
    const path = posix.normalize(posix.join(posix.dirname(source), target)).replace(/\/$/, "");
    return bySource.has(path) ? `](${up}${bySource.get(path)}/${anchor})` : `](${GITHUB}/blob/main/${path}${anchor})`;
  });

const docsOut = join(root, "site/src/content/docs");
rmSync(docsOut, { recursive: true, force: true });
mkdirSync(docsOut, { recursive: true });
docs.forEach((doc, order) => {
  const text = read(doc.source);
  const body = doc.source.endsWith(".toml")
    ? `The annotated example configuration, \`${doc.source}\`, as it is in the repository. Commented lines show optional keys and their defaults.\n\n\`\`\`toml\n${text.trimEnd()}\n\`\`\`\n`
    : relink(text.replace(/<!--[\s\S]*?-->/g, "").replace(/^# .*\n+/, ""), doc.source);
  const head = Object.entries({ title: doc.title, description: doc.description, order, source: doc.source, group: doc.group, changed: git("log", "-1", "--format=%cs", ref, "--", doc.source).trim() })
    .map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join("\n");
  writeFileSync(join(docsOut, `${doc.slug}.md`), `---\n${head}\n---\n\n${body}`);
});

/* The plan and the checklist, from docs/STAGE.md. */
const stage = read("docs/STAGE.md");
const plain = (s) => s.replaceAll("*", "").trim();
const steps = [...stage.matchAll(/^\| (\d+) \| (.+?) \| (.+?) \|$/gm)].map(([, number, name, state]) => {
  const note = plain(state);
  return { number: +number, name, note, state: note.startsWith("Done") ? "done" : /^(In progress|Started|Next|Now)/.test(note) ? "doing" : "planned" };
});
const areas = [...stage.matchAll(/^## (.+?)\n([\s\S]*?)(?=^## |$(?![\s\S]))/gm)].map(([, title, body]) => ({
  title: title.trim(),
  items: [...body.matchAll(/^- \[([ x])\] (.+?)(?=\n- |\n\n|\n*$(?![\s\S]))/gms)].map(([, mark, line]) => ({
    works: mark === "x", text: relink(line.split(/\s+/).join(" ").trim(), "docs/STAGE.md", "docs/"),
  })),
})).filter((a) => a.items.length);
if (!steps.length || !areas.length) throw new Error("docs/STAGE.md changed its form");
const stageLine = /^\*\*Stage: (.+?)\*\*\s+([\s\S]+?)\n\n/m.exec(stage);

/* Measured loading times: RustMC and the official server only. */
const bench = read("docs/BENCHMARKS.md");
const row = (header, name) => {
  const table = bench.slice(bench.indexOf(header));
  const names = table.split("\n")[0].split("|").slice(2, -1).map((c) => c.trim());
  const line = table.split("\n").find((l) => l.startsWith(`| ${name}`));
  if (bench.indexOf(header) < 0 || !line) throw new Error(`docs/BENCHMARKS.md has no ${name} row under ${header}`);
  return Object.fromEntries(line.split("|").slice(2, -1).map((c, i) => [names[i], c.trim()]));
};
const loading = {
  many: { threads: 18, rustmc: row("| Server | Full view", "RustMC"), official: row("| Server | Full view", "Official") },
  few: { threads: 4, rustmc: row("| With 4 threads |", "RustMC"), official: row("| With 4 threads |", "Official") },
};

/* One entry per commit, newest first. */
const areaOf = (paths) => {
  const count = {};
  for (const p of paths) {
    const area = p.startsWith("crates/rustmc-server/") ? "server" : p.startsWith("crates/rustmc-tools/") ? "tools"
      : p.startsWith("docs/") || /^[A-Z_]+\.md$/.test(p) ? "docs" : p.startsWith(".github/") ? "checks" : "other";
    count[area] = (count[area] ?? 0) + 1;
  }
  return Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "other";
};
const updates = git("log", ref, "--no-merges", "--name-only", "--format=%x1e%H%x1f%cI%x1f%s%x1f").split("\x1e").slice(1).map((entry) => {
  const [hash, date, subject, paths] = entry.split("\x1f");
  return { h: hash.slice(0, 9), d: date.slice(0, 10), s: subject.replace(/^🤖\s*/u, ""), a: areaOf(paths.trim().split("\n").filter(Boolean)) };
});

const data = join(root, "site/src/data");
mkdirSync(data, { recursive: true });
const save = (name, value) => writeFileSync(join(data, name), JSON.stringify(value, null, 1) + "\n");
save("status.json", {
  stage: stageLine?.[1].replace(/\.$/, ""), stageText: stageLine?.[2].split(/\s+/).join(" "),
  version: /^Version (\S+)/m.exec(stage)?.[1], updated: /Last updated (.+?)\./.exec(stage)?.[1],
  steps, areas, loading,
  commit: git("rev-parse", "--short=9", ref).trim(), commits: updates.length,
});
save("updates.json", updates);
console.log(`${docs.length} docs, ${steps.length} steps, ${areas.length} areas (${areas.map((a) => a.items.length)}), ${updates.length} updates`);
