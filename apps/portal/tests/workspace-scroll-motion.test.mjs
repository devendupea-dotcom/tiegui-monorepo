import assert from "node:assert/strict";
import test from "node:test";
import { workspaceEdgeOpacity } from "../lib/workspace-scroll-motion.ts";

test("the viewport fade is gentle, symmetric, and reaches full opacity quickly", () => {
  const top = Number(workspaceEdgeOpacity(-150, 12, 0, 700));
  const bottom = Number(workspaceEdgeOpacity(688, 810, 0, 700));
  assert.equal(top, bottom);
  assert(top > 0.58 && top < 0.75);
  assert.equal(workspaceEdgeOpacity(90, 275, 0, 700), "1.000");
  assert.equal(workspaceEdgeOpacity(500, 750, 0, 700), "1.000");
});

test("short content can be fully visible and the keyboard's visual viewport is respected", () => {
  assert.equal(workspaceEdgeOpacity(130, 157, 100, 290), "1.000");
  assert.equal(workspaceEdgeOpacity(400, 470, 100, 290), "0");
  assert.equal(workspaceEdgeOpacity(-30, 0, 0, 700), "0");
  assert.equal(workspaceEdgeOpacity(10, 30, 0, 0), "0");
});
