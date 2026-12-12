import assert from "node:assert/strict";
import { test } from "node:test";
import { isConnectionError } from "../lib/db-errors.ts";

test("接続エラーのみを DB 利用不可として扱う", () => {
  assert.equal(isConnectionError(Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" })), true);
  assert.equal(isConnectionError(new Error("Connection terminated unexpectedly")), true);
  assert.equal(isConnectionError(new Error("timeout exceeded when trying to connect")), true);
  assert.equal(isConnectionError(Object.assign(new Error("terminating connection due to administrator command"), { code: "57P01" })), true);
  assert.equal(isConnectionError(Object.assign(new Error("duplicate key"), { code: "23505" })), false);
  assert.equal(isConnectionError(new Error("すでに日程が確定しています")), false);
});
