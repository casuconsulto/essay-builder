// manifest -> resolved ir. format-independent, json-serializable,
// hashable. core fields validated strict, unknown fields preserved
// in extra (core strict, edges free).
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { loadManifestFile } from "./loaders.js";

export const IR_VERSION = 1;
export const DEPTH_WARN = 4;
export const DEPTH_MAX = 8;

const MANIFEST_CANDIDATES = ["manifest.yaml", "manifest.yml", "manifest.json", "manifest.lua"];
const CORE_KEYS = new Set([
  "piece", "title", "kind", "status", "date", "outline", "sections",
  "participants", "distribution", "published", "decisions",
  "exclusions", "notes", "sources", "annotations",
]);

export function findManifest(dir) {
  for (const name of MANIFEST_CANDIDATES) {
    const p = join(dir, name);
    if (existsSync(p)) return p;
  }
  throw new Error(`no manifest in ${dir} (looked for ${MANIFEST_CANDIDATES.join(", ")})`);
}

export function resolvePiece(dir) {
  const manifestPath = findManifest(dir);
  const raw = loadManifestFile(manifestPath);
  const warnings = [];
  const ir = buildIr(raw, dirname(manifestPath), warnings);
  return { ir, warnings, manifestPath };
}

function buildIr(raw, baseDir, warnings) {
  const extra = {};
  const participants = normalizeParticipants(raw, extra);
  for (const [k, v] of Object.entries(raw)) {
    if (!CORE_KEYS.has(k) && !k.endsWith("_brought")) extra[k] = v;
  }
  let outlineText = null;
  if (raw.outline) {
    const p = resolve(baseDir, raw.outline);
    if (!existsSync(p)) throw new Error(`outline not found: ${raw.outline}`);
    outlineText = readFileSync(p, "utf8").trim();
  }
  const sections = (raw.sections || []).map((entry) =>
    resolveSection(entry, baseDir, 1, [], warnings),
  );
  return {
    ir_version: IR_VERSION,
    piece: raw.piece ?? raw.title ?? null,
    kind: raw.kind ?? "essay",
    status: raw.status ?? null,
    date: raw.date != null ? String(raw.date) : null,
    outline_text: outlineText,
    sections,
    participants,
    distribution: raw.distribution ?? [],
    published: raw.published ?? [],
    decisions: raw.decisions ?? [],
    exclusions: raw.exclusions ?? [],
    notes: raw.notes ?? [],
    sources: raw.sources ?? [],
    annotations: raw.annotations ?? [],
    extra,
  };
}

// participants list + <name>_brought sugar, normalized to one shape.
function normalizeParticipants(raw) {
  const byName = new Map();
  // participants may be a list of {name, brought} or a map carrying
  // <name>_brought sugar keys.
  const sugarSources = [raw];
  if (raw.participants && !Array.isArray(raw.participants)) {
    sugarSources.push(raw.participants);
  }
  for (const p of Array.isArray(raw.participants) ? raw.participants : []) {
    byName.set(p.name, {
      name: p.name,
      role: p.role ?? null,
      brought: [...(p.brought || [])],
    });
  }
  for (const source of sugarSources) {
   for (const [k, v] of Object.entries(source)) {
    const m = k.match(/^(.+)_brought$/);
    if (!m || !Array.isArray(v)) continue;
    const name = m[1];
    if (!byName.has(name)) byName.set(name, { name, role: null, brought: [] });
    byName.get(name).brought.push(...v);
   }
  }
  return [...byName.values()];
}

const SECTION_CORE = new Set([
  "id", "title", "parts", "body", "citations", "links",
  "annotations", "sections", "manifest",
]);

function resolveSection(entry, baseDir, depth, stack, warnings) {
  if (depth > DEPTH_MAX) {
    throw new Error(`manifest nesting depth ${depth} exceeds hard cap ${DEPTH_MAX}`);
  }
  if (depth > DEPTH_WARN) {
    warnings.push(`manifest nesting depth ${depth} past soft cap ${DEPTH_WARN}`);
  }
  let raw = entry;
  let sectionDir = baseDir;
  if (typeof entry === "string") raw = { id: entry };
  if (raw.manifest) {
    const manifestPath = resolve(baseDir, raw.manifest);
    if (!existsSync(manifestPath)) {
      throw new Error(`section manifest not found: ${raw.manifest}`);
    }
    const real = realpathSync(manifestPath);
    if (stack.includes(real)) {
      throw new Error(`manifest cycle: ${[...stack, real].join(" -> ")}`);
    }
    const loaded = loadManifestFile(manifestPath);
    raw = { ...loaded, ...raw, manifest: undefined };
    sectionDir = dirname(manifestPath);
    stack = [...stack, real];
  }
  if (!raw.id) throw new Error(`section without id near ${sectionDir}`);
  const parts = [];
  const bodies = [];
  if (raw.body) bodies.push(String(raw.body).trim());
  for (const part of raw.parts || []) {
    const p = resolve(sectionDir, part);
    if (!existsSync(p)) throw new Error(`section ${raw.id}: part not found: ${part}`);
    const { frontmatter, body } = splitFrontmatter(readFileSync(p, "utf8"));
    parts.push({ path: part, frontmatter });
    bodies.push(body.trim());
  }
  const extra = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!SECTION_CORE.has(k) && v !== undefined) extra[k] = v;
  }
  return {
    id: raw.id,
    title: raw.title ?? null,
    depth,
    body: bodies.filter(Boolean).join("\n\n"),
    parts,
    citations: raw.citations ?? [],
    links: raw.links ?? [],
    annotations: raw.annotations ?? [],
    sections: (raw.sections || []).map((e) =>
      resolveSection(e, sectionDir, depth + 1, stack, warnings),
    ),
    extra,
  };
}

export function splitFrontmatter(text) {
  if (!text.startsWith("---\n")) return { frontmatter: null, body: text };
  const end = text.indexOf("\n---\n", 4);
  if (end === -1) return { frontmatter: null, body: text };
  const header = text.slice(4, end);
  return {
    frontmatter: Bun.YAML.parse(header),
    body: text.slice(end + 5),
  };
}

export function flattenSections(sections, out = []) {
  for (const s of sections) {
    out.push(s);
    flattenSections(s.sections, out);
  }
  return out;
}

// canonical json: sorted keys recursively, part paths excluded so the
// hash covers resolved content, never source layout.
export function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const out = {};
    for (const k of Object.keys(value).sort()) {
      if (k === "path") continue;
      out[k] = canonicalize(value[k]);
    }
    return out;
  }
  return value;
}

export function irHash(ir) {
  const canonical = JSON.stringify(canonicalize(ir));
  return "sha256:" + createHash("sha256").update(canonical).digest("hex");
}

export function contentHash(text) {
  return "sha256:" + createHash("sha256").update(text).digest("hex");
}
