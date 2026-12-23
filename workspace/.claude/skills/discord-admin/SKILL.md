---
name: discord-admin
description: Arrange the owner's Discord server (categories, channels, topics, roles) with tools/discord.mjs. Use it when the owner asks to set up, tidy, create, rename, move or delete channels, categories or roles.
---

# Discord admin

Run every command from `~/workspace`. Channels and categories can be given by ID or by name.

```bash
bun tools/discord.mjs check                                   # the bot and the server
bun tools/discord.mjs list                                    # the channel tree (always start here)
bun tools/discord.mjs roles                                   # roles
bun tools/discord.mjs create text "name" --parent "CHATFORCE" --topic "..." --reason "..."
bun tools/discord.mjs create category "DESIGN" --reason "..."
bun tools/discord.mjs create voice "Meeting" --parent "CHATFORCE"
bun tools/discord.mjs create text "secret" --parent "CHATFORCE" --private      # ask the owner first
bun tools/discord.mjs rename <channel> "new-name"
bun tools/discord.mjs topic <channel> "new topic"
bun tools/discord.mjs move <channel> "PROJECTS"                         # or: none
bun tools/discord.mjs delete <channel> --yes                            # ask the owner first
bun tools/discord.mjs create-role "Designer" --color "#22c55e" --hoist
bun tools/discord.mjs assign-role <userId> <roleId>                     # ask the owner first
bun tools/discord.mjs apply layouts/<file>.json --dry-run
bun tools/discord.mjs apply layouts/<file>.json
bun tools/discord.mjs say manager "text" --channel reports              # post as a team member (webhook)
bun tools/discord.mjs say manager "text" --reply <channelId>/<msgId> --file shot.png
bun tools/discord.mjs read <channel> --limit 20                         # includes other members' posts
bun tools/discord.mjs members                                           # members from team.json
```

## Workflow

- To set up or tidy the server: `list` → write a layout JSON in `layouts/` → `apply --dry-run` → send the owner a
  summary → `apply` once they agree.
- `apply` only adds things and updates topics; it never deletes. For channels that are no longer used, suggest
  `move` or `delete` one at a time and ask first.
- Discord lowercases text channel names and turns spaces into `-`.

## Layout format

```json
{
  "roles": [{ "name": "Team", "color": "#3b82f6", "hoist": true, "mentionable": true }],
  "categories": [
    {
      "name": "CHATFORCE",
      "private": false,
      "channels": [{ "name": "commands", "type": "text", "topic": "..." }]
    }
  ]
}
```

Channel types: `text`, `voice`, `announcement`, `stage`, `forum`, `category`.
(`announcement`, `stage` and `forum` need the server's Community features.)

## Errors

- `403 Missing Permissions`: the bot lacks Manage Channels or Manage Roles, or its role sits below the role it is
  changing. Ask the owner to move the bot's role up in Server Settings → Roles.
- `DISCORD_GUILD_ID is not set`: ask the owner to fill in `~/workspace/.env`.
