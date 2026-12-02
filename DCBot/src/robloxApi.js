const crypto = require("crypto");

const UNIVERSE_ID = process.env.ROBLOX_UNIVERSE_ID || "10775520383";
const PLACE_ID = process.env.ROBLOX_PLACE_ID || "113368432474767";
const API_KEY = process.env.ROBLOX_API_KEY;
const TOPIC_NAME = "DiscordModActions";

function assertApiKey() {
  if (!API_KEY || API_KEY.includes("PASTE_YOUR_")) {
    throw new Error("ROBLOX_API_KEY is not configured in environment variables.");
  }
}

/**
 * Parses a duration string like "30m", "2h", "3d", "1w", "1d12h" into total seconds.
 */
function parseDuration(input) {
  const str = String(input || "").trim().toLowerCase();
  const regex = /(\d+)\s*(w|d|h|m|s)/g;
  let totalSeconds = 0;
  let matchedAny = false;
  let match;

  while ((match = regex.exec(str)) !== null) {
    matchedAny = true;
    const value = Number(match[1]);
    const unit = match[2];
    if (unit === "w") totalSeconds += value * 604800;
    else if (unit === "d") totalSeconds += value * 86400;
    else if (unit === "h") totalSeconds += value * 3600;
    else if (unit === "m") totalSeconds += value * 60;
    else if (unit === "s") totalSeconds += value;
  }

  if (!matchedAny || totalSeconds <= 0) {
    throw new Error('Invalid duration. Use formats like `30m`, `2h`, `3d`, `1w`, or `1d12h`.');
  }
  return totalSeconds;
}

function formatDuration(totalSeconds) {
  let rem = Math.max(1, Math.floor(totalSeconds));
  const days = Math.floor(rem / 86400);
  rem %= 86400;
  const hrs = Math.floor(rem / 3600);
  rem %= 3600;
  const mins = Math.floor(rem / 60);
  const secs = rem % 60;

  const parts = [];
  if (days > 0) parts.push(`${days}d`);
  if (hrs > 0) parts.push(`${hrs}h`);
  if (mins > 0) parts.push(`${mins}m`);
  if (parts.length === 0) parts.push(`${secs}s`);
  return parts.join(" ");
}

/**
 * Resolves a Roblox username or numeric UserId to { id, name, displayName, avatarUrl }.
 */
async function resolveRobloxUser(input) {
  const cleaned = String(input || "").trim();
  if (!cleaned) {
    throw new Error("Please provide a Roblox username or UserId.");
  }

  let user = null;

  if (/^\d+$/.test(cleaned)) {
    const res = await fetch(`https://users.roblox.com/v1/users/${cleaned}`);
    if (!res.ok) {
      throw new Error(`Roblox UserId "${cleaned}" was not found.`);
    }
    const data = await res.json();
    user = { id: data.id, name: data.name, displayName: data.displayName || data.name };
  } else {
    const res = await fetch("https://users.roblox.com/v1/usernames/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ usernames: [cleaned], excludeBannedUsers: false }),
    });
    if (!res.ok) {
      throw new Error(`Roblox Users API error (${res.status}).`);
    }
    const data = await res.json();
    if (!data.data || data.data.length === 0) {
      throw new Error(`Roblox username "${cleaned}" was not found.`);
    }
    const found = data.data[0];
    user = { id: found.id, name: found.name, displayName: found.displayName || found.name };
  }

  user.avatarUrl = null;
  try {
    const thumbRes = await fetch(
      `https://thumbnails.roblox.com/v1/users/avatar-headshot?userIds=${user.id}&size=150x150&format=Png&isCircular=false`
    );
    if (thumbRes.ok) {
      const thumbJson = await thumbRes.json();
      user.avatarUrl = thumbJson?.data?.[0]?.imageUrl || null;
    }
  } catch {
    // Non-fatal
  }

  return user;
}

async function getDataStoreEntry(datastoreName, entryKey, scope = "global") {
  assertApiKey();
  const params = new URLSearchParams({ datastoreName, scope, entryKey });
  const url = `https://apis.roblox.com/datastores/v1/universes/${UNIVERSE_ID}/standard-datastores/datastore/entries/entry?${params}`;
  const res = await fetch(url, {
    method: "GET",
    headers: { "x-api-key": API_KEY },
  });

  if (res.status === 404) return null;
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`DataStore GET failed (${res.status}): ${txt}`);
  }
  return await res.json();
}

