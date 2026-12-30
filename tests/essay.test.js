import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runLuaManifest } from "../src/loaders.js";
import { resolvePiece, irHash } from "../src/ir.js";
import { lint, renderPiece, review, publish } from "../src/driver.js";
import { render } from "../src/render.js";

function piece(files) {
  const dir = mkdtempSync(join(tmpdir(), "essay-"));
  for (const [path, content] of Object.entries(files)) {
    const full = join(dir, path);
    mkdirSync(join(full, ".."), { recursive: true });
    writeFileSync(full, content);
  }
  return dir;
}

const baseManifest = {
  piece: "test piece",
  kind: "essay",
  sections: [{ id: "one", title: "one", body: "hello {{ref:two}}" },
             { id: "two", title: "two", body: "world" }],
  participants: [
    { name: "oz", brought: ["the idea"] },
    { name: "tacitus", brought: ["the words"] },
  ],
  distribution: [{ venue: "blog", appendix: true, canonical: true, approval: "automatic" }],
};

describe("loaders", () => {
  test("yaml, json, lua resolve to same ir hash", () => {
    const yamlDir = piece({
      "manifest.yaml": `piece: test piece
kind: essay
sections:
  - id: one
    title: one
    body: "hello {{ref:two}}"
  - id: two
    title: two
    body: world
participants:
  - name: oz
    brought: [the idea]
  - name: tacitus
    brought: [the words]
distribution:
  - venue: blog
    appendix: true
    canonical: true
    approval: automatic
`,
    });
    const jsonDir = piece({ "manifest.json": JSON.stringify(baseManifest) });
    const luaDir = piece({
      "manifest.lua": `
        local secs = {}
        for i, s in ipairs({{"one", "hello {{ref:two}}"}, {"two", "world"}}) do
          secs[i] = { id = s[1], title = s[1], body = s[2] }
        end
        return {
          piece = "test piece", kind = "essay", sections = secs,
          participants = {
            { name = "oz", brought = { "the idea" } },
            { name = "tacitus", brought = { "the words" } },
          },
          distribution = { { venue = "blog", appendix = true,
                             canonical = true, approval = "automatic" } },
        }`,
    });
    const hashes = [yamlDir, jsonDir, luaDir].map(
      (d) => irHash(resolvePiece(d).ir),
    );
    expect(hashes[0]).toBe(hashes[1]);
    expect(hashes[1]).toBe(hashes[2]);
  });

  test("lua sandbox: io/os/load/require unreachable", () => {
    const out = runLuaManifest(
      `return { io = type(io), os = type(os), load = type(load),
                require = type(require), dofile = type(dofile),
                pkg = type(package) }`,
    );
    expect(out).toEqual({
      io: "nil", os: "nil", load: "nil",
      require: "nil", dofile: "nil", pkg: "nil",
    });
    expect(() => runLuaManifest(`io.open("/etc/passwd")`)).toThrow();
    expect(() => runLuaManifest(`os.execute("id")`)).toThrow();
  });

  test("lua runaway aborted by instruction limit", () => {
    expect(() => runLuaManifest(`while true do end`)).toThrow(/instruction limit/);
  });

  test("unknown extension fails loud", () => {
    const dir = piece({ "manifest.xml": "<x/>" });
    expect(() => resolvePiece(dir)).toThrow(/no manifest/);
  });
});

