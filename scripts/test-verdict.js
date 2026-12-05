#!/usr/bin/env node
"use strict";
// Tests only the shipped heuristic signal matcher. No sample incident records are used.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const html = fs.readFileSync("app/src/main/assets/index.html", "utf8");
const sigMatch = html.match(/const SIG=(\[[^\n]+\]);/);
const verdictMatch = html.match(/function verdict\(q\)\{[\s\S]*?return\{v,fl,hits:\[\]\}\}/);
assert.ok(sigMatch && verdictMatch, "Could not extract shipped heuristic data/function");
assert.ok(!/const DIR=/.test(html), "Synthetic checker incident records must not remain");
const SIG = Function("return (" + sigMatch[1] + ")")();
const verdict = new Function("nz", "SIG", `${verdictMatch[0]}; return verdict;`)(
  (s) => String(s).trim().toLowerCase(),
  SIG
);
const heuristic = verdict("Hitno odmah uplatite novac, pošaljite PIN i otvorite bit.ly/example");
assert.equal(heuristic.v, "susp", "Multiple local warning signals should be labelled suspicious");
assert.equal(heuristic.hits.length, 0, "No invented incident matches or report records should be returned");
const plain = verdict("hello ordinary message");
assert.equal(plain.v, "none", "Plain text without known signals should remain inconclusive");
console.log("PASS local warning signals produce cautious results without synthetic incident matches");
console.log("PASS no demo incident records or fabricated report counts are returned");
