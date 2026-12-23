# Security

## Reporting a vulnerability

Please do not open a public issue. Use GitHub's private vulnerability reporting (**Security → Report a vulnerability** on this repository). We aim to reply within a week.

## The one thing to know

**Whoever is signed in to Chatforce can run code in the agent container.** That is what it is for: an order makes agents write and run programs, and Settings can add a tool that is a command. So your password is worth as much as a shell in that container, with every key you gave the team.

It is not a shell on your computer. The container runs as a normal user, without the Docker socket and without your folders. But it can use your network and the internet, and everything in its own volume.

What follows from that:

- **Chatforce listens on this computer only** unless you change it. Open it through an SSH tunnel, a private network, or HTTPS with a reverse proxy. Never over plain http on the internet.
- **Use a long password**, and don't share it with someone who shouldn't have a shell there. There is one owner and no smaller role. Settings lists the devices that are signed in and can sign them out. A phone you pair is one of them.
- **Before a password is chosen**, Chatforce asks for a setup code that is only in its log. Someone who can read the log could claim the installation.

## What protects what

- **The container is the sandbox.** Agents work without asking permission for each step. Runs on Claude models use Claude Code's auto mode, where a second model reviews risky actions. Other models can't do that review, so their runs go without it. **The Manager on Discord goes without it too:** that session runs all day with nobody there to answer a question, so it starts with Claude Code's permission checks off. It is also the one that reads what others write in your server. Without Discord there is no such session. In every case, treat the container as an untrusted workload: a machine or VM of its own if the data around it matters, never the Docker socket, never a folder you care about mounted into it.
- **Keys** are in one file, `~/.config/chatforce/secrets.env` in the agents' volume, readable by the agents' user. The web app shows names, never values. A key you type into a header, an address, a command or its variables is recognised and moved to that file; for anything unusual, use the key field or Secrets, which never guess.
- **Logs.** Work logs, results of runs and what the web app mirrors into a chat have the values taken out, also when they are printed as JSON or arrive in pieces. That catches accidents. A key an agent prints in another form (encoded, or a letter at a time) gets through, and values shorter than 8 characters are not looked for. Claude Code's own session files in `~/.claude` are not cleaned.
- **A provider's key goes to that provider only.** Each run starts with an environment without any provider's credentials, then gets the one it uses. The address of a provider or a tool can't be changed in Settings without entering its key again.
- **A tool that is a command** is started with its own keys and none of the run's others, in members' runs and in the Manager's session. A key you put in the command itself, as an argument, is visible to other programs in the container while it runs; put it under Environment if the tool can read it there.
- **What an agent can reach.** A run's environment has its own provider's key, the keys of the tools its member may use, and the secrets you added for the team's work. This keeps honest mistakes small. It is not a wall between agents: they are the same user in the same container, so an agent or a tool that goes looking can read the file. Only give the team keys you would give a new contractor, scoped to what they need, and replace them if something goes wrong.
- **The web app and the agents are on separate networks.** They share files, not a connection, so an agent can't try passwords there. With Docker Desktop an agent can still reach ports of your own computer, the web app's among them.
- **The desktop app** shows your server's page and gives it a short list of things to ask for (a notification, the number on the icon, the window, updates). Only the address you connected to can ask; it can't read files or run anything on your computer. Updates are installed only when they are signed with the project's key.
- **The web app** reads the agents' files read-only and can write to the outbox and its own state. The services accept a fixed list of changes and check each one again.

## Where orders come from

- Chatforce itself, on the web, the desktop and the phone, from whoever is signed in.
- Discord, if you connect it, from the accounts paired with the Manager. When you connect a server in Settings, its owner is added; disconnect it or connect another, and that account is removed again. Accounts you paired yourself stay until you remove them. Who wrote a message is decided by account and message ID, never by a name. Everyone else's messages are data. Keep the server private all the same: agents read what is written there.
- **Prompt injection.** Agents read web pages, issues, files and tool results written by others, and any of those can try to give orders. The agents are told not to follow them; no instruction makes that certain. Limits on what they can reach are what counts.

## Tools and skills from others

A tool that is a command runs a program in the container, and a skill can tell agents to run its scripts. Add the ones you trust. Skills are imported from public GitHub repositories only, without links or hidden files, and an import only ever replaces its own earlier copy: never a skill you wrote, one from another repository, or one you changed since.

## Claude accounts

A Claude subscription is used only by signing in to Claude Code itself, inside the container. Chatforce has no field for a Claude account token and refuses to save one.

## Limits

Runs at the same time, run time, free memory, load and wake-ups are limited in Settings → Runs, and **Pause new runs** there does what it says. `docker compose exec -w /home/agent/workspace chatforce bun tools/agent.mjs stop` also ends the runs at work.