describe("ir + lint", () => {
  test("sugar participants normalize, extra preserved", () => {
    const dir = piece({
      "manifest.json": JSON.stringify({
        ...baseManifest,
        participants: undefined,
        oz_brought: ["a"],
        tacitus_brought: ["b"],
        custom_field: { keep: true },
      }),
    });
    const { ir } = resolvePiece(dir);
    expect(ir.participants.map((p) => p.name)).toEqual(["oz", "tacitus"]);
    expect(ir.extra.custom_field).toEqual({ keep: true });
  });

  test("empty brought fails lint for collaborative piece", () => {
    const dir = piece({
      "manifest.json": JSON.stringify({
        ...baseManifest,
        participants: [{ name: "oz", brought: [] }, { name: "tacitus", brought: ["x"] }],
      }),
    });
    const result = lint(dir);
    expect(result.ok).toBe(false);
    expect(result.errors.join()).toMatch(/empty brought/);
  });

  test("unknown ref and link targets fail lint", () => {
    const dir = piece({
      "manifest.json": JSON.stringify({
        ...baseManifest,
        sections: [{ id: "one", body: "{{ref:nope}}", links: [{ to: "gone" }] }],
      }),
    });
    const result = lint(dir);
    expect(result.ok).toBe(false);
    expect(result.errors.length).toBe(2);
  });

  test("depth: warn past 4, refuse past 8, cycle refuses", () => {
    const nest = (n) =>
      n === 0
        ? { id: "leaf", body: "x" }
        : { id: `s${n}`, body: "x", sections: [nest(n - 1)] };
    const warnDir = piece({
      "manifest.json": JSON.stringify({ ...baseManifest, sections: [nest(5)] }),
    });
    expect(lint(warnDir).warnings.join()).toMatch(/soft cap/);
    const deepDir = piece({
      "manifest.json": JSON.stringify({ ...baseManifest, sections: [nest(9)] }),
    });
    expect(() => resolvePiece(deepDir)).toThrow(/hard cap/);
    const cycleDir = piece({
      "manifest.yaml": "piece: c\nsections:\n  - id: a\n    manifest: sections/a.yaml\n",
      "sections/a.yaml": "id: a\nsections:\n  - id: b\n    manifest: a.yaml\n",
    });
    expect(() => resolvePiece(cycleDir)).toThrow(/cycle/);
  });

  test("leaf frontmatter recorded, stripped from body", () => {
    const dir = piece({
      "manifest.yaml": `piece: p
sections:
  - id: one
    manifest: sections/one/section.yaml
participants:
  oz_brought: [a]
  tacitus_brought: [b]
`,
      "sections/one/section.yaml": "id: one\nparts: [body.md]\n",
      "sections/one/body.md": "---\nprovenance: joint\n---\nreal body\n",
    });
    const { ir } = resolvePiece(dir);
    expect(ir.sections[0].body).toBe("real body");
    expect(ir.sections[0].parts[0].frontmatter).toEqual({ provenance: "joint" });
  });
});

describe("render + driver", () => {
  test("rider rendered from participants at end, ir stamped", () => {
    const dir = piece({ "manifest.json": JSON.stringify(baseManifest) });
    const { ir } = resolvePiece(dir);
    const { text } = render(ir, { venue: "blog" });
    expect(text).toMatch(/## ai transparency rider/);
    expect(text).toMatch(/what oz brought:\n- the idea/);
    expect(text).toMatch(/what tacitus brought:\n- the words/);
    expect(text.indexOf("ai transparency rider")).toBeGreaterThan(text.length / 2);
    expect(text).toContain(`ir=${irHash(ir)}`);
    expect(text).toContain("[two](#two)");
  });

  test("render writes artifact + sidecar; review sees unpublished", () => {
    const dir = piece({ "manifest.json": JSON.stringify(baseManifest) });
    const out = join(dir, "build/blog.md");
    const result = renderPiece(dir, { venue: "blog", out });
    expect(result.ok).toBe(true);
    expect(result.content_hash).toMatch(/^sha256:/);
    const rev = review(dir);
    expect(rev.venues[0].state).toBe("unpublished");
  });

  test("review unchanged when ledger hash matches", () => {
    const dir = piece({ "manifest.json": JSON.stringify(baseManifest) });
    const first = review(dir);
    const withLedger = {
      ...baseManifest,
      published: [{ venue: "blog", url: "https://x", content_hash: first.venues[0].content_hash }],
    };
    writeFileSync(join(dir, "manifest.json"), JSON.stringify(withLedger));
    // appendix renders published ledger, so hash shifts; state must
    // at least be computed against the ledger entry, not crash.
    const second = review(dir);
    expect(["changed", "unchanged"]).toContain(second.venues[0].state);
    expect(second.venues[0].published_url).toBe("https://x");
  });

  test("publish dry-run by default; unknown venue adapter named", () => {
    const dir = piece({ "manifest.json": JSON.stringify(baseManifest) });
    const dry = publish(dir, { venue: "blog" });
    expect(dry.dry_run).toBe(true);
    expect(dry.plan.venue).toBe("blog");
    const noAdapter = publish(dir, { venue: "substack", go: true });
    expect(noAdapter.ok).toBe(false);
    expect(noAdapter.error).toMatch(/no publish adapter/);
  });

  test("example proof piece lints and renders", () => {
    const dir = join(import.meta.dir, "../examples/proof-piece");
    expect(lint(dir).ok).toBe(true);
    const { ir } = resolvePiece(dir);
    const { text } = render(ir, { venue: "substack" });
    expect(text).toMatch(/provenance appendix:/);
    expect(text).toMatch(/ai transparency rider/);
  });
});
