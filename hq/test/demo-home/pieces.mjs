#!/usr/bin/env bun
// Puts the sample pieces of Kite Labs (pieces/) into a demo home, as the team would: written into a project's folder,
// looked at in this computer's browser when there is one, and shown in the project's channel.
//
//   bun pieces.mjs <folder> [project]     the folder make.mjs wrote; the project is brand-refresh unless you say so
import { cpSync, existsSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const TOOL = join(HERE, "../../../workspace/tools/piece.mjs");
const SHOW = {
  abroad: ["writer", "Two pages on shipping to Norway and Switzerland. They end with one question for you."],
  spring: ["ceo", "The spring plan in five slides."],
  winder: ["designer", "A hand winder that prints flat, without supports."],
  wind: ["frontend", "The wind map moves. Tap a spot to see how it blows there."],
  landing: ["designer", "Three boards of the landing page. The wind picker is the way in, so it comes before any kite."],
};
const [folder, project = "brand-refresh"] = process.argv.slice(2);
if (!folder || !existsSync(join(folder, "projects", project))) {
  console.error("Usage: bun pieces.mjs <folder> [project]     (write the folder with make.mjs first)");
  process.exit(1);
}
const home = resolve(folder);
const run = (agent, ...args) => {
  const r = Bun.spawnSync([process.execPath, TOOL, ...args, "--project", project], { env: { ...process.env, CF_HOME: home, CF_WORKSPACE: join(home, "workspace"), CF_AGENT: agent }, stdout: "pipe", stderr: "pipe" });
  if (r.exitCode) throw new Error(r.stderr.toString() || r.stdout.toString());
  return r.stdout.toString().trim();
};
for (const id of Object.keys(SHOW).filter((x) => readdirSync(join(HERE, "pieces")).includes(x))) {
  const [agent, text] = SHOW[id];
  cpSync(join(HERE, "pieces", id), join(home, "projects", project, "pieces", id), { recursive: true });
  run(agent, "look", id);
  console.log(run(agent, "show", id, text));
}
