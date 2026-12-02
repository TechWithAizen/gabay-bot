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
 * Pushes a live action to the shared DataStore queue ("DISCORD_LIVE_QUEUE" inside PunishmentData)
 * so every live Roblox server picks it up within ~5 seconds even if MessagingService scope isn't enabled.
 */
async function pushToLiveQueue(payload) {
  const queueKey = "DISCORD_LIVE_QUEUE";
  const nowSec = Math.floor(Date.now() / 1000);
  const existing = await getDataStoreEntry("PunishmentData", queueKey);
  const list = Array.isArray(existing) ? existing : [];

  // Keep only recent actions (last 90s) to keep the queue tiny
  const pruned = list.filter((item) => item && nowSec - Number(item.ts || 0) <= 90).slice(-19);
  pruned.push({
    ...payload,
    id: `${nowSec}_${crypto.randomBytes(4).toString("hex")}`,
    ts: nowSec,
  });

  await setDataStoreEntry("PunishmentData", queueKey, pruned);
  return true;
}

/**
 * Delivers an instant live-server action via MessagingService (<1s) AND/OR DataStore live queue (~5s).
 */
async function deliverLiveAction(payload) {
  let viaMessaging = false;
  let viaQueue = false;

  try {
    await publishModAction(payload);
    viaMessaging = true;
  } catch (err) {
    console.warn("[deliverLiveAction] MessagingService skipped:", err.message);
  }

  try {
    await pushToLiveQueue(payload);
    viaQueue = true;
  } catch (err) {
    console.warn("[deliverLiveAction] LiveQueue skipped:", err.message);
  }

  return {
    liveBroadcast: viaMessaging || viaQueue,
    method: viaMessaging ? "Instant (<1s)" : viaQueue ? "Instant (~5s)" : "Next Join",
  };
}

/**
 * Permanent global ban across all servers.
 */
async function globalBanPlayer(user, reason, staffLabel) {
  const key = `Player-${user.id}`;
  let savedViaCloud = false;

  try {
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
    savedViaCloud = true;
  } catch (err) {
    console.warn("[globalBanPlayer] Open Cloud DataStore skipped:", err.message);
  }

  const live = await deliverLiveAction({
    action: "globalban",
    userId: user.id,
    username: user.name,
    reason,
    staff: staffLabel,
    saveInGame: !savedViaCloud,
  });

  return { saved: savedViaCloud, liveBroadcast: live.liveBroadcast, liveMethod: live.method };
}

/**
 * Temporary global ban across all servers (auto-expires at expiresAt Unix timestamp).
 */
async function timeBanPlayer(user, durationSeconds, reason, staffLabel) {
  const key = `Player-${user.id}`;
  const expiresAt = Math.floor(Date.now() / 1000) + durationSeconds;
  let savedViaCloud = false;

  try {
    const existing = (await getDataStoreEntry("PunishmentData", key)) || {};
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
    savedViaCloud = true;
  } catch (err) {
    console.warn("[timeBanPlayer] Open Cloud DataStore skipped:", err.message);
  }

  const live = await deliverLiveAction({
    action: "timeban",
    userId: user.id,
    username: user.name,
    reason,
    staff: staffLabel,
    expiresAt,
    saveInGame: !savedViaCloud,
  });

  return { saved: savedViaCloud, liveBroadcast: live.liveBroadcast, liveMethod: live.method, expiresAt };
}

/**
 * Server ban: bans the player ONLY from the live server they are currently in.
 */
async function serverBanPlayer(user, reason, staffLabel) {
  const live = await deliverLiveAction({
    action: "serverban",
    userId: user.id,
    username: user.name,
    reason,
    staff: staffLabel,
  });
  return { liveBroadcast: live.liveBroadcast, liveMethod: live.method };
}

/**
 * Unbans a player (clears globalban, timeban, AND serverban).
 */
async function unbanPlayer(user, staffLabel) {
  const key = `Player-${user.id}`;
  let savedViaCloud = false;

  try {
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
    savedViaCloud = true;
  } catch (err) {
    console.warn("[unbanPlayer] Open Cloud DataStore skipped:", err.message);
  }

  const live = await deliverLiveAction({
    action: "unban",
    userId: user.id,
    username: user.name,
    staff: staffLabel,
    saveInGame: !savedViaCloud,
  });

  return { saved: savedViaCloud, liveBroadcast: live.liveBroadcast, liveMethod: live.method };
}

async function kickPlayer(user, reason, staffLabel) {
  const live = await deliverLiveAction({
    action: "kick",
    userId: user.id,
    username: user.name,
    reason,
    staff: staffLabel,
  });
  return { liveBroadcast: live.liveBroadcast, liveMethod: live.method };
}

async function comservePlayer(user, amount, reason, staffLabel) {
  const key = `CS_${user.id}`;
  const csData = {
    CS: amount,
    CSMax: amount,
    Reason: reason,
    Admin: staffLabel,
  };

  let savedViaCloud = false;
  try {
    await setDataStoreEntry("CommunityServiceV1", key, csData);
    savedViaCloud = true;
  } catch (err) {
    console.warn("[comservePlayer] Open Cloud DataStore skipped:", err.message);
  }

  const live = await deliverLiveAction({
    action: "comserve",
    userId: user.id,
    username: user.name,
    amount,
    reason,
    staff: staffLabel,
    saveInGame: !savedViaCloud,
  });

  return { saved: savedViaCloud, liveBroadcast: live.liveBroadcast, liveMethod: live.method };
}

async function uncomservePlayer(user, staffLabel) {
  const key = `CS_${user.id}`;
  const csData = { CS: 0, CSMax: 0, Reason: "", Admin: "" };

  let savedViaCloud = false;
  try {
    await setDataStoreEntry("CommunityServiceV1", key, csData);
    savedViaCloud = true;
  } catch (err) {
    console.warn("[uncomservePlayer] Open Cloud DataStore skipped:", err.message);
  }

  const live = await deliverLiveAction({
    action: "uncomserve",
    userId: user.id,
    username: user.name,
    amount: 0,
    staff: staffLabel,
    saveInGame: !savedViaCloud,
  });

  return { saved: savedViaCloud, liveBroadcast: live.liveBroadcast, liveMethod: live.method };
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
