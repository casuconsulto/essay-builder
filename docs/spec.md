# essay builder — spec v1

current rules only. provenance: `docs/spec.provenance.md`.

## what it is

a compiler for essays. a piece is a directory: a sidecar manifest that
is the provenance record itself, an outline, and section directories.
the builder resolves the manifest into an intermediate representation
(ir), lints it, renders venue artifacts from it, and stamps every
rendering with the ir hash. the ai transparency rider is a rendering
of the manifest's participants record, never hand-written prose checked
by regex after the fact.

the manifest package is the general thing; the essay builder is its
first consumer. other properties consume the same manifest/ir/rider
machinery without the essay outline/sections layer.

## loaders

format-agnostic, open set, dispatch table by extension. an unknown
extension fails loud. v1 loaders:

- `.yaml` / `.yml` — hand-written manifests (bun native yaml).
- `.json` — generated manifests.
- `.lua` — programmatic manifests. the file returns a table; computed
  sections, conditionals, and shared fragments are the point.

xml is deferred until a real consumer appears; adding it is a loader,
not a redesign.

lua sandbox: fengari (pure-js lua vm) with only base/table/string/math
opened. `io`, `os`, `package`, `debug` are never opened; `dofile`,
`loadfile`, `load`, `require`, `print` are removed from base. an
instruction-count hook aborts runaway manifests. a lua manifest can
compute data and nothing else — no filesystem, no network, no clock
beyond what the host passes in (v1 passes nothing).

all loaders resolve to the same ir. the same piece expressed in yaml,
json, and lua produces the same ir hash; the hash covers resolved
content, never source format or paths.

## manifest shape

core fields (validated, strict):

- `piece` (or `title`): piece title, required.
- `kind`: essay | topic | archive | … free string, default `essay`.
- `status`, `date`: free/status string, iso date string.
- `outline`: path to outline file, optional.
- `sections`: ordered list, required for essays. each entry is either
  a section id string, or a map: `{id, manifest}` pointing at a nested
  section manifest, or inline `{id, title, body|parts, …}`.
- `participants`: list of `{name, role?, brought: [strings]}`.
  sugar keys `oz_brought` / `tacitus_brought` (and generally
  `<name>_brought`) normalize into participants. privileged keys are
  sugar, never a separate type.
- `distribution`: list of `{venue, appendix: true|false|link-back,
  canonical?, approval: automatic|go-required}`.
- `published`: ledger list of `{venue, url, date, content_hash}`.
  append-only; the builder reads it for review/idempotency and never
  rewrites history.
- `decisions`, `exclusions`, `notes`, `sources`: lists, carried into
  ir and the provenance appendix.
- `annotations`: list of `{id, text, section?}`.

edges free: unknown top-level fields are preserved verbatim in
`ir.extra`. core strict, edges free — the schema validates what the
builder acts on and passes through what it doesn't.

## sections and nesting

section directories are the standard granularity: one directory per
section, a section manifest inside, leaf markdown parts beside it.
sub-section nesting is allowed, not required: a section manifest may
declare its own `sections`. leaf files carry frontmatter provenance
(yaml between `---` fences), stripped from the rendered body and
recorded in the ir; leaves do not get their own manifests.

depth: lint warns past 4 levels of manifest nesting, hard-refuses
past 8. cycles (a manifest reachable from itself) refuse at load.

section manifest fields: `id`, `title`, `parts: [files]`, `body`
(inline string), `citations: [{node, role}]`, `links: [{to, type}]`,
`annotations`, `sections` (nested), plus free fields into `extra`.

cross-references: `{{ref:<section-id>}}` in a body renders as a link
to that section's heading anchor with its title as text. lint refuses
unknown ref targets and unknown `links.to` ids. sections are swappable:
reordering or replacing a section directory changes the manifest list,
not the bodies.

## ir

resolved, format-independent, json-serializable:

```
{ir_version, piece, kind, status, date, outline_text?,
 sections: [{id, title, depth, body, parts: [{path, frontmatter}],
             citations, links, annotations, sections: […]}],
 participants: [{name, role, brought}],
 distribution, published, decisions, exclusions, notes, sources,
 annotations, extra}
```

`ir_hash` is sha256 over canonical json of the ir (sorted keys,
source paths excluded). the hash is stamped into every rendering
(html comment header) and into the sidecar `<out>.ir.json` written
beside rendered artifacts, so any shipped artifact names the exact
record it was rendered from.

## rider

rendered from `participants` when the piece is ai-collaborative (more
than one participant, or any participant whose role marks ai
collaboration). shape, matching the blog gate:

```
## ai transparency rider

what <name> brought:
- …

what <name> brought:
- …
```

the rider sits at the end of the rendering, after the body and
annotations, before the provenance appendix. a collaborative piece
with an empty `brought` list for any participant fails lint — the
rider cannot render granular from an empty record, and that failure
happens at build time, not after publication.

## provenance appendix

per-venue `appendix` setting: `true` renders decisions, exclusions,
notes, sources, citations, and the published ledger as an appendix;
`link-back` renders one line pointing at the canonical venue;
`false` renders nothing. the rider renders regardless — no venue
exceptions.

## driver

`essay <command> <piece-dir> [flags]`, also `casu essay …`:

- `lint` — resolve + validate. errors refuse, warnings report.
  exit nonzero on errors.
- `render [--venue V] [--out FILE]` — markdown rendering for a venue
  (default: canonical venue, else first distribution entry, else
  plain). writes artifact + `.ir.json` sidecar, prints hash.
- `review` — lint + render in memory + compare content hash against
  the published ledger: unchanged / changed / unpublished per venue.
- `publish --venue V [--go]` — dry-run by default: prints exactly
  what would ship and where. real publish requires `--go`, and a
  venue whose approval is `go-required` requires it regardless of
  flags. v1 venue adapter: blog (draft via the blog client, rider
  gate downstream as backstop). other venues report their dry-run
  plan and refuse real publish until an adapter exists — named, not
  silent.

## language and home

javascript/bun. yaml is bun-native; lua embeds via fengari (pure js,
no native build, sandbox by not opening libraries) — no python, no
compiled lua. own repo under the casuconsulto org; casu verb wraps
the library by path import, same pattern as `casu tasks`.

## out of scope v1

xml loader, html rendering, wiki-node resolution for citations
(carried as data, resolved by the wiki), substack/facebook adapters,
sqlite index (files are truth; index is a later disposable layer).
