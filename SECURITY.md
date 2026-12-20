# Security

## Reporting a vulnerability

Please do not open a public issue. Use GitHub's private vulnerability reporting (**Security → Report a vulnerability** on this repository). We aim to reply within a week.

## The threat model in short

Chatforce runs AI agents that write and run code on your machine, unattended. Treat the agent container as an untrusted workload.

- **The container is the sandbox.** Agents run with broad permissions inside it. Run it on a machine (or VM) dedicated to it, as a non-root user (the image does this), and never mount the Docker socket or host folders you care about.
- **Least privilege for credentials.** The agents can use every credential in the container: the GitHub login, secrets in `~/.config/chatforce/secrets.env`, MCP server keys. Use tokens scoped to what the team needs, and rotate them if something goes wrong.
- **The Discord bot token** is written only to the Discord plugin's own file (mode 600) and removed from the environment. Background services, and the agent runs they start, get a clean environment without it.
- **Who can give orders.** Only Discord accounts paired with the Manager (`/discord:access`) can talk to it. Anyone who can post in a paired channel can direct the team, so keep the server private.
- **Prompt injection.** Agents read web pages, issues and files written by others. Do not give the team credentials or access you would not give a new contractor.
- **Limits.** Parallel runs, run time, free RAM and wake budgets are capped in `config.json`, and `bun tools/agent.mjs stop` is an emergency brake.

## HQ

- Serve HQ over HTTPS only (behind a reverse proxy). Leave `HQ_INSECURE_COOKIE` empty in that case.
- Use a long, random `HQ_PASSWORD`. HQ only reads the agents' data; the one thing it writes is the chat outbox.
