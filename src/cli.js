#!/usr/bin/env bun
// essay <lint|render|review|publish> <piece-dir> [--venue V] [--out F] [--go]
import { lint, renderPiece, review, publish } from "./driver.js";

const [cmd, dir, ...rest] = process.argv.slice(2);
const flag = (name) => {
  const i = rest.indexOf(name);
  return i === -1 ? undefined : rest[i + 1];
};

const COMMANDS = {
  lint: () => lint(dir),
  render: () => renderPiece(dir, { venue: flag("--venue"), out: flag("--out") }),
  review: () => review(dir),
  publish: () => publish(dir, { venue: flag("--venue"), go: rest.includes("--go") }),
};

if (!COMMANDS[cmd] || !dir) {
  console.error("usage: essay <lint|render|review|publish> <piece-dir> [--venue V] [--out F] [--go]");
  process.exit(2);
}
try {
  const result = COMMANDS[cmd]();
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
} catch (e) {
  console.error(JSON.stringify({ ok: false, error: e.message }, null, 2));
  process.exit(1);
}
