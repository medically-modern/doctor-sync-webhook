const test = require("node:test");
const assert = require("node:assert");
const { namesMatch, sameDoctor } = require("../src/webhookHandler.js");

test("a misspelt first name with the same last name is the same doctor (the 2026-12-11 Goyal case)", () => {
  assert.strictEqual(namesMatch("Akankasha Goyal", "Akanshaya Goyal"), false, "the strict rule, used for a rename, still refuses");
  assert.strictEqual(sameDoctor("Akankasha Goyal", "Akanshaya Goyal"), true);
  assert.strictEqual(sameDoctor("AKANKASHA GOYAL", "Akanshaya Goyal"), true);
});

test("a 1-2 letter slip in the last name still matches, like the gateway", () => {
  assert.strictEqual(sameDoctor("Jane Kowalski", "Jane Kowalsky"), true);
  assert.strictEqual(sameDoctor("Lee, Ann MD", "Ann Lee"), true);
});

test("the rules that already held still hold", () => {
  assert.strictEqual(namesMatch("Allyson Quinn, PA-C", "Allyson Quinn"), true);
  assert.strictEqual(namesMatch("Cara Lynn Cahill", "Cara Cahill"), true);
  assert.strictEqual(namesMatch("Maria De Rosairo", "Maria DeRosairo"), true);
});

test("a different person on the NPI is still refused", () => {
  assert.strictEqual(sameDoctor("Robert Robbins", "Karen Hudy"), false);
  assert.strictEqual(sameDoctor("Ann Setlhare", "John Iacono"), false);
  assert.strictEqual(sameDoctor("Anh Do", "Anh"), false);
});

test("a blank name never matches", () => {
  assert.strictEqual(namesMatch("", "Ann Lee"), false);
  assert.strictEqual(namesMatch("Ann Lee", "   "), false);
  assert.strictEqual(sameDoctor("", "Ann Lee"), false);
});
