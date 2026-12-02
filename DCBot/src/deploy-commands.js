require("dotenv").config();
const { REST, Routes, SlashCommandBuilder } = require("discord.js");

const commands = [
  new SlashCommandBuilder()
    .setName("globalban")
    .setDescription("Permanently ban a Roblox player across ALL servers (online & offline)")
    .addStringOption((opt) =>
      opt.setName("player").setDescription("Roblox username or UserId").setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName("reason").setDescription("Reason for the permanent global ban").setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("timeban")
    .setDescription("Temporarily ban a Roblox player across ALL servers (e.g. 30m, 2h, 3d, 1w)")
    .addStringOption((opt) =>
      opt.setName("player").setDescription("Roblox username or UserId").setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName("duration").setDescription("Duration (e.g. 30m, 2h, 3d, 1w, 1d12h)").setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName("reason").setDescription("Reason for the timeban").setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("serverban")
    .setDescription("Ban a Roblox player ONLY from the current server they are in")
    .addStringOption((opt) =>
      opt.setName("player").setDescription("Roblox username or UserId").setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName("reason").setDescription("Reason for the server ban").setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("unban")
    .setDescription("Unban a Roblox player (clears Global Ban, TimeBan, and Server Ban)")
    .addStringOption((opt) =>
      opt.setName("player").setDescription("Roblox username or UserId").setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("kick")
    .setDescription("Kick a Roblox player from live servers")
    .addStringOption((opt) =>
      opt.setName("player").setDescription("Roblox username or UserId").setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName("reason").setDescription("Reason for the kick").setRequired(false)
    ),

  new SlashCommandBuilder()
    .setName("comserve")
    .setDescription("Give Community Service to a Roblox player (online & offline)")
    .addStringOption((opt) =>
      opt.setName("player").setDescription("Roblox username or UserId").setRequired(true)
    )
    .addIntegerOption((opt) =>
      opt
        .setName("amount")
        .setDescription("Number of trash tasks to complete (1 - 500)")
        .setMinValue(1)
        .setMaxValue(500)
        .setRequired(true)
    )
    .addStringOption((opt) =>
      opt.setName("reason").setDescription("Reason for Community Service").setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("uncomserve")
    .setDescription("Release a Roblox player from Community Service")
    .addStringOption((opt) =>
      opt.setName("player").setDescription("Roblox username or UserId").setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("check")
    .setDescription("Check a Roblox player's Ban, TimeBan, and Community Service status")
    .addStringOption((opt) =>
      opt.setName("player").setDescription("Roblox username or UserId").setRequired(true)
    ),

  new SlashCommandBuilder()
    .setName("players")
    .setDescription("Show live player count and active servers in NEW GEN CITY RP"),
].map((cmd) => cmd.toJSON());

async function deployCommands() {
  const token = process.env.DISCORD_TOKEN;
  const clientId = process.env.DISCORD_CLIENT_ID;
  const guildId = process.env.DISCORD_GUILD_ID;

  if (!token || token.includes("PASTE_YOUR_")) {
    throw new Error("DISCORD_TOKEN is missing in environment variables.");
  }
  if (!clientId || clientId.includes("PASTE_YOUR_")) {
    throw new Error("DISCORD_CLIENT_ID is missing in environment variables.");
  }

  const rest = new REST({ version: "10" }).setToken(token);

  if (guildId && !guildId.includes("PASTE_YOUR_")) {
    console.log(`[Deploy] Registering ${commands.length} slash commands to guild ${guildId}...`);
    await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: commands });
    console.log("[Deploy] Slash commands registered instantly to your Discord server!");
  } else {
    console.log(`[Deploy] Registering ${commands.length} global slash commands...`);
    await rest.put(Routes.applicationCommands(clientId), { body: commands });
    console.log("[Deploy] Global slash commands registered.");
  }
}

if (require.main === module) {
  deployCommands().catch((err) => {
    console.error("Failed to deploy commands:", err);
    process.exit(1);
  });
}

module.exports = { deployCommands };
