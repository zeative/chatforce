// What reaches a file that the web app shows: no secret value, however it is written, and whatever pieces it comes in.
import { test, expect, beforeEach, afterEach } from "bun:test";
import { tempHome, manager } from "./helpers.mjs";

let h, m;
const PEM = `-----BEGIN PRIVATE KEY-----\n${"MIIEvQIBADANBgkqhkiG9w0BAQEFAASC\n".repeat(3)}-----END PRIVATE KEY-----\n`;
const ACCOUNT = JSON.stringify({ type: "service_account", project_id: "kite", private_key_id: "9f3a7c1e4b6d8f2a0c5e7b9d1f3a5c7e", private_key: PEM, client_email: "x@kite.iam.example" });
beforeEach(async () => {
  h = tempHome();
  m = manager(h);
  for (const [name, value] of Object.entries({ PLAIN: "plain-secret-value-1", DB_PASSWORD: 'pa"ss\\word-long', ACCOUNT, DATABASE: "postgres://app:db-pass-0001@db/x", LONGER: "plain-secret-value-1-and-more", SPACED: "correct horse battery" })) await m.ops["secret.set"]({ name, value });
});
afterEach(() => h.end());
const result = (content) => JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t", content }] } });
const piece = (text, field = "text", more = {}) => JSON.stringify({ type: "stream_event", event: { type: "content_block_delta", index: 0, delta: { type: { text: "text_delta", thinking: "thinking_delta", partial_json: "input_json_delta" }[field], [field]: text } }, ...more });
const stop = JSON.stringify({ type: "stream_event", event: { type: "content_block_stop", index: 0 } });
const joined = (lines, field = "text") => lines.map((l) => JSON.parse(l).event?.delta?.[field] ?? "").join("");

test("in a tool's output: plain, with a quote in it, a whole service account, a part of one, JSON inside JSON", () => {
  const mask = m.liveMask();
  for (const text of ["K=plain-secret-value-1", 'DB=pa"ss\\word-long', `KEY=${ACCOUNT}`, JSON.stringify(JSON.parse(ACCOUNT), null, 2), PEM, PEM.split("\n")[1], JSON.stringify({ env: { ACCOUNT, DB: 'pa"ss\\word-long' } }), JSON.stringify(JSON.stringify({ DB: 'pa"ss\\word-long' })), "the password is db-pass-0001", encodeURIComponent('pa"ss\\word-long')]) {
    const [line, ...rest] = mask.line(result(text));
    expect(rest).toEqual([]);
    const shown = JSON.parse(line).message.content[0].content; // still JSON
    expect(shown).toContain("[secret]");
    expect(shown).not.toMatch(/plain-secret|word-long|MIIEvQ|9f3a7c1e|db-pass|PRIVATE KEY-----\n/);
  }
  expect(mask.line("Error: bad key plain-secret-value-1")).toEqual(["Error: bad key [secret]"]);
  // As an object in a command's input, not as text.
  const [line] = mask.line(JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", input: JSON.parse(ACCOUNT) }] } }));
  expect(JSON.parse(line).message.content[0].input).toMatchObject({ type: "service_account", project_id: "kite", private_key: "[secret]" });
});

test("streamed in pieces of any size, a key never gets through, and nothing else is lost", () => {
  const texts = [
    ["The key is plain-secret-value-1. Done.", "The key is [secret]. Done."],
    ["plain-secret-value-1", "[secret]"],
    ["It says plain-secret-value-1-and-moreover, or plain-secret-value-1-and-more", "It says [secret]over, or [secret]"],
    ["Say correct horse battery now, or correct horse and correct horse", "Say [secret] now, or correct horse and correct horse"],
    [`Key: ${ACCOUNT} end`, "Key: [secret] end"],
    [`${PEM}ok`, "[secret]ok"],
    ["unknown sk-ant-api03-ABCdef0123456789xyz and ghp_ABCdef0123456789xyz", "unknown [secret] and [secret]"],
    ["plain-secret-valu", "plain-secret-valu"],
    ["日本語のテキスト、plain-secret-value-1です。", "日本語のテキスト、[secret]です。"],
  ];
  for (const [text, want] of texts)
    for (const size of [1, 2, 3, 7, 19, 50, 5000]) {
      const mask = m.liveMask();
      const out = [];
      for (let i = 0; i < text.length; i += size) out.push(...mask.line(piece(text.slice(i, i + size))));
      out.push(...mask.line(stop));
      expect(joined(out)).toBe(want);
      expect(JSON.parse(out.at(-1)).event.type).toBe("content_block_stop");
    }
});

test("ordinary text isn't held up for longer than a word", () => {
  const mask = m.liveMask();
  expect(joined(mask.line(piece("Hello there, how")))).toBe("Hello there, ");
  expect(joined(mask.line(piece(" are you?")))).toBe("how are you?");
});

test("a command being typed, two texts at once, and a run that is cut off", () => {
  const mask = m.liveMask();
  const sub = { parent_tool_use_id: "toolu_1" };
  const out = [...mask.line(piece('{"command":"echo pa\\"ss\\\\', "partial_json")), ...mask.line(piece("plain-secret-", "text", sub)), ...mask.line(piece('word-long"}', "partial_json"))];
  expect(joined(out, "partial_json") + joined(out)).not.toMatch(/pa\\|word-long|plain-/);
  const rest = mask.end();
  expect(rest).toHaveLength(1);
  expect(joined([...out, ...rest], "partial_json")).toBe('{"command":"echo [secret]"}');
  expect(joined([...out, ...rest])).toBe("plain-secret-");
  expect(mask.end()).toEqual([]);
});

test("a key that was added a moment ago is known", async () => {
  expect(m.redact("new-key-value-9")).toBe("new-key-value-9");
  await m.ops["secret.set"]({ name: "NEW", value: "new-key-value-9" }).catch(() => {});
  await m.ops["secret.set"]({ name: "NEW_KEY", value: "new-key-value-9" });
  expect(m.redact("new-key-value-9")).toBe("[secret]");
  expect(m.redactDeep({ a: ["new-key-value-9", 1, null], b: { c: true } })).toEqual({ a: ["[secret]", 1, null], b: { c: true } });
});
