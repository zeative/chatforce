// Shared by the tests: a throwaway home folder with a small team, and a .tar.gz builder for skill imports.
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { gzipSync } from "node:zlib";
import { createManager } from "../tools/manage.mjs";

export function tempHome() {
  const home = mkdtempSync(join(tmpdir(), "chatforce-"));
  for (const d of ["workspace", "agents", "projects/site", "hq-outbox/settings"]) mkdirSync(join(home, d), { recursive: true });
  const put = (file, value) => writeFileSync(join(home, file), typeof value === "string" ? value : JSON.stringify(value, null, 2));
  put("workspace/team.json", {
    manager: { name: "Manager 🧭", agent: false, role: "Takes orders." },
    ceo: { name: "CEO 👔", agent: true, role: "Leads." },
    designer: { name: "Designer 🎨", agent: true, role: "Designs.", custom: "kept" },
    qa: { name: "QA 🧪", agent: true, role: "Tests.", model: "sonnet" },
  });
  put("workspace/config.json", { company: "Kite Labs", owner: { title: "Boss" }, language: "English", lead: "ceo" });
  put("workspace/.mcp.json", { mcpServers: {} });
  put("projects/site/project.json", { slug: "site", name: "Site", status: "active", tasks: [] });
  return {
    home, put,
    read: (file) => readFileSync(join(home, file), "utf8"),
    json: (file) => JSON.parse(readFileSync(join(home, file), "utf8")),
    end: () => rmSync(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 }),
  };
}
export const manager = (h, more = {}) => createManager({ home: h.home, claudeLogin: () => null, ...more });

export const PROVIDER = {
  catalog: "openrouter", name: "OpenRouter",
  env: { ANTHROPIC_BASE_URL: "https://openrouter.example/api", ANTHROPIC_AUTH_TOKEN: "${OPENROUTER_API_KEY}" },
  secrets: { OPENROUTER_API_KEY: "or-secret-value-123" },
  models: [{ id: "z-ai/glm-5", label: "GLM-5" }, { id: "qwen/qwen-4", label: "Qwen 4" }],
};

// entries: [{ path, text?, type?, link?, mode? }], all under GitHub's one top folder.
export function tarball(entries) {
  const blocks = [];
  for (const { path, text = "", type = "0", link = "", mode = 0o644 } of entries) {
    const h = Buffer.alloc(512);
    const data = Buffer.from(text);
    h.write(path, 0, 100);
    h.write(`${mode.toString(8).padStart(7, "0")}\0`, 100);
    h.write("0000000\0", 108);
    h.write("0000000\0", 116);
    h.write(`${data.length.toString(8).padStart(11, "0")}\0`, 124);
    h.write("00000000000\0", 136);
    h.write("        ", 148);
    h.write(type, 156);
    h.write(link, 157, 100);
    h.write("ustar\u000000", 257);
    h.write(`${h.reduce((a, b) => a + b, 0).toString(8).padStart(6, "0")}\0 `, 148);
    blocks.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  return gzipSync(Buffer.concat([...blocks, Buffer.alloc(1024)]));
}

// Windows has no permission bits: a person's own folder is closed to others there by itself.
export const POSIX = process.platform !== "win32";
export const modeOf = (file, mask = 0o777) => (POSIX ? statSync(file).mode & mask : null);
export const mode = (bits) => (POSIX ? bits : null);
