#!/usr/bin/env bun
// solid.mjs — a model written as code (JSCAD, millimetres, Z up) becomes model.glb to look at and model.stl to print.
// piece.mjs runs it as a program of its own, so a script that never ends can be stopped.
//
//   bun solid.mjs <model.js> <folder>     writes model.glb and model.stl, prints { size, parts, triangles, notes }

import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve, sep } from "node:path";

const jscad = createRequire(import.meta.url)("./vendor/jscad.js");

// ---------- running the script ----------
// It can require("@jscad/modeling") and other files next to it, nothing else.
function load(file, root, seen = new Map()) {
  if (seen.has(file)) return seen.get(file).exports;
  const module = { exports: {} };
  seen.set(file, module);
  const need = (name) => {
    if (name === "@jscad/modeling") return jscad;
    if (name.startsWith("@jscad/modeling/")) return name.split("/").slice(2).filter((x) => x !== "src").reduce((o, k) => o?.[k], jscad);
    const path = resolve(dirname(file), name.endsWith(".js") ? name : `${name}.js`);
    if (!name.startsWith(".") || !path.startsWith(root + sep)) throw new Error(`require("${name}"): only @jscad/modeling and files in the piece's folder.`);
    return load(path, root, seen);
  };
  const source = readFileSync(file, "utf8");
  if (/^\s*(import|export)\s/m.test(source)) throw new Error('Use require("@jscad/modeling") and module.exports = { main } instead of import and export.');
  new Function("require", "module", "exports", `${source}\n//# sourceURL=${file}`)(need, module, module.exports);
  return module.exports;
}

// ---------- solids ----------
const { geom3 } = jscad.geometries;
const CREASE = Math.cos((38 * Math.PI) / 180); // faces that meet flatter than this look like one round surface
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
function triangles(g) {
  let solid = g;
  // Cutting shapes out of each other leaves hairline gaps, which show in a picture and stop a printer.
  if (geom3.toPolygons(g).length < 30_000)
    try {
      solid = jscad.modifiers.generalize({ snap: true, triangulate: true }, g);
    } catch {}
  const out = [];
  for (const { vertices: v } of geom3.toPolygons(solid))
    for (let i = 2; i < v.length; i++) {
      const n = cross(sub(v[i - 1], v[0]), sub(v[i], v[0]));
      if (Math.hypot(...n) > 1e-12) out.push({ p: [v[0], v[i - 1], v[i]], big: n, n: unit(n) });
    }
  return out;
}
function smooth(tris) {
  const at = new Map();
  const key = (p) => `${Math.round(p[0] * 1e4)},${Math.round(p[1] * 1e4)},${Math.round(p[2] * 1e4)}`;
  for (const t of tris) for (const p of t.p) {
    const k = key(p);
    if (!at.has(k)) at.set(k, []);
    at.get(k).push(t);
  }
  for (const t of tris)
    t.ns = t.p.map((p) => {
      const s = [0, 0, 0];
      for (const o of at.get(key(p))) if (dot(o.n, t.n) > CREASE) for (let i = 0; i < 3; i++) s[i] += o.big[i];
      return unit(s);
    });
}

