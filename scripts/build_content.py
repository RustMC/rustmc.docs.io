"""Generate the site's documentation, status and updates from a RustMC checkout.

Why: every page about RustMC must come from the RustMC repository itself, so
the site never drifts from the project. Run before `zola build`:

    python3 scripts/build_content.py <path-to-RustMC-checkout>

Done: docs pages with their internal links rewritten, the configuration page
from the example config, the stage and the Progress page's checklist from
docs/STAGE.md (states and in-progress markers as documented at the top of that
file; a line that breaks the format stops the build), one update per commit
reachable from the checked-out branch, newest first. Not done: nothing known.

Writes only generated, git-ignored files: content/docs/, content/updates/,
data/generated/ and static/generated/.
"""

import json
import re
import shutil
import subprocess
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REPOSITORY = "https://github.com/RustMC/RustMC"
DOCS_OUT = ROOT / "content" / "docs"
UPDATES_OUT = ROOT / "content" / "updates"
# Served compact commit list for searching all updates in the browser.
SEARCH_OUT = ROOT / "static" / "generated" / "updates.json"
# Commits per Updates page: short enough to scan, few enough pages to page through.
UPDATES_PER_PAGE = 50
DATA_OUT = ROOT / "data" / "generated"

# How to run the playable server.
SERVER_GUIDE = "docs/SERVER.md"
# Docs groups in menu order, each with the pages it lists explicitly:
# (slug, title, source path in RustMC, short description).
GROUPS = [
    ("Play and run a server", [
        ("stage", "Where RustMC is now", "docs/STAGE.md",
         "What works, what does not, and what comes next."),
        ("quick-start", "Quick start", "docs/QUICK_START.md",
         "Start a server with one command, also in Pterodactyl."),
        ("server", "Settings", SERVER_GUIDE,
         "Every setting, where the world is and who may do what."),
        ("configuration", "Example configuration", "config/rustmc.example.toml",
         "Every configuration key, from the example file."),
        ("commands", "Commands", "docs/COMMANDS.md",
         "What can be typed, and who may use it."),
        ("changelog", "Changelog", "CHANGELOG.md", "What changed in each release."),
    ]),
    ("How good is it?", [
        ("parity", "Vanilla parity", "docs/PARITY.md",
         "How close each feature is to the official server, with numbers."),
        ("compatibility", "Compatibility", "docs/COMPATIBILITY.md",
         "Supported editions and versions, with evidence."),
        ("benchmarks", "Benchmarks", "docs/BENCHMARKS.md",
         "Measured speed and memory, with method and hardware."),
    ]),
    ("Work on the code", [
        ("contributing", "Contributing", "CONTRIBUTING.md",
         "How to help, set up and send a change."),
        ("code-of-conduct", "Code of conduct", "CODE_OF_CONDUCT.md",
         "How people treat each other here."),
        ("security", "Security", "SECURITY.md", "How to report a problem privately."),
        ("development", "Development", "docs/DEVELOPMENT.md",
         "Build, test and run everything."),
        ("testing", "Testing", "docs/TESTING.md", "What has to be tested, and how."),
        ("architecture", "Architecture", "docs/ARCHITECTURE.md",
         "How the server is meant to fit together."),
        ("provenance", "Sources", "docs/PROVENANCE.md",
         "Where every fact and dependency comes from."),
    ]),
    ("Decisions", "docs/decisions"),
    ("Research", "docs/research"),
]
# Longest description shown on a docs card.
DESCRIPTION_CHARS = 160


