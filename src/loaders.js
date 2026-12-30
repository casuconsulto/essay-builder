// loaders: format-agnostic manifest loading, open dispatch table.
// every loader returns plain data; resolution to ir happens in ir.js.
import { readFileSync } from "node:fs";
import { extname } from "node:path";
import fengari from "fengari";

const { lua, lauxlib, lualib, to_luastring, to_jsstring } = fengari;

export const LOADERS = {
  ".yaml": (text) => Bun.YAML.parse(text),
  ".yml": (text) => Bun.YAML.parse(text),
  ".json": (text) => JSON.parse(text),
  ".lua": (text, path) => runLuaManifest(text, path),
};

export function loadManifestFile(path) {
  const ext = extname(path).toLowerCase();
  const loader = LOADERS[ext];
  if (!loader) {
    throw new Error(
      `no loader for ${ext || "(no extension)"} (${path}); known: ${Object.keys(LOADERS).join(" ")}`,
    );
  }
  const data = loader(readFileSync(path, "utf8"), path);
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error(`${path}: manifest must resolve to a map/table`);
  }
  return data;
}

// sandboxed lua: base/table/string/math only. io/os/package/debug are
// never opened; dofile/loadfile/load/require/print removed from base.
// instruction-count hook aborts runaway manifests.
const LUA_INSTRUCTION_LIMIT = 5_000_000;

export function runLuaManifest(source, path = "<lua manifest>") {
  const L = lauxlib.luaL_newstate();
  for (const [name, fn] of [
    ["_G", lualib.luaopen_base],
    ["table", lualib.luaopen_table],
    ["string", lualib.luaopen_string],
    ["math", lualib.luaopen_math],
  ]) {
    lauxlib.luaL_requiref(L, to_luastring(name), fn, 1);
    lua.lua_pop(L, 1);
  }
  for (const g of ["dofile", "loadfile", "load", "require", "print", "collectgarbage"]) {
    lua.lua_pushnil(L);
    lua.lua_setglobal(L, to_luastring(g));
  }
  let instructions = 0;
  lua.lua_sethook(
    L,
    () => {
      instructions += 100_000;
      if (instructions > LUA_INSTRUCTION_LIMIT) {
        lauxlib.luaL_error(L, to_luastring("lua manifest instruction limit exceeded"));
      }
    },
    lua.LUA_MASKCOUNT,
    100_000,
  );
  const rc = lauxlib.luaL_dostring(L, to_luastring(source));
  if (rc !== lua.LUA_OK) {
    const msg = to_jsstring(lua.lua_tostring(L, -1));
    throw new Error(`${path}: lua manifest failed: ${msg}`);
  }
  if (lua.lua_type(L, -1) !== lua.LUA_TTABLE) {
    throw new Error(`${path}: lua manifest must return a table`);
  }
  return luaToJs(L, -1);
}

function luaToJs(L, idx) {
  const t = lua.lua_type(L, idx);
  switch (t) {
    case lua.LUA_TSTRING:
      return to_jsstring(lua.lua_tostring(L, idx));
    case lua.LUA_TNUMBER:
      return lua.lua_tonumber(L, idx);
    case lua.LUA_TBOOLEAN:
      return !!lua.lua_toboolean(L, idx);
    case lua.LUA_TNIL:
      return null;
    case lua.LUA_TTABLE: {
      const abs = lua.lua_absindex(L, idx);
      const entries = [];
      lua.lua_pushnil(L);
      while (lua.lua_next(L, abs) !== 0) {
        entries.push([luaToJs(L, -2), luaToJs(L, -1)]);
        lua.lua_pop(L, 1);
      }
      const isArray =
        entries.length > 0 &&
        entries.every(([k]) => Number.isInteger(k) && k >= 1) &&
        Math.max(...entries.map(([k]) => k)) === entries.length;
      if (isArray) {
        const arr = [];
        for (const [k, v] of entries) arr[k - 1] = v;
        return arr;
      }
      const obj = {};
      for (const [k, v] of entries) obj[String(k)] = v;
      return obj;
    }
    default:
      throw new Error(`unsupported lua value in manifest (type ${t}); data only`);
  }
}
