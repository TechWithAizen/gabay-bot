require("dotenv").config();
const http = require("http");
const { Client, GatewayIntentBits, EmbedBuilder, PermissionFlagsBits, ActivityType } = require("discord.js");
const roblox = require("./robloxApi");
const { deployCommands } = require("./deploy-commands");

const DISCORD_TOKEN = process.env.DISCORD_TOKEN;
const DISCORD_GUILD_ID = (process.env.DISCORD_GUILD_ID || "").trim();
const OWNER_DISCORD_ID = (process.env.OWNER_DISCORD_ID || "").trim();
const LOG_WEBHOOK_URL = process.env.LOG_WEBHOOK_URL || "";
const STAFF_ROLE_IDS = (process.env.STAFF_ROLE_IDS || "")
  .split(",")
  .map((id) => id.trim())
  .filter(Boolean);

if (!DISCORD_TOKEN || DISCORD_TOKEN.includes("PASTE_YOUR_")) {
  console.error("ERROR: DISCORD_TOKEN is not set. Add it in Railway/Render Environment Variables or .env");
  process.exit(1);
}

if (process.env.PORT) {
  const port = Number(process.env.PORT);
  http
    .createServer((req, res) => {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("NEW GEN CITY RP Discord Mod Bot is running.\n");
    })
    .listen(port, "0.0.0.0", () => {
      console.log(`[Health] HTTP server listening on port ${port}`);
    });
}

const intents = [GatewayIntentBits.Guilds];
if (OWNER_DISCORD_ID) {
  intents.push(GatewayIntentBits.GuildPresences, GatewayIntentBits.GuildMembers);
}

const client = new Client({ intents });
let botMirroredOnline = true;

function hasStaffPermission(interaction) {
  if (!interaction.member) return false;
  if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
    return true;
  }
  if (STAFF_ROLE_IDS.length > 0) {
    const memberRoles = interaction.member.roles;
    if (memberRoles && memberRoles.cache) {
      return STAFF_ROLE_IDS.some((roleId) => memberRoles.cache.has(roleId));
    }
  }
  return false;
}

async function sendAuditWebhook(embed) {
  if (!LOG_WEBHOOK_URL || LOG_WEBHOOK_URL.includes("PASTE_YOUR_")) return;
  try {
    await fetch(LOG_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: "NEW GEN CITY | Discord Mod Bot",
        embeds: [embed.toJSON()],
      }),
    });
  } catch (err) {
    console.warn("[AuditWebhook] Failed to send log:", err.message);
  }
}

async function updateBotPresence() {
  if (!client.user) return;
  if (OWNER_DISCORD_ID && !botMirroredOnline) {
    client.user.setStatus("invisible");
    return;
  }
  try {
    const stats = await roblox.getGameStats();
    const label = stats.playing === 1 ? "1 player in NEW GEN CITY" : `${stats.playing} players in NEW GEN CITY`;
    client.user.setPresence({
      status: "online",
      activities: [{ name: label, type: ActivityType.Watching }],
    });
  } catch (err) {
    console.warn("[Presence] Could not refresh player count:", err.message);
  }
}

function applyOwnerStatus(status) {
  const isOwnerOnline = status === "online" || status === "idle" || status === "dnd";
  botMirroredOnline = isOwnerOnline;
  if (!client.user) return;
  if (isOwnerOnline) {
    console.log(`[Mirror] Owner is ${status} -> Setting bot ONLINE`);
    updateBotPresence();
  } else {
    console.log(`[Mirror] Owner is ${status || "offline"} -> Setting bot INVISIBLE (appears offline)`);
    client.user.setPresence({ status: "invisible", activities: [] });
  }
}

client.once("ready", async () => {
  console.log(`Logged in as ${client.user.tag} — Ready for NEW GEN CITY RP moderation!`);

  if (OWNER_DISCORD_ID) {
    try {
      const guild =
        (DISCORD_GUILD_ID && client.guilds.cache.get(DISCORD_GUILD_ID)) ||
        client.guilds.cache.first();
      if (guild) {
        const member = await guild.members.fetch({ user: OWNER_DISCORD_ID, withPresences: true }).catch(() => null);
        applyOwnerStatus(member?.presence?.status || "offline");
      }
    } catch (err) {
      console.warn("[Mirror] Initial owner status check failed:", err.message);
    }
  } else {
    updateBotPresence();
  }

  setInterval(updateBotPresence, 60 * 1000);
});