def first_paragraph(text):
    """The first prose paragraph after the title, shortened for a card."""
    for block in re.sub(r"\A# [^\n]*\n+", "", text).split("\n\n"):
        block = " ".join(block.split())
        if block and not block.startswith(("#", "|", "-", "*", "```", "<", ">")):
            plain = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", block).replace("`", "")
            if len(plain) > DESCRIPTION_CHARS:
                plain = plain[:DESCRIPTION_CHARS].rsplit(" ", 1)[0] + "…"
            return plain
    return ""


def collect_docs(checkout):
    """Every docs page as (group, slug, title, source, description)."""
    docs = []
    for group, pages in GROUPS:
        if isinstance(pages, str):
            folder = checkout / pages
            if not folder.is_dir():
                fail(f"{pages} is missing from the RustMC checkout")
            for path in sorted(folder.glob("*.md")):
                text = path.read_text(encoding="utf-8")
                heading = re.match(r"# (.+)", text)
                title = heading.group(1).strip() if heading else path.stem
                source = f"{pages}/{path.name}"
                docs.append((group, path.stem.lower(), title, source, first_paragraph(text)))
        else:
            docs.extend(
                (group, *page) for page in pages
            )
    config = tomllib.loads((ROOT / "config.toml").read_text(encoding="utf-8"))
    menu = {entry["name"] for entry in config["extra"]["doc_groups"]}
    if unlisted := {doc[0] for doc in docs} ^ menu:
        fail(f"docs groups here and in config.toml differ: {sorted(unlisted)}")
    slugs = [slug for _, slug, _, _, _ in docs]
    duplicates = {slug for slug in slugs if slugs.count(slug) > 1}
    if duplicates:
        fail(f"duplicate docs slugs: {sorted(duplicates)}")
    return docs


# Markdown link target: ](path#anchor) where path is relative.
LINK = re.compile(r"\]\((?!https?://|mailto:|#)([^)\s#]+)(#[^)\s]*)?\)")
# A row of the table of steps: number, name and state.
STEP = re.compile(r"^\| (\d+) \| (.+?) \| (.+?) \|$", re.M)
SECTION = re.compile(r"^## (.+?)\n(.*?)(?=^## |\Z)", re.M | re.S)
# A checklist line of docs/STAGE.md, ticked or not, until the next line, a
# blank line or the end of the section.
ITEM = re.compile(r"^- \[([ x])\] (.+?)(?=^- |^$|\Z)", re.M | re.S)
# The marker at the end of an unticked line, as documented at the top of
# docs/STAGE.md: "(in progress)", "(in progress: #196, branch; result)" or
# "(not started)".
MARKER = re.compile(r"\s*\((in progress|not started)(?::\s*([^;)]*?))?(?:;\s*([^)]+?))?\)$")
# A pull request or a branch of RustMC/RustMC named in a marker.
PULL = re.compile(r"#(\d+)")
BRANCH = re.compile(r"[A-Za-z0-9][\w./-]*")
COMMENT = re.compile(r"<!--.*?-->", re.S)
# Paths whose first segment names the area of the project a commit touched.
AREAS = [
    ("crates/rustmc-server/", "server"),
    ("crates/rustmc-tools/", "tools"),
    ("docs/", "documentation"),
    (".github/", "continuous integration"),
    ("config/", "configuration"),
]


def fail(message):
    sys.exit(f"build_content: {message}")


def git(checkout, *args):
    result = subprocess.run(
        ["git", "-C", str(checkout), *args],
        capture_output=True, text=True, check=False,
    )
    if result.returncode != 0:
        fail(f"git {' '.join(args)} failed: {result.stderr.strip()}")
    return result.stdout


PAGES = {}


def rewrite_links(text, source):
    """Points links at the matching site page, or at the file on GitHub."""
    pages = PAGES
    base = Path(source).parent

    def replace(match):
        target, anchor = match.group(1), match.group(2) or ""
        resolved = (base / target).as_posix()
        parts = []
        for part in resolved.split("/"):
            if part == "..":
                if parts:
                    parts.pop()
            elif part not in ("", "."):
                parts.append(part)
        resolved = "/".join(parts)
        if resolved in pages:
            return f"](@/docs/{pages[resolved]}.md{anchor})"
        return f"]({REPOSITORY}/blob/main/{resolved}{anchor})"

    return LINK.sub(replace, text)


def front_matter(title, weight, description, source, group):
    return (
        "+++\n"
        f"title = {json.dumps(title)}\n"
        f"description = {json.dumps(description)}\n"
        f"weight = {weight}\n"
        "[extra]\n"
        f"source = {json.dumps(source)}\n"
        f"group = {json.dumps(group)}\n"
        "+++\n\n"
    )


def docs_pages(checkout, docs):
    if DOCS_OUT.exists():
        shutil.rmtree(DOCS_OUT)
    DOCS_OUT.mkdir(parents=True)
    (DOCS_OUT / "_index.md").write_text(
        '+++\ntitle = "Documentation"\nsort_by = "weight"\ntemplate = "docs.html"\n'
        'page_template = "doc.html"\n+++\n',
        encoding="utf-8",
    )
    for weight, (group, slug, title, source, description) in enumerate(docs, start=1):
        path = checkout / source
        if not path.is_file():
            fail(f"{source} is missing from the RustMC checkout")
        text = path.read_text(encoding="utf-8")
        if source.endswith(".toml"):
            body = (
                f"The annotated example configuration, `{source}`, as it is in the "
                "repository. Commented lines show optional keys and their defaults.\n\n"
                f"```toml\n{text.rstrip()}\n```\n"
            )
        else:
            # The page title comes from front matter; drop the file's own H1.
            body = re.sub(r"\A# [^\n]*\n+", "", text)
            # Comments are notes for editors, such as the format notes of STAGE.md.
            body = link_markers(rewrite_links(COMMENT.sub("", body), source))
        (DOCS_OUT / f"{slug}.md").write_text(
            front_matter(title, weight, description, source, group) + body, encoding="utf-8"
        )


def steps(text):
    """The plan's steps in order, each done, next or planned."""
    found = []
    for number, name, state in STEP.findall(text):
        plain = state.replace("*", "")
        kind = (
            "done" if plain.startswith("Done")
            else "next" if plain in ("Next", "Now") or plain.startswith(("In progress", "Started"))
            else "planned"
        )
        found.append({"number": int(number), "name": name, "state": kind, "note": plain})
    if not found:
        fail("docs/STAGE.md has no table of steps")
    return found


def refs(names, line):
    """Links for the pull requests and branches a marker names."""
    found = []
    for name in (part.strip() for part in names.split(",") if part.strip()):
        if pull := PULL.fullmatch(name):
            found.append({"label": name, "url": f"{REPOSITORY}/pull/{pull.group(1)}",
                          "kind": "Pull request"})
        elif BRANCH.fullmatch(name):
            found.append({"label": name, "url": f"{REPOSITORY}/tree/{name}", "kind": "Branch"})
        else:
            fail(f"docs/STAGE.md: {name!r} is neither #number nor a branch in: {line}")
    return found


def item(ticked, line, source):
    """One checklist line: its state, text, note, result and links."""
    state, links, result = ("works" if ticked else "planned"), [], ""
    if marker := MARKER.search(line):
        if ticked:
            fail(f"docs/STAGE.md: a ticked line has a marker: {line}")
        line = line[:marker.start()]
        if marker.group(1) == "in progress":
            state = "progress"
            links = refs(marker.group(2) or "", line)
            result = (marker.group(3) or "").strip()
        elif marker.group(2) or marker.group(3):
            fail(f"docs/STAGE.md: \"(not started)\" takes nothing after it: {line}")
        else:
            state = "not_started"
    elif re.search(r"\((in progress|not started)\b", line):
        fail(f"docs/STAGE.md: a marker must end the line and follow the documented form: {line}")
    text, _, note = line.partition(": ")
    return {
        "state": state,
        "text": rewrite_links(text.strip(), source),
        "note": rewrite_links(note.strip(), source),
        "result": result,
        "links": links,
    }


def areas(text, source):
    """Every section of docs/STAGE.md with all its checklist lines."""
    found = []
    for name, body in SECTION.findall(text):
        items = [item(mark == "x", " ".join(line.split()), source)
                 for mark, line in ITEM.findall(body)]
        if items:
            found.append({
                "title": name.strip(),
                "slug": re.sub(r"[^a-z0-9]+", "-", name.strip().lower()).strip("-"),
                "works": sum(entry["state"] == "works" for entry in items),
                "items": items,
            })
    if not found:
        fail("docs/STAGE.md has no checklist sections")
    return found


def stage(text):
    """The stage in a few words, and the sentence after it."""
    found = re.search(r"^\*\*Stage: (.+?)\*\*\s+(.+?)\n\n", text, re.M | re.S)
    if not found:
        fail("docs/STAGE.md has no **Stage: ...** line")
    release = re.search(r"^Version (.+?)\.\s+Last updated", text, re.M)
    return {
        "label": found.group(1).rstrip("."),
        "text": " ".join(found.group(2).split()),
        "release": release.group(1) if release else "",
    }


def link_markers(body):
    """Links the pull requests named in in-progress markers of a docs page."""
    def replace(match):
        return PULL.sub(lambda pull: f"[{pull.group(0)}]({REPOSITORY}/pull/{pull.group(1)})",
                        match.group(0))
    return re.sub(r"\(in progress: [^;)]*", replace, body)


def works(section):
    """The ticked lines of a section."""
    return [" ".join(line.split()) for line in re.findall(
        r"^- \[x\] (.+?)(?=^- |\Z)", section, re.S | re.M)]


# Servers shown in the home page's loading comparison: RustMC and the Java
# baselines (Mojang's official server, Paper, Purpur and Folia).
LOADING_SERVERS = re.compile(r"^(rustmc|official|mojang|vanilla|paper|purpur|folia)\b", re.I)


def parse_loading_table(text, first_col):
    """A server-comparison table whose first column is `first_col`, filtered to
    RustMC and the allowed Java baselines."""
    pattern = rf"^\| {re.escape(first_col)} \|(.+)\n\|[-: |]+\|\n((?:\|.+\n?)+)"
    table = re.search(pattern, text, re.M)
    if not table:
        return {"columns": [], "rows": []}
    rows = []
    for line in table.group(2).splitlines():
        name, *cells = [cell.strip() for cell in line.strip().strip("|").split("|")]
        if not LOADING_SERVERS.search(name):
            continue
        seconds = re.search(r"[\d.]+", cells[0])
        if seconds:
            rows.append({"name": name, "seconds": float(seconds.group()), "cells": cells})
    slowest = max((row["seconds"] for row in rows), default=1)
    for row in rows:
        row["share"] = max(1, round(100 * row["seconds"] / slowest))
    return {
        "columns": [cell.strip() for cell in table.group(1).strip().strip("|").split("|")],
        "rows": rows,
    }


def number_of(cell):
    found = re.findall(r"[\d,]+(?:\.\d+)?", cell)
    return float(found[-1].replace(",", "")) if found else 0.0


def loading(checkout):
    """The 18-thread loading comparison table from docs/BENCHMARKS.md."""
    text = (checkout / "docs" / "BENCHMARKS.md").read_text(encoding="utf-8")
    return parse_loading_table(text, "Server")


def benchmarks(checkout):
    """Measured tables from docs/BENCHMARKS.md for the home page."""
    text = (checkout / "docs" / "BENCHMARKS.md").read_text(encoding="utf-8")
    load_18 = parse_loading_table(text, "Server")
    load_4 = parse_loading_table(text, "With 4 threads")

    highlights = []
    ours = next((r for r in load_18["rows"] if r["name"].lower().startswith("rustmc")), None)
    official = next((r for r in load_18["rows"] if r["name"].lower().startswith("official")), None)
    if ours and official:
        cols = load_18["columns"]
        for label, col in [
            ("Full view loaded", "Full view"),
            ("Ready to join", "Ready after"),
            ("Peak memory", "Peak memory"),
            ("CPU when idle", "CPU when idle"),
        ]:
            if col in cols:
                idx = cols.index(col)
                a, b = ours["cells"][idx], official["cells"][idx]
                na, nb = number_of(a), number_of(b)
                share = max(2, round(100 * na / nb)) if nb > 0 else 100
                highlights.append({
                    "label": label,
                    "ours": a,
                    "official": b,
                    "share": min(100, share),
                })

    engine_tables = re.findall(
        r"^\| Workers \| Chunks \| Chunks per second \|\n\|[-: |]+\|\n((?:\|.+\n?)+)",
        text, re.M,
    )
    engine_profiles = []
    labels = [
        ("Low-power (turbo off, max 2.6 GHz)", "Sustained profile"),
        ("Performance burst (turbo on)", "Short burst under 1 s"),
    ]
    for idx, body in enumerate(engine_tables[:2]):
        rows = []
        for line in body.splitlines():
            parts = [c.strip() for c in line.strip().strip("|").split("|")]
            if len(parts) == 3:
                rows.append({
                    "workers": parts[0],
                    "chunks": parts[1],
                    "rate": parts[2],
                    "peak": number_of(parts[2]),
                })
        top = max((r["peak"] for r in rows), default=1)
        for r in rows:
            r["share"] = max(2, round(100 * r["peak"] / top))
        title, note = labels[idx]
        engine_profiles.append({"title": title, "note": note, "rows": rows})

    bots_match = re.search(
        r"^\| Bots \|(.+)\n\|[-: |]+\|\n((?:\|.+\n?)+)", text, re.M,
    )
    bots = {"columns": [], "rows": []}
    if bots_match:
        all_cols = ["Bots"] + [c.strip() for c in bots_match.group(1).strip().strip("|").split("|")]
        keep = [
            "Bots", "Login p50 / max (ms)", "Mean tick (ms)",
            "Worst tick (ms)", "Ticks over 50 ms", "Server RSS (MiB)", "Disconnects",
        ]
        keep_idx = [all_cols.index(c) for c in keep if c in all_cols]
        bots["columns"] = [all_cols[i] for i in keep_idx]
        for line in bots_match.group(2).splitlines():
            parts = [c.strip() for c in line.strip().strip("|").split("|")]
            if len(parts) >= len(all_cols):
                mean_ms = number_of(parts[all_cols.index("Mean tick (ms)")]) if "Mean tick (ms)" in all_cols else 0.0
                bots["rows"].append({
                    "cells": [parts[i] for i in keep_idx],
                    "share": max(1, min(100, round(100 * mean_ms / 50.0))),
                })

    return {
        "highlights": highlights,
        "threads_18": load_18,
        "threads_4": load_4,
        "engine": engine_profiles,
        "bots": bots,
    }


def release(checkout):
    """Latest v* release tag and its standard download URLs from git tags."""
    tags = git(
        checkout, "tag", "-l", "v*", "--sort=-creatordate",
        "--format=%(refname:short)\t%(creatordate:short)",
    ).splitlines()
    all_url = f"{REPOSITORY}/releases"
    if not tags or not tags[0].strip():
        return {"tag": "", "date": "", "url": all_url, "all_url": all_url}
    tag, _, date = tags[0].partition("\t")
    base = f"{REPOSITORY}/releases/download/{tag}"
    return {
        "tag": tag,
        "date": date,
        "url": f"{REPOSITORY}/releases/tag/{tag}",
        "all_url": all_url,
        "linux": f"{base}/rustmc-{tag}-linux-x86_64.tar.gz",
        "linux_sha256": f"{base}/rustmc-{tag}-linux-x86_64.tar.gz.sha256",
        "windows": f"{base}/rustmc-{tag}-windows-x86_64.zip",
        "windows_sha256": f"{base}/rustmc-{tag}-windows-x86_64.zip.sha256",
        "pterodactyl": f"{base}/egg-rustmc.json",
    }


def status(checkout):
    source = "docs/STAGE.md"
    # The comment at the top explains the format; it is not part of the page.
    text = COMMENT.sub("", (checkout / source).read_text(encoding="utf-8"))
    updated = re.search(r"Last updated (.+?)\.$", text, re.M)
    cargo = (checkout / "crates" / "rustmc-server" / "Cargo.toml").read_text(encoding="utf-8")
    version = re.search(r'^version = "([^"]+)"', cargo, re.M)
    if not version:
        fail("crates/rustmc-server/Cargo.toml has no version")
    return {
        "version": version.group(1),
        "updated": updated.group(1) if updated else "",
        "release": release(checkout),
        "stage": stage(text),
        "steps": steps(text),
        "areas": (found := areas(text, source)),
        "counts": {
            state: sum(entry["state"] == state for area in found for entry in area["items"])
            for state in ("works", "progress", "planned", "not_started")
        } | {"total": sum(len(area["items"]) for area in found)},
        "works": [
            {"title": name.strip(), "items": [rewrite_links(item, source) for item in items]}
            for name, body in SECTION.findall(text) if (items := works(body))
        ],
        "loading": loading(checkout),
        "benchmarks": benchmarks(checkout),
    }


def summarize(body, paths):
    """A plain-language line: the message body's first paragraph, then the
    areas the commit touched."""
    lines = [
        line for line in body.split("\n\n", 1)[0].splitlines()
        if not line.lower().startswith(("signed-off-by:", "co-authored-by:"))
    ]
    text = " ".join(line.strip() for line in lines).strip()
    areas = []
    for path in paths:
        area = next((name for prefix, name in AREAS if path.startswith(prefix)), "project files")
        if area not in areas:
            areas.append(area)
    touched = f"Changed {len(paths)} file{'s' if len(paths) != 1 else ''}"
    if areas:
        touched += " in " + ", ".join(areas)
    if text and not text.endswith((".", "!", "?")):
        text += "."
    return f"{text} {touched}." if text else f"{touched}."


def updates(checkout):
    record, field = "\x1e", "\x1f"
    meta = git(
        checkout, "log",
        f"--format={record}%H{field}%h{field}%as{field}%an{field}%s{field}%b",
    )
    # Changed paths per commit; for merges, against the first parent, which is
    # what the merge brought to the branch.
    changed = {}
    for chunk in git(checkout, "log", "--diff-merges=first-parent", "--name-only",
                     f"--format={record}%H").split(record)[1:]:
        lines = [line for line in chunk.splitlines() if line.strip()]
        if lines:
            changed[lines[0]] = lines[1:]
    entries = []
    for chunk in meta.split(record)[1:]:
        full, short, date, author, subject, body = chunk.split(field, 5)
        entries.append({
            "hash": short,
            "url": f"{REPOSITORY}/commit/{full}",
            "date": date,
            "author": author,
            "subject": subject,
            "summary": summarize(body.strip(), changed.get(full, [])),
        })
    if not entries:
        fail("the RustMC checkout has no commits")
    return entries


def update_pages(entries):
    """One page per commit, so the Updates section can paginate them."""
    if UPDATES_OUT.exists():
        shutil.rmtree(UPDATES_OUT)
    UPDATES_OUT.mkdir(parents=True)
    (UPDATES_OUT / "_index.md").write_text(
        "+++\n"
        'title = "Updates"\n'
        'description = "Every commit on the RustMC main branch, newest first."\n'
        'template = "updates.html"\n'
        'page_template = "update.html"\n'
        'sort_by = "weight"\n'
        f"paginate_by = {UPDATES_PER_PAGE}\n"
        "[extra]\n"
        f"total = {len(entries)}\n"
        "+++\n",
        encoding="utf-8",
    )
    for weight, entry in enumerate(entries, start=1):
        extra = {key: entry[key] for key in ("hash", "url", "date", "author", "summary")}
        (UPDATES_OUT / f"{entry['hash']}.md").write_text(
            "+++\n"
            f"title = {json.dumps(entry['subject'])}\n"
            f"weight = {weight}\n"
            "[extra]\n"
            + "".join(f"{key} = {json.dumps(value)}\n" for key, value in extra.items())
            + "+++\n",
            encoding="utf-8",
        )


def main():
    if len(sys.argv) != 2:
        fail("usage: build_content.py <path-to-RustMC-checkout>")
    checkout = Path(sys.argv[1]).resolve()
    docs = collect_docs(checkout)
    PAGES.update({source: slug for _, slug, _, source, _ in docs})
    docs_pages(checkout, docs)
    DATA_OUT.mkdir(parents=True, exist_ok=True)
    (DATA_OUT / "status.json").write_text(json.dumps(status(checkout), indent=1), encoding="utf-8")
    entries = updates(checkout)
    update_pages(entries)
    SEARCH_OUT.parent.mkdir(parents=True, exist_ok=True)
    SEARCH_OUT.write_text(json.dumps(
        [[e["hash"], e["date"], e["subject"], e["url"]] for e in entries]
    ), encoding="utf-8")
    print(f"build_content: {len(docs)} docs pages, {len(entries)} updates")


if __name__ == "__main__":
    main()
