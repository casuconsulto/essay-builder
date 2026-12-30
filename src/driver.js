// driver: lint / render / review / publish over a piece directory.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { resolvePiece, irHash, contentHash } from "./ir.js";
import { lintIr } from "./lint.js";
import { render, venueConfig } from "./render.js";

export function lint(dir) {
  const { ir, warnings, manifestPath } = resolvePiece(dir);
  const result = lintIr(ir, warnings);
  return { ok: result.errors.length === 0, manifest: manifestPath, ir_hash: irHash(ir), ...result };
}

export function renderPiece(dir, { venue, out } = {}) {
  const { ir, warnings } = resolvePiece(dir);
  const { errors } = lintIr(ir, warnings);
  if (errors.length) return { ok: false, errors, warnings };
  const rendered = render(ir, { venue });
  const outPath = out || join(dir, "build", `${rendered.venue}.md`);
  mkdirSync(join(outPath, ".."), { recursive: true });
  writeFileSync(outPath, rendered.text);
  writeFileSync(
    outPath + ".ir.json",
    JSON.stringify({ ir_hash: rendered.ir_hash, venue: rendered.venue, ir }, null, 2) + "\n",
  );
  return {
    ok: true,
    out: outPath,
    sidecar: outPath + ".ir.json",
    venue: rendered.venue,
    ir_hash: rendered.ir_hash,
    content_hash: contentHash(rendered.text),
    words: rendered.text.split(/\s+/).filter(Boolean).length,
    warnings,
  };
}

export function review(dir) {
  const { ir, warnings } = resolvePiece(dir);
  const { errors } = lintIr(ir, warnings);
  const venues = ir.distribution.length
    ? ir.distribution.map((d) => d.venue)
    : ["plain"];
  const rows = venues.map((venue) => {
    const rendered = render(ir, { venue });
    const hash = contentHash(rendered.text);
    const pub = [...ir.published].reverse().find((p) => p.venue === venue);
    return {
      venue,
      content_hash: hash,
      state: !pub ? "unpublished" : pub.content_hash === hash ? "unchanged" : "changed",
      published_url: pub?.url ?? null,
    };
  });
  return { ok: errors.length === 0, errors, warnings, ir_hash: irHash(ir), venues: rows };
}

// publish: dry-run by default. real publish needs go=true, and a
// go-required venue needs it regardless. v1 adapter: blog draft via
// the blog client (its rider gate is the downstream backstop).
export function publish(dir, { venue, go = false } = {}) {
  const { ir, warnings } = resolvePiece(dir);
  const { errors } = lintIr(ir, warnings);
  if (errors.length) return { ok: false, errors, warnings };
  const config = venueConfig(ir, venue);
  const rendered = render(ir, { venue: config.venue });
  const plan = {
    venue: config.venue,
    approval: config.approval ?? "automatic",
    title: ir.piece,
    ir_hash: rendered.ir_hash,
    content_hash: contentHash(rendered.text),
    words: rendered.text.split(/\s+/).filter(Boolean).length,
  };
  if (!go) return { ok: true, dry_run: true, plan };
  if (config.venue !== "blog") {
    return {
      ok: false,
      dry_run: false,
      plan,
      error: `no publish adapter for venue ${config.venue} in v1; dry-run plan above is the contract`,
    };
  }
  const author = ir.participants.map((p) => p.name).join("+") || "oz+tacitus";
  const bodyFile = join(dir, "build", "blog-publish.md");
  mkdirSync(join(dir, "build"), { recursive: true });
  writeFileSync(bodyFile, rendered.text);
  const client = `${process.env.HOME}/workspace/blog/client.py`;
  const res = spawnSync(
    "python3",
    [client, "draft", "--title", ir.piece, "--body-file", bodyFile,
     "--author", author, "--kind", ir.kind === "essay" ? "topic" : ir.kind],
    { encoding: "utf8", timeout: 60_000 },
  );
  return {
    ok: res.status === 0,
    dry_run: false,
    plan,
    stdout: res.stdout?.trim(),
    stderr: res.stderr?.trim() || undefined,
  };
}
