// github-key.mjs — Git asks this for the sign-in to GitHub: the account that was connected in Settings, or else the one
// GitHub's own program (gh) is signed in with (see gitEnv in code.mjs). A credential helper as Git knows them: `get`
// answers, the rest is ignored.
//   bun github-key.mjs <Chatforce's folder> <1 on someone's own computer, or 0> get
import { existsSync } from "node:fs";
import { spawnSync } from "node:child_process";

const [root, local, op] = process.argv.slice(2);
const asked = await new Response(Bun.stdin.stream()).text();
if (op === "get" && /^host=github\.com$/m.test(asked)) {
  Object.assign(process.env, { CF_HOME: root, CF_LOCAL: local });
  const { GITHUB, manager } = await import("./lib.mjs");
  const { which } = await import("./os.mjs");
  const token = (existsSync(GITHUB) && manager().secrets().GITHUB_PERSONAL_ACCESS_TOKEN) || spawnSync(which("gh") ?? "gh", ["auth", "token"], { encoding: "utf8", windowsHide: true, timeout: 10_000 }).stdout?.trim();
  if (token) console.log(`username=x-access-token\npassword=${token}`);
}
