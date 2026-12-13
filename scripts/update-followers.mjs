import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const BROWSER_HEADERS = {
  "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  "Accept-Language": "en-US,en;q=0.9",
};

async function getYoutubeSubscribers(handle, apiKey) {
  if (!apiKey) throw new Error("YOUTUBE_API_KEY not set");
  const url = `https://www.googleapis.com/youtube/v3/channels?part=statistics&forHandle=${handle}&key=${apiKey}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`YouTube API request failed: ${res.status}`);
  const json = await res.json();
  const stats = json.items?.[0]?.statistics;
  if (!stats) throw new Error(`No YouTube channel found for handle ${handle}`);
  return stats.subscriberCount;
}

// Instagram via Behold (behold.so) — a free hosted feed service that holds its
// own Meta-approved app, so connecting the account is just an Instagram login
// popup instead of the Meta developer portal. Behold refreshes the Graph API
// token itself, but Instagram can still revoke access. A disconnected feed can
// keep returning cached counts with HTTP 200; fetching it does not prove freshness.
async function getBeholdFeed(feedUrl) {
  if (!feedUrl) {
    throw new Error("BEHOLD_FEED_URL not set — see setup steps in .github/workflows/update-followers.yml, or edit data/followers.json manually");
  }
  const res = await fetch(feedUrl, { cache: "no-cache", signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Behold request failed: ${res.status}`);
  return res.json();
}

// Read only the requested profile. The page can contain unrelated accounts.
export function tiktokCount(html, handle) {
  const block = html.match(/<script\b[^>]*\bid=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!block) throw new Error("Missing TikTok profile data");
  const info = JSON.parse(block[1])?.__DEFAULT_SCOPE__?.["webapp.user-detail"]?.userInfo;
  if (info?.user?.uniqueId?.toLowerCase() !== handle.toLowerCase()) {
    throw new Error("Unexpected TikTok account");
  }
  return validateCount(info.stats?.followerCount ?? info.statsV2?.followerCount);
}

async function getTiktokFollowers(handle) {
  const res = await fetch(`https://www.tiktok.com/@${handle}`, {
    headers: BROWSER_HEADERS,
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`TikTok request failed: ${res.status}`);
  return tiktokCount(await res.text(), handle);
}

export function validateCount(value) {
  if (typeof value !== "number" && !(typeof value === "string" && /^\d+$/.test(value))) {
    throw new Error("Missing or invalid follower count");
  }
  const count = Number(value);
  if (!Number.isSafeInteger(count) || count < 0) throw new Error("Invalid follower count");
  return count;
}

export function instagramCount(feed) {
  if (feed?.username?.toLowerCase() !== "mxjclabs") {
    throw new Error("Behold feed does not identify the expected Instagram account mxjclabs");
  }
  return validateCount(feed.followersCount);
}

export async function syncFollowers(previous, jobs, checkedAt = new Date().toISOString(), logger = console) {
  const data = { ...previous, platforms: { ...previous.platforms }, checkedAt };
  // The old updatedAt was the attempt time, including failed requests. Do not
  // migrate it into a success timestamp or claim it is the source's update time.
  delete data.updatedAt;
  for (const [key, run] of jobs) {
    const platform = { ...data.platforms[key], checkedAt };
    try {
      data[key] = validateCount(await run());
      platform.status = "ok";
      platform.lastSuccessAt = checkedAt;
      logger.log(`${key}: ${data[key]}`);
    } catch (err) {
      platform.status = "error";
      logger.warn(`${key}: keeping previous value (${data[key]}) — ${err.message}`);
    }
    data.platforms[key] = platform;
  }
  return data;
}

// Keep the daily snapshot time intact. Record explicit checks even when the
// count is unchanged, but avoid redundant Pages builds from scheduled polls.
export function instagramSnapshot(previous, result, recordCheck = false) {
  if (!recordCheck && result.instagram === previous.instagram &&
      result.platforms.instagram.status === previous.platforms?.instagram?.status) return previous;
  return { ...previous, instagram: result.instagram, platforms: result.platforms };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const path = new URL("../data/followers.json", import.meta.url);
  const previous = JSON.parse(readFileSync(path, "utf-8"));
  const instagramOnly = process.env.INSTAGRAM_ONLY === "true";
  const jobs = [
    ["instagram", async () => instagramCount(await getBeholdFeed(process.env.BEHOLD_FEED_URL))],
  ];
  if (!instagramOnly) {
    jobs.push(
      ["youtube", () => getYoutubeSubscribers("@mxjclabs", process.env.YOUTUBE_API_KEY)],
      ["tiktok", () => getTiktokFollowers("mxjc.labs")],
    );
  }
  const result = await syncFollowers(previous, jobs);
  const requested = ["push", "workflow_dispatch"].includes(process.env.GITHUB_EVENT_NAME);
  const data = instagramOnly ? instagramSnapshot(previous, result, requested) : result;
  if (data !== previous) writeFileSync(path, JSON.stringify(data, null, 2) + "\n");
  // A failure from another platform's earlier run doesn't invalidate this check.
  if (jobs.some(([key]) => result.platforms[key].status === "error")) process.exitCode = 1;
}
