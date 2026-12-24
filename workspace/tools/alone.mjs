// alone.mjs — starts a tool on Windows without what else is in the environment of the agent that wants it: only what every
// program needs, and the names it is given. Elsewhere bash does the same and leaves no process in between (see ALONE in
// manage.mjs).
//   bun alone.mjs "NAME NAME" command …arguments
import { spawn } from "node:child_process";
import { baseEnv, launch } from "./os.mjs";

const [names = "", command = "", ...args] = process.argv.slice(2);
const own = Object.fromEntries(names.split(" ").filter((n) => process.env[n] !== undefined).map((n) => [n, process.env[n]]));
const [file, ...first] = launch(command);
const child = spawn(file, [...first, ...args], { env: { ...baseEnv(), ...own }, stdio: "inherit", windowsHide: true });
child.on("error", (e) => {
  console.error(e.code === "ENOENT" ? `Can't find the command ${command}.` : e.message);
  process.exit(127);
});
child.on("exit", (code) => process.exit(code ?? 1));
