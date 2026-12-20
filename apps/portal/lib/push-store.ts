import "server-only";

import { randomUUID } from "node:crypto";
import { normalizeEnvValue } from "./env";
import { hashToken } from "./tokens";
import { upstashRedis } from "./upstash";
import type { PushDevice } from "./push-policy";

// Keep opt-ins separate from customer records. Server credentials never enter
// the service worker or client bundle. Changing the key retires old opt-ins.
export function pushConfig() {
  const raw = normalizeEnvValue(process.env.WEB_PUSH_VAPID_KEYS);
  if (!raw || !upstashRedis) return null;
  try {
    const { publicKey, privateKey } = JSON.parse(raw);
    if (typeof publicKey !== "string" || !/^[\w-]{87}$/.test(publicKey) ||
        typeof privateKey !== "string" || !/^[\w-]{43}$/.test(privateKey)) return null;
    return {
      redis: upstashRedis,
      prefix: "push:v1:" + hashToken(publicKey).slice(0, 16) + ":",
      vapid: { publicKey, privateKey, subject: "https://app.tieguisolutions.com" },
    };
  } catch { return null; }
}

export type PushConfig = NonNullable<ReturnType<typeof pushConfig>>;
export function deviceKey(config: PushConfig, id: string) { return config.prefix + "device:" + id; }
function loginKey(config: PushConfig, login: string) { return config.prefix + "login:" + login; }
function orgKey(config: PushConfig, org: string) { return config.prefix + "org:" + org; }

// Compare the revision before updating. A background refresh cannot undo an
// unsubscribe, an expired endpoint cleanup, or a logout from another tab.
const updateScript = `
local old = redis.call('GET', KEYS[1])
if (old and cjson.decode(old).revision or '') ~= ARGV[1] then return 0 end
local active = redis.call('GET', KEYS[2])
if ARGV[2] == '' then
  redis.call('DEL', KEYS[1])
  if active == ARGV[3] then redis.call('DEL', KEYS[2]) end
else
  if active == 'signed-out' then return 0 end
  redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[4])
  redis.call('SET', KEYS[2], ARGV[3], 'EX', ARGV[4])
end
for i=3,#KEYS do
  if i-2 <= tonumber(ARGV[5]) then
    redis.call('ZADD', KEYS[i], ARGV[6], ARGV[3])
    redis.call('EXPIRE', KEYS[i], 2678400)
  else
    redis.call('ZREM', KEYS[i], ARGV[3])
  end
end
return 1`;

export async function replaceDevice(
  config: PushConfig, id: string, previous: PushDevice | null,
  next: Omit<PushDevice, "revision"> | null, expiresAt = 0,
) {
  const login = next?.login ?? previous?.login;
  if (!login) return false;
  const orgs = next?.orgIds ?? [];
  const removed = previous?.orgIds.filter(org => !orgs.includes(org)) ?? [];
  const ttl = Math.min(2592000, Math.floor(expiresAt - Date.now() / 1000));
  if (next && ttl <= 0) return false;
  const record = next ? JSON.stringify({ ...next, revision: randomUUID() }) : "";
  const updated = await config.redis.eval(updateScript,
    [deviceKey(config, id), loginKey(config, login), ...[...orgs, ...removed].map(org => orgKey(config, org))],
    [previous?.revision ?? "", record, id, ttl, orgs.length, expiresAt]);
  return updated === 1;
}

export async function endPushLogin(loginId: string) {
  const config = pushConfig();
  if (!config) return;
  const login = hashToken(loginId);
  const key = loginKey(config, login);
  const id = await config.redis.get<string>(key);
  if (!id || id === "signed-out") return;
  // Disable all delivery for this sign-in before best-effort index cleanup.
  await config.redis.set(key, "signed-out", { ex: 2592000 });
  const device = await config.redis.get<PushDevice>(deviceKey(config, id));
  if (device?.login === login) await replaceDevice(config, id, device, null);
}

export async function activeDevices(config: PushConfig, orgId: string) {
  const now = Math.floor(Date.now() / 1000);
  const key = orgKey(config, orgId);
  const ids = await config.redis.zrange<string[]>(key, now + 1, "+inf", { byScore: true });
  if (!ids.length) return [];
  await config.redis.zremrangebyscore(key, "-inf", now);
  const records = await config.redis.mget<(PushDevice | null)[]>(...ids.map(id => deviceKey(config, id)));
  return records.filter((d): d is PushDevice => !!d && d.orgIds.includes(orgId));
}

export async function isActiveDevice(config: PushConfig, id: string, device: PushDevice) {
  const [login, current] = await config.redis.mget<[string | null, PushDevice | null]>(
    loginKey(config, device.login), deviceKey(config, id),
  );
  return login === id && current?.revision === device.revision;
}
