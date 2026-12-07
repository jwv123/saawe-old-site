// ponytail: Payfast hosted-page signing for the donate forms — passphrase is active on the
// account, so /eng/process rejects unsigned requests. Ceilings: no rate limit/honeypot until form spam appears.
var crypto = require("crypto");

var PF_HOST = "https://www.payfast.co.za/eng/process";
// Payfast documented attribute order (docs: /eng/process process security signature) — do not sort.
var PF_FIELD_ORDER = [
  "merchant_id", "merchant_key", "return_url", "cancel_url", "notify_url",
  "name_first", "name_last", "email_address",
  "amount", "item_name", "item_description", "custom_str1",
];

// PHP urlencode-compatible: UTF-8 bytes as uppercase %XX, spaces as '+', alphanumerics and -_. untouched
function pfEncode(v) {
  var bytes = Buffer.from(String(v), "utf8");
  var out = "";
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i];
    var c = String.fromCharCode(b);
    if ((b >= 65 && b <= 90) || (b >= 97 && b <= 122) || (b >= 48 && b <= 57) || c === "-" || c === "_" || c === ".") {
      out += c;
    } else if (c === " ") {
      out += "+";
    } else {
      out += "%" + b.toString(16).toUpperCase().padStart(2, "0");
    }
  }
  return out;
}

function generateSignature(data, passphrase) {
  var str = PF_FIELD_ORDER
    .filter(function (k) { return data[k] !== undefined && data[k] !== ""; })
    .map(function (k) { return k + "=" + pfEncode(data[k]); })
    .join("&");
  return crypto.createHash("md5").update(str + "&passphrase=" + pfEncode(passphrase)).digest("hex");
}

function isValidAmount(v) {
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return false;
  var n = Number(v);
  return n > 0 && n < 1000000;
}

function buildPayload(input, env) {
  return {
    merchant_id: env.PAYFAST_MERCHANT_ID,
    merchant_key: env.PAYFAST_MERCHANT_KEY,
    return_url: "https://www.saawe.org.za/",
    cancel_url: "https://www.saawe.org.za/",
    notify_url: "https://www.saawe.org.za/",
    name_first: input.name_first,
    name_last: input.name_last,
    email_address: input.email_address,
    amount: Number(input.amount).toFixed(2),
    item_name: input.item_name,
    item_description: input.item_description || "",
    custom_str1: input.custom_str1 || "",
  };
}

function esc(v) {
  return String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function buildAutoSubmitPage(data) {
  var fields = Object.keys(data)
    .map(function (k) {
      return '<input type="hidden" name="' + k + '" value="' + esc(data[k]) + '" />';
    })
    .join("");
  return '<!doctype html><html><head><meta charset="utf-8"><title>Redirecting to Payfast…</title></head>' +
    '<body><p>Redirecting to Payfast…</p>' +
    '<form id="pf" action="' + PF_HOST + '" method="post">' + fields + "</form>" +
    '<script>document.getElementById("pf").submit();</script></body></html>';
}

function validate(input) {
  if (typeof input.name_first !== "string" || !input.name_first.trim()) return "Missing name.";
  if (typeof input.name_last !== "string" || !input.name_last.trim()) return "Missing surname.";
  if (typeof input.email_address !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email_address)) return "Invalid email address.";
  if (typeof input.amount !== "string" || !isValidAmount(input.amount.trim())) return "Invalid amount.";
  if (typeof input.item_name !== "string" || !input.item_name.trim()) return "Missing reference.";
  return null;
}

function cap(v, n) { return String(v).trim().slice(0, n); }

async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "POST only." });
  }
  var len = Number(req.headers["content-length"] || 0);
  if (len > 10240) {
    return res.status(413).json({ error: "Payload too large." });
  }
  var input = req.body || {};
  if (input.name_first !== undefined && input.name_first !== null) input.name_first = String(input.name_first);
  var err = validate(input);
  if (err) {
    return res.status(400).json({ error: err });
  }
  var env = {
    PAYFAST_MERCHANT_ID: process.env.PAYFAST_MERCHANT_ID,
    PAYFAST_MERCHANT_KEY: process.env.PAYFAST_MERCHANT_KEY,
    PAYFAST_PASSPHRASE: process.env.PAYFAST_PASSPHRASE,
  };
  if (!env.PAYFAST_MERCHANT_ID || !env.PAYFAST_MERCHANT_KEY || !env.PAYFAST_PASSPHRASE) {
    return res.status(500).json({ error: "Server not configured." });
  }
  var data = buildPayload({
    name_first: cap(input.name_first, 100),
    name_last: cap(input.name_last, 100),
    email_address: cap(input.email_address, 100),
    amount: input.amount.trim(),
    item_name: cap(input.item_name, 255),
    item_description: cap(input.item_description || "", 255),
    custom_str1: cap(input.custom_str1 || "", 255),
  }, env);
  data.signature = generateSignature(data, env.PAYFAST_PASSPHRASE);
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  return res.status(200).send(buildAutoSubmitPage(data));
}

module.exports = handler;
module.exports.__test = {
  pfEncode: pfEncode,
  generateSignature: generateSignature,
  isValidAmount: isValidAmount,
  validate: validate,
  buildPayload: buildPayload,
  buildAutoSubmitPage: buildAutoSubmitPage,
};
