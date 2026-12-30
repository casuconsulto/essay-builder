# essay builder

compiler for essays: sidecar manifest is the provenance record
itself, rider rendered from it, resolved ir stamped into every
artifact. spec: `docs/spec.md`, provenance twin beside it.

a piece is a directory with `manifest.yaml|json|lua`, an outline,
and section directories. see `examples/proof-piece/`.

```
bun src/cli.js lint    <piece-dir>
bun src/cli.js render  <piece-dir> [--venue blog] [--out file]
bun src/cli.js review  <piece-dir>
bun src/cli.js publish <piece-dir> --venue blog [--go]   # dry-run default
casu essay lint|render|review <piece-dir>
```

loaders: yaml (bun native), json, lua (fengari, sandboxed — no
io/os/package, instruction limit). same piece in any format
resolves to the same ir hash. xml deferred, open dispatch table.

javascript/bun. tests: `bun test`.
