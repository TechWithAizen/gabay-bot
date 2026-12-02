# NEW GEN CITY RP — Discord Remote Moderation Bot

Ban, unban, kick, comserve, uncomserve, and check players directly from Discord — **even when 0 staff are online in-game** (or when the target player is offline).

## Slash Commands
- `/ban <player> <reason>` — Permanently bans the player (DataStore + instant kick in all live servers)
- `/unban <player>` — Removes permanent ban
- `/kick <player> [reason]` — Kicks the player from live servers
- `/comserve <player> <amount> <reason>` — Gives Community Service (DataStore + instant teleport in live servers)
- `/uncomserve <player>` — Releases player from Community Service
- `/check <player>` — Checks a player's current Ban and Community Service status

*(For `<player>`, you can enter either a Roblox **Username** or **UserId**.)*

---

## Setup Guide (3 Minutes)

### 1. Install Node.js
Download and install **Node.js LTS** from https://nodejs.org/

### 2. Create Your Discord Bot
1. Go to https://discord.com/developers/applications → **New Application**
2. Copy **Application ID** → paste into `.env` as `DISCORD_CLIENT_ID`
3. Open **Bot** tab → **Reset Token** → copy token → paste into `.env` as `DISCORD_TOKEN`
4. Open **OAuth2 → URL Generator**:
   - Scopes: `bot`, `applications.commands`
   - Permissions: `Send Messages`, `Embed Links`
   - Open the generated URL to invite the bot to your Discord server
5. In Discord (enable Developer Mode in Settings → Advanced):
   - Right-click your server → **Copy Server ID** → paste into `DISCORD_GUILD_ID`
   - Right-click your Staff Role(s) → **Copy Role ID** → paste into `STAFF_ROLE_IDS` (comma-separated if multiple)

### 3. Create Your Roblox Open Cloud API Key
1. Go to https://create.roblox.com/dashboard/credentials → **Create API Key**
2. Under **Access Permissions**:
   - Add **Messaging Service** → select **`{!} NEW GEN CITY RP`** (`UniverseId: 10775520383`) → check **Publish**
   - Add **Data Stores** → select **`{!} NEW GEN CITY RP`** (`UniverseId: 10775520383`) → check **Read**, **Create**, **Update**
3. Under **Security** → Add your IP (or `0.0.0.0/0` if hosting on a cloud server with dynamic IP)
4. Click **Save & Generate Key** → paste into `.env` as `ROBLOX_API_KEY`

### 4. Publish Your Roblox Place & Run the Bot
1. **Publish** your Roblox Studio place so `ServerScriptService.DiscordRemoteModeration` and the updated `CommunityServiceServer` go live.
2. Double-click **`start.bat`** inside `C:\Users\user\Documents\DCBot`!
   - It automatically runs `npm install`, registers all slash commands, and launches the bot.