// ---------- files ----------
const MM = 0.001; // glTF counts in metres, with Y up
const turn = ([x, y, z]) => [x, z, -y];
const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export function toGlb(parts) {
  const chunks = [];
  let size = 0;
  const gltf = { asset: { version: "2.0", generator: "Chatforce" }, scene: 0, scenes: [{ nodes: [] }], nodes: [], meshes: [], materials: [], accessors: [], bufferViews: [], buffers: [] };
  const extensions = new Set();
  const accessor = (values, type, target, box) => {
    const data = type === "SCALAR" ? new Uint32Array(values) : new Float32Array(values);
    const width = type === "VEC3" ? 3 : 1;
    gltf.bufferViews.push({ buffer: 0, byteOffset: size, byteLength: data.byteLength, target });
    chunks.push(Buffer.from(data.buffer));
    size += data.byteLength;
    const edge = (f) => [0, 1, 2].map((i) => values.reduce((m, v, j) => (j % 3 === i ? f(m, Math.fround(v)) : m), f === Math.min ? Infinity : -Infinity));
    gltf.accessors.push({ bufferView: gltf.bufferViews.length - 1, componentType: type === "SCALAR" ? 5125 : 5126, count: values.length / width, type, ...(box ? { min: edge(Math.min), max: edge(Math.max) } : {}) });
    return gltf.accessors.length - 1;
  };
  for (const { name, tris, look } of parts) {
    const seen = new Map();
    const pos = [], nor = [], idx = [];
    for (const t of tris) t.p.forEach((p, i) => {
      const a = turn(p).map((x) => x * MM), b = turn(t.ns[i]);
      const k = [...a.map((x) => x.toFixed(7)), ...b.map((x) => x.toFixed(3))].join();
      if (!seen.has(k)) seen.set(k, pos.push(...a) / 3 - 1), nor.push(...b);
      idx.push(seen.get(k));
    });
    const [r, g, b, a = 1] = look.color;
    const m = { name, pbrMetallicRoughness: { baseColorFactor: [linear(r), linear(g), linear(b), a], metallicFactor: look.metalness, roughnessFactor: look.roughness }, ...(a < 1 ? { alphaMode: "BLEND" } : {}) };
    if (look.emissive) m.emissiveFactor = look.emissive.slice(0, 3).map(linear);
    if (look.clearcoat) extensions.add("KHR_materials_clearcoat"), (m.extensions = { KHR_materials_clearcoat: { clearcoatFactor: look.clearcoat, clearcoatRoughnessFactor: 0.15 } });
    gltf.materials.push(m);
    gltf.meshes.push({ name, primitives: [{ attributes: { POSITION: accessor(pos, "VEC3", 34962, true), NORMAL: accessor(nor, "VEC3", 34962) }, indices: accessor(idx, "SCALAR", 34963), material: gltf.materials.length - 1 }] });
    gltf.scenes[0].nodes.push(gltf.nodes.push({ name, mesh: gltf.meshes.length - 1 }) - 1);
  }
  gltf.buffers.push({ byteLength: size });
  if (extensions.size) gltf.extensionsUsed = [...extensions];
  let json = Buffer.from(JSON.stringify(gltf));
  json = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, 0x20)]);
  const head = (n, type) => {
    const b = Buffer.alloc(8);
    b.writeUInt32LE(n, 0);
    b.writeUInt32LE(type, 4);
    return b;
  };
  const top = Buffer.alloc(12);
  top.writeUInt32LE(0x46546c67, 0);
  top.writeUInt32LE(2, 4);
  top.writeUInt32LE(28 + json.length + size, 8);
  return Buffer.concat([top, head(json.length, 0x4e4f534a), json, head(size, 0x004e4942), ...chunks]);
}
export function toStl(parts) {
  const all = parts.flatMap((p) => p.tris);
  const b = Buffer.alloc(84 + all.length * 50);
  b.write("Binary STL, millimetres", 0);
  b.writeUInt32LE(all.length, 80);
  all.forEach((t, i) => [...t.n, ...t.p.flat()].forEach((x, j) => b.writeFloatLE(x, 84 + i * 50 + j * 4)));
  return b;
}

// `main` gives one solid or a list. colorize() sets a color; name, metalness, roughness, emissive and clearcoat can be
// set on a solid as plain properties; print: false keeps it out of the STL.
export function solids(result) {
  const notes = [];
  const n01 = (v, other) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : other);
  const parts = [result].flat(Infinity).filter(Boolean).flatMap((g, i) => {
    if (!geom3.isA(g)) {
      notes.push(`Item ${i + 1} is flat, so it doesn't show. Extrude it first.`);
      return [];
    }
    const tris = triangles(g);
    if (!tris.length) {
      notes.push(`Item ${i + 1} is empty.`);
      return [];
    }
    smooth(tris);
    return [{ name: String(g.name || `Part ${i + 1}`).slice(0, 60), tris, print: g.print !== false, look: { color: Array.isArray(g.color) ? g.color : [0.78, 0.79, 0.82, 1], metalness: n01(g.metalness, 0), roughness: n01(g.roughness, 0.55), emissive: Array.isArray(g.emissive) ? g.emissive : null, clearcoat: n01(g.clearcoat, 0) } }];
  });
  return { parts, notes };
}

if (import.meta.main) {
  try {
    const [file, out] = process.argv.slice(2);
    const made = load(resolve(file), dirname(resolve(file)));
    const main = typeof made === "function" ? made : made.main;
    if (typeof main !== "function") throw new Error("The file has no main: end it with module.exports = { main }.");
    const { parts, notes } = solids(await main({}));
    if (!parts.length) throw new Error(["main() gave no solid.", ...notes].join(" "));
    writeFileSync(join(out, "model.glb"), toGlb(parts));
    writeFileSync(join(out, "model.stl"), toStl(parts.filter((p) => p.print)));
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    let count = 0;
    for (const p of parts) for (const t of p.tris) {
      count++;
      for (const v of t.p) for (let i = 0; i < 3; i++) (min[i] = Math.min(min[i], v[i])), (max[i] = Math.max(max[i], v[i]));
    }
    console.log(JSON.stringify({ size: max.map((x, i) => Math.round((x - min[i]) * 10) / 10), parts: [...new Set(parts.map((p) => p.name))], triangles: count, notes }));
  } catch (e) {
    const at = e?.stack?.match(/([^\s/\\]+\.js):(\d+)/);
    console.error(`${e?.message ?? e}${at && !/solid|jscad/.test(at[1]) ? ` (${at[1]}:${Math.max(1, Number(at[2]) - 2)})` : ""}`);
    process.exit(1);
  }
}
