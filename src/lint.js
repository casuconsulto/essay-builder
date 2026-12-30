// lint: validate resolved ir. errors refuse, warnings report.
import { flattenSections } from "./ir.js";

export function isCollaborative(ir) {
  return (
    ir.participants.length > 1 ||
    ir.participants.some((p) => /ai|tacitus/i.test(p.role || ""))
  );
}

export function lintIr(ir, resolveWarnings = []) {
  const errors = [];
  const warnings = [...resolveWarnings];
  if (!ir.piece) errors.push("manifest missing piece/title");
  if (ir.kind === "essay" && ir.sections.length === 0) {
    errors.push("essay with no sections");
  }
  const flat = flattenSections(ir.sections);
  const ids = new Set();
  for (const s of flat) {
    if (ids.has(s.id)) errors.push(`duplicate section id: ${s.id}`);
    ids.add(s.id);
    if (!s.body && s.sections.length === 0) {
      warnings.push(`section ${s.id} has no body`);
    }
  }
  for (const s of flat) {
    for (const link of s.links) {
      if (!ids.has(link.to)) {
        errors.push(`section ${s.id}: link to unknown section ${link.to}`);
      }
    }
    for (const m of s.body.matchAll(/\{\{ref:([\w-]+)\}\}/g)) {
      if (!ids.has(m[1])) {
        errors.push(`section ${s.id}: {{ref:${m[1]}}} unknown section`);
      }
    }
  }
  if (isCollaborative(ir)) {
    if (ir.participants.length === 0) {
      errors.push("ai-collaborative piece with no participants record");
    }
    for (const p of ir.participants) {
      if (!p.brought || p.brought.length === 0) {
        errors.push(
          `participant ${p.name} has empty brought list; rider cannot render granular`,
        );
      }
    }
  }
  for (const d of ir.distribution) {
    if (!d.venue) errors.push("distribution entry without venue");
    if (d.appendix !== undefined && ![true, false, "link-back"].includes(d.appendix)) {
      errors.push(`venue ${d.venue}: appendix must be true|false|link-back`);
    }
    if (d.approval !== undefined && !["automatic", "go-required"].includes(d.approval)) {
      errors.push(`venue ${d.venue}: approval must be automatic|go-required`);
    }
  }
  for (const pub of ir.published) {
    if (pub.content_hash && !/^sha256:[0-9a-f]{64}$/.test(pub.content_hash)) {
      errors.push(`published ${pub.venue}: malformed content_hash`);
    }
  }
  const annotationIds = new Set();
  for (const a of [...ir.annotations, ...flat.flatMap((s) => s.annotations)]) {
    if (a.id) {
      if (annotationIds.has(a.id)) errors.push(`duplicate annotation id: ${a.id}`);
      annotationIds.add(a.id);
    }
    if (!a.text) errors.push(`annotation ${a.id || "(no id)"} without text`);
  }
  return { errors, warnings };
}
