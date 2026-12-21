import test from "node:test";
import assert from "node:assert/strict";
import { passwordSuccessWithTour, tourCookieName } from "../lib/tour-invitation.ts";

test("a password change invites only that account, without putting the user or reset link into a cookie", async () => {
  const user = "synthetic-account-A";
  const req = new Request("https://example.test/api/auth/reset-password?token=sample-only");
  const response = passwordSuccessWithTour(req, user);
  const marker = tourCookieName(user);
  assert.notEqual(marker, tourCookieName("synthetic-account-B"));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true });
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.doesNotMatch(response.headers.get("set-cookie"), /synthetic|sample-only|token|password/i);
  const cookies = response.cookies.getAll();
  assert.equal(cookies.length, 1);
  const [hint] = cookies;
  assert.equal(hint.name, marker);
  assert.equal(hint.value, "1");
  assert.equal(hint.secure, true);
  assert.equal(hint.sameSite, "lax");
  assert.equal(hint.path, "/");
  assert.ok(hint.maxAge > 0 && hint.maxAge <= 86400);
});
