// The module as zerolang sees it: the comments agree with the bytes, the build
// packs it the same way, and every loop and memory access is verified.
// Needs the zero CLI (https://github.com/vercel-labs/zerolang, v0.15.0) on
// PATH, or ZERO set to it, and is skipped without it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { moduleBytes, source } from "../scripts/wasm.js";

const zero = process.env.ZERO ?? "zero";
const skip = spawnSync(zero, ["--version"]).status !== 0 && "the zero CLI is not installed (see README.md)";

/** Runs a zero command and returns its JSON report. */
function run(...args) {
  const { stdout, stderr } = spawnSync(zero, args, { encoding: "utf8" });
  assert.ok(stdout, stderr);
  return JSON.parse(stdout);
}

test("app.hex is lint-clean: every comment agrees with its bytes", { skip }, () => {
  const report = run("lint", "--target", "wasm32-core", "--file", source);
  assert.equal(report.code, "lint-clean", JSON.stringify(report.problems, null, 1));
});

test("the module is valid and verified: bounded loops, in-bounds memory, no imports", { skip }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), "typematchup-"));
  try {
    const wasm = join(dir, "app.wasm");
    run("pack", "--file", source, "--out", wasm);
    assert.deepEqual(readFileSync(wasm), moduleBytes(), "scripts/wasm.js reads app.hex as zero pack does");

    const valid = run("validate-wasm", "--wasm", wasm, "--target", "wasm32-browser", "--require-padded");
    assert.equal(valid.code, "valid", valid.message);
    assert.equal(valid.facts.imports, 0);

    const leaf = run("verify-wasm-leaf", "--wasm", wasm, "--target", "wasm32-browser", "--profile", "zerolang-wasm32-browser-v1");
    assert.equal(leaf.code, "verified", leaf.message);
    const { loops, boundedLoops, memoryOps, maxStackDepth, instructions } = leaf.facts;
    assert.equal(boundedLoops, loops, "every loop terminates");
    t.diagnostic(`${instructions} instructions, ${loops} bounded loops, ${memoryOps} memory accesses proven in bounds, call depth ${maxStackDepth}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
