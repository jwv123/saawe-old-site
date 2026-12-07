// Self-check for api/donate.js: `node api/donate.test.js` from the repo root.
const assert = require("assert");
const { pfEncode, generateSignature, isValidAmount, validate, buildPayload, buildAutoSubmitPage } =
  require("./donate.js").__test;

// PHP urlencode-compatible encoding
assert(pfEncode("plain-ok_1.2") === "plain-ok_1.2", "safe chars untouched");
assert(pfEncode("a b") === "a+b", "space becomes +");
assert(pfEncode("a&b=c/1") === "a%26b%3Dc%2F1", "specials encoded uppercase");
assert(pfEncode("naïve é") === "na%C3%AFve+%C3%A9", "UTF-8 bytes encoded");

// Payfast documented sample data (dev docs example: sandbox 10000100 / 46f0cd694581a, passphrase jt7NOE43FZPn)
var env = {
  PAYFAST_MERCHANT_ID: "10000100",
  PAYFAST_MERCHANT_KEY: "46f0cd694581a",
  PAYFAST_PASSPHRASE: "jt7NOE43FZPn",
};
var sample = buildPayload(
  { name_first: "John", name_last: "Doe", email_address: "test@test.com", amount: "10.00", item_name: "Order#123" },
  env
);
assert.strictEqual(sample.merchant_id, "10000100", "merchant_id injected");
assert.strictEqual(sample.amount, "10.00", "amount normalised to 2dp");
assert.strictEqual(sample.return_url, "https://www.saawe.org.za/", "return_url");
var sig = generateSignature(sample, env.PAYFAST_PASSPHRASE);
assert(/^[0-9a-f]{32}$/.test(sig), "signature is 32-hex");
// determinism + passphrase sensitivity
assert.strictEqual(generateSignature(sample, "other"), generateSignature({ ...sample }, "other"), "stable");
assert.notStrictEqual(sig, generateSignature(sample, "wrongsalt"), "passphrase affects signature");
// blank fields are skipped
var blank = buildPayload({ name_first: "A", name_last: "B", email_address: "a@b.co", amount: "5", item_name: "ref", item_description: "", custom_str1: "" }, env);
assert(!generateSignature(blank, env.PAYFAST_PASSPHRASE).includes("%2F"), "blank fields excluded");

// amount + validation
assert(isValidAmount("10.00") && isValidAmount("5"), "valid amounts accepted");
assert(!isValidAmount("0") && !isValidAmount("-1") && !isValidAmount("abc") && !isValidAmount("1.234") && !isValidAmount("2000000"), "bad amounts rejected");
assert(validate({ name_first: "A", name_last: "B", email_address: "nope", amount: "5", item_name: "r" }) !== null, "bad email rejected");
assert(validate({ name_first: "A", name_last: "B", email_address: "a@b.co", amount: "5", item_name: "" }) !== null, "blank reference rejected");
assert(validate({ name_first: "A", name_last: "B", email_address: "a@b.co", amount: "5", item_name: "r" }) === null, "valid accepted");

// auto-submit page carries every field + signature, never the passphrase
var page = buildAutoSubmitPage({ ...sample, signature: sig });
assert(page.includes('name="merchant_id"') && page.includes('name="signature"'), "fields present");
assert(page.includes("https://www.payfast.co.za/eng/process"), "posts to Payfast");
assert(!page.includes(env.PAYFAST_PASSPHRASE), "passphrase never rendered");

console.log("all checks passed");
