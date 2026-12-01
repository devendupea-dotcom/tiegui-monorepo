import assert from "node:assert/strict";
import test from "node:test";
import { isDefinitiveFieldNoteSaveRejection } from "../app/app/field-notes/save-recovery.ts";

test("only deliberate pre-write rejections are definitive for a new save", () => {
  for (const status of [400, 401, 403, 404, 422]) assert.equal(isDefinitiveFieldNoteSaveRejection(status), true);
  for (const status of [200, 408, 409, 429, 500, 502, 503, 504]) assert.equal(isDefinitiveFieldNoteSaveRejection(status), false);
});