async function setDataStoreEntry(datastoreName, entryKey, value, scope = "global") {
  assertApiKey();
  const bodyStr = JSON.stringify(value);
  const contentMd5 = crypto.createHash("md5").update(bodyStr).digest("base64");

  const params = new URLSearchParams({ datastoreName, scope, entryKey });
  const url = `https://apis.roblox.com/datastores/v1/universes/${UNIVERSE_ID}/standard-datastores/datastore/entries/entry?${params}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "x-api-key": API_KEY,
      "content-type": "application/json",
      "content-md5": contentMd5,
    },
    body: bodyStr,
  });

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`DataStore SET failed (${res.status}): ${txt}`);
  }
  return true;
}

async function publishModAction(payload) {
  assertApiKey();
  const url = `https://apis.roblox.com/messaging-service/v1/universes/${UNIVERSE_ID}/topics/${encodeURIComponent(
    TOPIC_NAME
  )}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "x-api-key": API_KEY,
      "content-type": "application/json",
    },
    body: JSON.stringify({ message: JSON.stringify(payload) }),
  });

  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`MessagingService publish failed (${res.status}): ${txt}`);
  }
  return true;
}

/**
 * Permanent global ban across all servers.
 */
async function globalBanPlayer(user, reason, staffLabel) {
  const key = `Player-${user.id}`;
  const existing = (await getDataStoreEntry("PunishmentData", key)) || {};

  const updated = {
    IsPlayerMuted: Boolean(existing.IsPlayerMuted),
    MuteReason: existing.MuteReason ?? null,
    NameOfPersonWhoMuted: existing.NameOfPersonWhoMuted ?? null,
    IsPlayerBanned: true,
    BanReason: reason,
    NameOfPersonWhoBanned: staffLabel,
    BanExpiresAt: null,
  };

  await setDataStoreEntry("PunishmentData", key, updated);

  let liveBroadcast = true;
  try {
    await publishModAction({
      action: "globalban",
      userId: user.id,
      username: user.name,
      reason,
      staff: staffLabel,
    });
  } catch (err) {
    liveBroadcast = false;
    console.warn("[globalBanPlayer] MessagingService warning:", err.message);
  }

  return { saved: true, liveBroadcast };
}

/**
 * Temporary global ban across all servers (auto-expires at expiresAt Unix timestamp).
 */
async function timeBanPlayer(user, durationSeconds, reason, staffLabel) {
  const key = `Player-${user.id}`;
  const existing = (await getDataStoreEntry("PunishmentData", key)) || {};
  const expiresAt = Math.floor(Date.now() / 1000) + durationSeconds;

  const updated = {
    IsPlayerMuted: Boolean(existing.IsPlayerMuted),
    MuteReason: existing.MuteReason ?? null,
    NameOfPersonWhoMuted: existing.NameOfPersonWhoMuted ?? null,
    IsPlayerBanned: true,
    BanReason: reason,
    NameOfPersonWhoBanned: staffLabel,
    BanExpiresAt: expiresAt,
  };

  await setDataStoreEntry("PunishmentData", key, updated);

  let liveBroadcast = true;
  try {
    await publishModAction({
      action: "timeban",
      userId: user.id,
      username: user.name,
      reason,
      staff: staffLabel,
      expiresAt,
    });
  } catch (err) {
    liveBroadcast = false;
    console.warn("[timeBanPlayer] MessagingService warning:", err.message);
  }

  return { saved: true, liveBroadcast, expiresAt };
}

/**
 * Server ban: bans the player ONLY from the live server they are currently in.
 */
async function serverBanPlayer(user, reason, staffLabel) {
  await publishModAction({
    action: "serverban",
    userId: user.id,
    username: user.name,
    reason,
    staff: staffLabel,
  });
  return { liveBroadcast: true };
}

/**
 * Unbans a player (clears globalban, timeban, AND serverban).
 */
