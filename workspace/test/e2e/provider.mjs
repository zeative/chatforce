// A stand-in for an Anthropic-compatible provider. It writes down every request (GET /seen) and answers from a script:
//   a quick reply (no tools in the request)  → a sentence, ending with [[TEAM]] when the message has the word "work"
//   a full run                               → starts a subagent on "haiku", answers the chat with a command, then finishes
const seen = [];
const event = (type, data) => `event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`;
function stream(model, block) {
  const usage = { input_tokens: 5, output_tokens: 1 };
  let out = event("message_start", { message: { id: `msg_${seen.length}`, type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage } });
  if (block.text) {
    out += event("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
    for (const w of block.text.split(/(?<= )/)) out += event("content_block_delta", { index: 0, delta: { type: "text_delta", text: w } });
  } else {
    out += event("content_block_start", { index: 0, content_block: { type: "tool_use", id: `toolu_${seen.length}`, name: block.name, input: {} } });
    out += event("content_block_delta", { index: 0, delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) } });
  }
  out += event("content_block_stop", { index: 0 }) + event("message_delta", { delta: { stop_reason: block.text ? "end_turn" : "tool_use", stop_sequence: null }, usage }) + event("message_stop", {});
  return new Response(out, { headers: { "Content-Type": "text/event-stream" } });
}
Bun.serve({
  port: 8787,
  hostname: process.env.HOST ?? "127.0.0.1",
  idleTimeout: 60,
  async fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/seen") return Response.json(seen);
    const body = await req.json().catch(() => ({}));
    seen.push({ path, headers: Object.fromEntries(req.headers), model: body.model ?? null, tools: body.tools?.length ?? 0 });
    if (path !== "/v1/messages") return new Response("", { status: 404 });
    if (req.headers.get("x-api-key") !== "e2e-right-key-0123456789") return Response.json({ type: "error", error: { type: "authentication_error", message: "wrong key" } }, { status: 401 });
    if (!body.stream) return Response.json({ id: "msg", type: "message", role: "assistant", model: body.model, content: [{ type: "text", text: "OK" }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: 5, output_tokens: 1 } });
    const all = JSON.stringify(body.messages);
    if (!body.tools?.length) return stream(body.model, { text: /Newest message from [^:]*:[^]{0,40}work/.test(all) ? "On it. [[TEAM]]" : "Hello from the provider." });
    if (all.includes("SUBAGENT-TASK") && !all.includes("Messages for you")) return stream(body.model, { text: "subagent done" });
    const step = (all.match(/"tool_result"/g) ?? []).length;
    const agent = body.tools.find((t) => t.name === "Task" || t.name === "Agent")?.name;
    if (step === 0 && agent) return stream(body.model, { name: agent, input: { description: "check", prompt: "SUBAGENT-TASK: say done", subagent_type: "general-purpose", model: "haiku", run_in_background: false } });
    const told = body.messages.flatMap((m) => (typeof m.content === "string" ? [m.content] : m.content.map((c) => c.text ?? ""))).join("\n");
    const reply = told.match(/bun "([^"]+webchat\.mjs)" (reply \S+|post \S+)/);
    if (step <= 1 && reply) return stream(body.model, { name: "Bash", input: { command: `bun "${reply[1]}" ${reply[2]} "Finished by the provider's model"`, description: "Answer" } });
    return stream(body.model, { text: "Done." });
  },
});
console.log("provider up");
