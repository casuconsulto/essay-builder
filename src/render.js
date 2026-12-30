// render: ir -> venue markdown. rider rendered from participants,
// provenance appendix per venue setting, ir hash stamped in header.
import { flattenSections, irHash } from "./ir.js";
import { isCollaborative } from "./lint.js";

export const BUILDER_VERSION = "0.1.0";

export function venueConfig(ir, venue) {
  if (!venue) {
    return (
      ir.distribution.find((d) => d.canonical) ||
      ir.distribution[0] || { venue: "plain", appendix: true }
    );
  }
  return ir.distribution.find((d) => d.venue === venue) || { venue, appendix: true };
}

function anchor(id) {
  return id.toLowerCase().replace(/[^\w]+/g, "-");
}

function renderSection(s, byId) {
  const lines = [];
  const level = Math.min(2 + s.depth - 1, 6);
  lines.push(`${"#".repeat(level)} ${s.title || s.id}`, "");
  if (s.body) {
    lines.push(
      s.body.replace(/\{\{ref:([\w-]+)\}\}/g, (_, id) => {
        const target = byId.get(id);
        return `[${target?.title || id}](#${anchor(id)})`;
      }),
      "",
    );
  }
  for (const child of s.sections) lines.push(renderSection(child, byId));
  return lines.join("\n");
}

export function renderRider(ir) {
  const lines = ["## ai transparency rider", ""];
  for (const p of ir.participants) {
    lines.push(`what ${p.name} brought:`);
    for (const item of p.brought) lines.push(`- ${item}`);
    lines.push("");
  }
  return lines.join("\n").trimEnd();
}

function renderAppendix(ir, venue) {
  const flat = flattenSections(ir.sections);
  const citations = flat.flatMap((s) =>
    s.citations.map((c) => ({ section: s.id, ...c })),
  );
  const hasAny =
    ir.decisions.length || ir.exclusions.length || ir.notes.length ||
    ir.sources.length || citations.length || ir.published.length;
  if (!hasAny) return null;
  const lines = ["## provenance appendix", ""];
  const list = (title, items, fmt) => {
    if (!items.length) return;
    lines.push(`### ${title}`, "");
    for (const item of items) lines.push(`- ${fmt(item)}`);
    lines.push("");
  };
  list("decisions", ir.decisions, (d) =>
    typeof d === "string" ? d : `${d.id || ""}${d.reason ? ` — ${d.reason}` : ""}`.trim());
  list("exclusions", ir.exclusions, (e) =>
    typeof e === "string" ? e : `${e.what || e.id || ""}${e.reason ? ` — ${e.reason}` : ""}`.trim());
  list("notes", ir.notes, (n) => String(n));
  list("sources", ir.sources, (s) => String(s.url || s));
  list("citations", citations, (c) =>
    `${c.node}${c.role ? ` (${c.role})` : ""} — section ${c.section}`);
  list("published", ir.published, (p) =>
    `${p.venue}${p.date ? ` ${p.date}` : ""}${p.url ? ` ${p.url}` : ""}`);
  return lines.join("\n").trimEnd();
}

export function render(ir, { venue } = {}) {
  const config = venueConfig(ir, venue);
  const byId = new Map(flattenSections(ir.sections).map((s) => [s.id, s]));
  const hash = irHash(ir);
  const parts = [
    `<!-- essay-builder ${BUILDER_VERSION} venue=${config.venue} ir=${hash} -->`,
    "",
    `# ${ir.piece}`,
    "",
  ];
  for (const s of ir.sections) parts.push(renderSection(s, byId));
  const annotations = [
    ...ir.annotations,
    ...flattenSections(ir.sections).flatMap((s) => s.annotations),
  ];
  if (annotations.length) {
    parts.push("## annotations", "");
    for (const a of annotations) {
      parts.push(`- ${a.id ? `**${a.id}** ` : ""}${a.text}`);
    }
    parts.push("");
  }
  if (isCollaborative(ir)) parts.push(renderRider(ir), "");
  if (config.appendix === true) {
    const appendix = renderAppendix(ir, config);
    if (appendix) parts.push(appendix, "");
  } else if (config.appendix === "link-back") {
    const canonical = ir.distribution.find((d) => d.canonical);
    const pub = ir.published.find((p) => p.venue === canonical?.venue);
    parts.push(
      pub?.url
        ? `provenance appendix: ${pub.url}`
        : "provenance appendix: canonical venue (link pending)",
      "",
    );
  }
  return { text: parts.join("\n").trimEnd() + "\n", venue: config.venue, ir_hash: hash, config };
}