async function unbanPlayer(user, staffLabel) {
  const key = `Player-${user.id}`;
  const existing = (await getDataStoreEntry("PunishmentData", key)) || {};

  const updated = {
    IsPlayerMuted: Boolean(existing.IsPlayerMuted),
    MuteReason: existing.MuteReason ?? null,
    NameOfPersonWhoMuted: existing.NameOfPersonWhoMuted ?? null,
    IsPlayerBanned: false,
    BanReason: null,
    NameOfPersonWhoBanned: null,
    BanExpiresAt: null,
  };

  await setDataStoreEntry("PunishmentData", key, updated);

  let liveBroadcast = true;
  try {
    await publishModAction({
      action: "unban",
      userId: user.id,
      username: user.name,
      staff: staffLabel,
    });
  } catch (err) {
    liveBroadcast = false;
    console.warn("[unbanPlayer] MessagingService warning:", err.message);
  }

  return { saved: true, liveBroadcast };
}

async function kickPlayer(user, reason, staffLabel) {
  await publishModAction({
    action: "kick",
    userId: user.id,
    username: user.name,
    reason,
    staff: staffLabel,
  });
  return { liveBroadcast: true };
}

async function comservePlayer(user, amount, reason, staffLabel) {
  const key = `CS_${user.id}`;
  const csData = {
    CS: amount,
    CSMax: amount,
    Reason: reason,
    Admin: staffLabel,
  };

  await setDataStoreEntry("CommunityServiceV1", key, csData);

  let liveBroadcast = true;
  try {
    await publishModAction({
      action: "comserve",
      userId: user.id,
      username: user.name,
      amount,
      reason,
      staff: staffLabel,
    });
  } catch (err) {
    liveBroadcast = false;
    console.warn("[comservePlayer] MessagingService warning:", err.message);
  }

  return { saved: true, liveBroadcast };
}

async function uncomservePlayer(user, staffLabel) {
  const key = `CS_${user.id}`;
  const csData = { CS: 0, CSMax: 0, Reason: "", Admin: "" };

  await setDataStoreEntry("CommunityServiceV1", key, csData);

  let liveBroadcast = true;
  try {
    await publishModAction({
      action: "uncomserve",
      userId: user.id,
      username: user.name,
      amount: 0,
      staff: staffLabel,
    });
  } catch (err) {
    liveBroadcast = false;
    console.warn("[uncomservePlayer] MessagingService warning:", err.message);
  }

  return { saved: true, liveBroadcast };
}

async function checkPlayerStatus(user) {
  const [banData, csData] = await Promise.all([
    getDataStoreEntry("PunishmentData", `Player-${user.id}`),
    getDataStoreEntry("CommunityServiceV1", `CS_${user.id}`),
  ]);
  return { banData, csData };
}

/**
 * Fetches live player count, visits, favorites, and active public servers for the game.
 */
async function getGameStats() {
  const gameRes = await fetch(`https://games.roblox.com/v1/games?universeIds=${UNIVERSE_ID}`);
  if (!gameRes.ok) {
    throw new Error(`Roblox Games API error (${gameRes.status}).`);
  }
  const gameJson = await gameRes.json();
  const info = gameJson?.data?.[0];
  if (!info) {
    throw new Error("Could not fetch game stats for Universe " + UNIVERSE_ID);
  }

  let servers = [];
  try {
    const srvRes = await fetch(
      `https://games.roblox.com/v1/games/${PLACE_ID}/servers/Public?sortOrder=Desc&limit=25`
    );
    if (srvRes.ok) {
      const srvJson = await srvRes.json();
      servers = Array.isArray(srvJson?.data) ? srvJson.data : [];
    }
  } catch {
    // Non-fatal
  }

  return {
    name: info.name || "NEW GEN CITY RP",
    playing: Number(info.playing || 0),
    maxPlayers: Number(info.maxPlayers || 70),
    visits: Number(info.visits || 0),
    favoritedCount: Number(info.favoritedCount || 0),
    placeId: info.rootPlaceId || PLACE_ID,
    servers,
  };
}

module.exports = {
  parseDuration,
  formatDuration,
  resolveRobloxUser,
  globalBanPlayer,
  banPlayer: globalBanPlayer,
  timeBanPlayer,
  serverBanPlayer,
  unbanPlayer,
  kickPlayer,
  comservePlayer,
  uncomservePlayer,
  checkPlayerStatus,
  getGameStats,
};