client.on("presenceUpdate", (_oldPresence, newPresence) => {
  if (!OWNER_DISCORD_ID || !newPresence) return;
  if (newPresence.userId !== OWNER_DISCORD_ID) return;
  applyOwnerStatus(newPresence.status);
});

client.on("interactionCreate", async (interaction) => {
  if (!interaction.isChatInputCommand()) return;

  const cmd = interaction.commandName;

  if (cmd === "players") {
    await interaction.deferReply();
    try {
      const stats = await roblox.getGameStats();
      const serverLines =
        stats.servers.length > 0
          ? stats.servers
              .slice(0, 10)
              .map(
                (s, idx) =>
                  `**Server #${idx + 1}** — \`${s.playing}/${s.maxPlayers}\` players` +
                  (s.ping ? ` • \`${s.ping}ms\`` : "")
              )
              .join("\n")
          : "*No active public servers right now.*";

      const embed = new EmbedBuilder()
        .setTitle(`🌆 ${stats.name} — LIVE PLAYERS`)
        .setURL(`https://www.roblox.com/games/${stats.placeId}`)
        .setColor(stats.playing > 0 ? 0x10b981 : 0x64748b)
        .addFields(
          { name: "Players Online", value: `🟢 **${stats.playing.toLocaleString()}**`, inline: true },
          { name: "Active Servers", value: `🖥️ **${stats.servers.length}**`, inline: true },
          { name: "Total Visits", value: `📈 **${stats.visits.toLocaleString()}**`, inline: true },
          { name: "Live Public Servers", value: serverLines, inline: false }
        )
        .setFooter({ text: "NEW GEN CITY | LIVE SERVER TRACKER" })
        .setTimestamp();

      await interaction.editReply({ embeds: [embed] });
    } catch (err) {
      await interaction.editReply({ content: `❌ **Error:** ${err.message}` });
    }
    return;
  }

  if (!hasStaffPermission(interaction)) {
    return interaction.reply({
      content: "You do not have permission to use staff moderation commands.",
      ephemeral: true,
    });
  }

  const playerInput = interaction.options.getString("player", true);
  const staffLabel = `${interaction.user.username} (Discord)`;

  await interaction.deferReply();

  try {
    const target = await roblox.resolveRobloxUser(playerInput);
    const profileLink = `[${target.displayName} (@${target.name})](https://www.roblox.com/users/${target.id}/profile)`;

    if (cmd === "globalban") {
      const reason = interaction.options.getString("reason", true);
      const res = await roblox.globalBanPlayer(target, reason, staffLabel);

      const embed = new EmbedBuilder()
        .setTitle("🔨 GLOBAL BAN (PERMANENT)")
        .setColor(0xdc2626)
        .addFields(
          { name: "Player", value: `${profileLink}\nUserId: \`${target.id}\``, inline: true },
          { name: "Staff", value: `<@${interaction.user.id}> (\`${interaction.user.username}\`)`, inline: true },
          { name: "Reason", value: reason, inline: false },
          {
            name: "Delivery",
            value: `DataStore Saved: ${res.saved ? "✅" : "⚙️ (Live Server)"} | Live Server Kick: ${res.liveBroadcast ? `✅ ${res.liveMethod || "Instant"}` : "⚠️ (Will apply on next join)"}`,
            inline: false,
          }
        )
        .setFooter({ text: "NEW GEN CITY | DISCORD REMOTE MODERATION" })
        .setTimestamp();

      if (target.avatarUrl) embed.setThumbnail(target.avatarUrl);
      await interaction.editReply({ embeds: [embed] });
      await sendAuditWebhook(embed);
    } else if (cmd === "timeban") {
      const durationInput = interaction.options.getString("duration", true);
      const reason = interaction.options.getString("reason", true);
      const seconds = roblox.parseDuration(durationInput);
      const prettyDur = roblox.formatDuration(seconds);

      const res = await roblox.timeBanPlayer(target, seconds, reason, staffLabel);

      const embed = new EmbedBuilder()
        .setTitle("⏳ TIME BAN APPLIED")
        .setColor(0xf97316)
        .addFields(
          { name: "Player", value: `${profileLink}\nUserId: \`${target.id}\``, inline: true },
          { name: "Duration", value: `\`${prettyDur}\`\nExpires <t:${res.expiresAt}:R>`, inline: true },
          { name: "Staff", value: `<@${interaction.user.id}> (\`${interaction.user.username}\`)`, inline: true },
          { name: "Reason", value: reason, inline: false },
          {
            name: "Delivery",
            value: `DataStore Saved: ${res.saved ? "✅" : "⚙️ (Live Server)"} | Live Server Kick: ${res.liveBroadcast ? `✅ ${res.liveMethod || "Instant"}` : "⚠️ (Will apply on next join)"}`,
            inline: false,
          }
        )
        .setFooter({ text: "NEW GEN CITY | DISCORD REMOTE MODERATION" })
        .setTimestamp();

      if (target.avatarUrl) embed.setThumbnail(target.avatarUrl);
      await interaction.editReply({ embeds: [embed] });
      await sendAuditWebhook(embed);
    } else if (cmd === "serverban") {
      const reason = interaction.options.getString("reason", true);
      await roblox.serverBanPlayer(target, reason, staffLabel);

      const embed = new EmbedBuilder()
        .setTitle("🚫 SERVER BAN (CURRENT SERVER ONLY)")
        .setColor(0xeab308)
        .addFields(
          { name: "Player", value: `${profileLink}\nUserId: \`${target.id}\``, inline: true },
          { name: "Staff", value: `<@${interaction.user.id}> (\`${interaction.user.username}\`)`, inline: true },
          { name: "Reason", value: reason, inline: false },
          {
            name: "Scope",
            value: "Kicked & blocked from rejoining their current server instance only (can still join other servers).",
            inline: false,
          }
        )
        .setFooter({ text: "NEW GEN CITY | DISCORD REMOTE MODERATION" })
        .setTimestamp();

      if (target.avatarUrl) embed.setThumbnail(target.avatarUrl);
      await interaction.editReply({ embeds: [embed] });
      await sendAuditWebhook(embed);
    } else if (cmd === "unban") {
      const res = await roblox.unbanPlayer(target, staffLabel);

      const embed = new EmbedBuilder()
        .setTitle("✅ PLAYER UNBANNED")
        .setColor(0x10b981)
        .addFields(
          { name: "Player", value: `${profileLink}\nUserId: \`${target.id}\``, inline: true },
          { name: "Staff", value: `<@${interaction.user.id}> (\`${interaction.user.username}\`)`, inline: true },
          {
            name: "Cleared",
            value: `Global/Time Ban: ✅ | Live Server Bans: ${res.liveBroadcast ? "✅" : "⚠️"}`,
            inline: false,
          }
        )
        .setFooter({ text: "NEW GEN CITY | DISCORD REMOTE MODERATION" })
        .setTimestamp();

      if (target.avatarUrl) embed.setThumbnail(target.avatarUrl);
      await interaction.editReply({ embeds: [embed] });
      await sendAuditWebhook(embed);
    } else if (cmd === "kick") {
      const reason = interaction.options.getString("reason") || "Kicked by staff";
      await roblox.kickPlayer(target, reason, staffLabel);

      const embed = new EmbedBuilder()
        .setTitle("👢 PLAYER KICKED")
        .setColor(0xf59e0b)
        .addFields(
          { name: "Player", value: `${profileLink}\nUserId: \`${target.id}\``, inline: true },
          { name: "Staff", value: `<@${interaction.user.id}> (\`${interaction.user.username}\`)`, inline: true },
          { name: "Reason", value: reason, inline: false }
        )
        .setFooter({ text: "NEW GEN CITY | DISCORD REMOTE MODERATION" })
        .setTimestamp();

      if (target.avatarUrl) embed.setThumbnail(target.avatarUrl);
      await interaction.editReply({ embeds: [embed] });
      await sendAuditWebhook(embed);
    } else if (cmd === "comserve") {
      const amount = interaction.options.getInteger("amount", true);
      const reason = interaction.options.getString("reason", true);
      const res = await roblox.comservePlayer(target, amount, reason, staffLabel);

      const embed = new EmbedBuilder()
        .setTitle("🧹 COMMUNITY SERVICE ASSIGNED")
        .setColor(0xf97316)
        .addFields(
          { name: "Player", value: `${profileLink}\nUserId: \`${target.id}\``, inline: true },
          { name: "Amount", value: `\`${amount}\` trash tasks`, inline: true },
          { name: "Staff", value: `<@${interaction.user.id}> (\`${interaction.user.username}\`)`, inline: true },
          { name: "Reason", value: reason, inline: false },
          {
            name: "Delivery",
            value: `DataStore Saved: ✅ | Live Server Teleport: ${res.liveBroadcast ? "✅" : "⚠️ (Will apply on next join)"}`,
            inline: false,
          }
        )
        .setFooter({ text: "NEW GEN CITY | DISCORD REMOTE MODERATION" })
        .setTimestamp();

      if (target.avatarUrl) embed.setThumbnail(target.avatarUrl);
      await interaction.editReply({ embeds: [embed] });
      await sendAuditWebhook(embed);
    } else if (cmd === "uncomserve") {
      const res = await roblox.uncomservePlayer(target, staffLabel);

      const embed = new EmbedBuilder()
        .setTitle("🕊️ RELEASED FROM COMMUNITY SERVICE")
        .setColor(0x22c55e)
        .addFields(
          { name: "Player", value: `${profileLink}\nUserId: \`${target.id}\``, inline: true },
          { name: "Staff", value: `<@${interaction.user.id}> (\`${interaction.user.username}\`)`, inline: true },
          {
            name: "Delivery",
            value: `DataStore Cleared: ✅ | Live Server Release: ${res.liveBroadcast ? "✅" : "⚠️"}`,
            inline: false,
          }
        )
        .setFooter({ text: "NEW GEN CITY | DISCORD REMOTE MODERATION" })
        .setTimestamp();

      if (target.avatarUrl) embed.setThumbnail(target.avatarUrl);
      await interaction.editReply({ embeds: [embed] });
      await sendAuditWebhook(embed);
    } else if (cmd === "check") {
      const { banData, csData } = await roblox.checkPlayerStatus(target);

      const nowSec = Math.floor(Date.now() / 1000);
      const expiresAt = Number(banData?.BanExpiresAt || 0);
      const isTimeBanExpired = expiresAt > 0 && nowSec >= expiresAt;
      const isBanned = Boolean(banData?.IsPlayerBanned) && !isTimeBanExpired;
      const csRemaining = Number(csData?.CS || 0);

      let banText = "🟢 Not Banned";
      if (isBanned) {
        if (expiresAt > 0) {
          banText = `🟠 **TIME BANNED** (expires <t:${expiresAt}:R>)\nReason: ${banData.BanReason || "None"}\nBy: ${banData.NameOfPersonWhoBanned || "Unknown"}`;
        } else {
          banText = `🔴 **GLOBAL BANNED (PERMANENT)**\nReason: ${banData.BanReason || "None"}\nBy: ${banData.NameOfPersonWhoBanned || "Unknown"}`;
        }
      }

      const csText =
        csRemaining > 0
          ? `🟠 **ACTIVE (${csRemaining}/${csData.CSMax || csRemaining} remaining)**\nReason: ${csData.Reason || "None"}\nBy: ${csData.Admin || "Unknown"}`
          : "🟢 No Active CS";

      const embed = new EmbedBuilder()
        .setTitle("🔍 PLAYER MODERATION STATUS")
        .setColor(isBanned ? 0xef4444 : csRemaining > 0 ? 0xf97316 : 0x3b82f6)
        .addFields(
          { name: "Player", value: `${profileLink}\nUserId: \`${target.id}\``, inline: false },
          { name: "Ban Status", value: banText, inline: true },
          { name: "Community Service", value: csText, inline: true }
        )
        .setFooter({ text: "NEW GEN CITY | DISCORD REMOTE MODERATION" })
        .setTimestamp();

      if (target.avatarUrl) embed.setThumbnail(target.avatarUrl);
      await interaction.editReply({ embeds: [embed] });
    }
  } catch (err) {
    console.error(`[Command Error] /${cmd}:`, err);
    await interaction.editReply({
      content: `❌ **Error:** ${err.message || "Something went wrong."}`,
    });
  }
});

// Auto-register slash commands on startup (ideal for Railway / Render) then login
(async () => {
  try {
    await deployCommands();
  } catch (err) {
    console.warn("[Startup] Slash command auto-deploy warning:", err.message);
  }
  await client.login(DISCORD_TOKEN);
})();
