# essay builder spec — provenance

- 2026-12-17 ~15:44 cst: oz, ai provenance rider is a hard
  requirement for all ai-collaborative public output, granular, no
  venue/format exceptions. incident: "five weeks ago i got out of
  php" shipped blog+substack without one; blog client gate added
  same day.
- 2026-12-17 18:15 cst: oz, manifest package — provenance record
  itself, verify, rider auto-constructed from it, free text fields.
  decisions that evening: sidecar manifest, estate-wide record,
  venues/mirrors/dates/revisions/participants, generalization with
  privileged keys as sugar normalized to participants, append not
  refuse with rider review before full artifact.
- 2026-12-17: essay builder shape — manifest outline/sections,
  swappable cross-refs, annotations, driver
  dry-run/render/lint/review/publish.
- 2026-12-17 18:39 cst: oz, nested manifests — section directory
  standard, manifests all the way down to leaf files. guardrails
  (convention/depth cap) left unratified then.
- 2026-12-17 18:40 cst: oz, programmatic and format-agnostic —
  yaml/json/xml/lua following the spec, resolved ir, lua sandboxed,
  ir stamped into build/distribution. open then: loader scope v1,
  where it lives, section granularity.
- 2026-12-18 00:04 cst: essay builder chat drifted into living wiki;
  oz re-anchored: origin is essay builder, wiki is application.
- 2026-12-25: first real test "happy holidays etc" published
  blog+substack from living-wiki/pieces/ proof slice (python
  tools/build.py); venue approval model: automatic for blog and
  living-wiki raw, per-piece approval elsewhere. publish ledger
  with content hashes in the manifest.
- 2026-12-29 22:19–22:21 cst, seq.verbose decisions:
  - loaders v1 yaml+json+lua, xml deferred, open set. oz: "yeah
    i'm chasing lua."
  - own repo, casu verb wrapping. oz: "yeah own repo casu verb
    wrapping it" (dictation: "cal superb").
  - section-directory granularity, sub-section nesting allowed not
    required, leaf frontmatter provenance. oz: "yeah that's fine."
  - depth soft cap: lint warn >4, hard refuse >8. oz: "yeah."
  - spec then build. oz: "spec builde."
- tacitus inference, unratified: fengari as lua embedding, ir hash
  canonicalization details, `{{ref:id}}` token syntax, publish
  dry-run default + `--go`, blog-only v1 adapter.
