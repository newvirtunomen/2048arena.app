#!/usr/bin/env node
/**
 * 2048 Arena — 24-Language Internationalization, Placeholder Parity, XSS & RTL Tests
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const require = createRequire(import.meta.url);
const i18n = require("../js/i18n.js");

const EXPECTED_24 = [
  "en", "zh", "zh-TW", "ja", "ko", "es",
  "fr", "de", "pt", "pt-BR", "ru", "ar",
  "he", "hi", "id", "vi", "th", "tr",
  "it", "nl", "pl", "uk", "ms", "sv",
];

function extractPlaceholders(str) {
  return [...String(str).matchAll(/\{[a-zA-Z0-9_]+\}/g)].map((m) => m[0]).sort();
}

function main() {
  // 1. Exactly 24 supported languages with native labels (no flag emojis)
  assert.equal(i18n.SUPPORTED_LANGS.length, 24, "Must support exactly 24 languages");
  const codes = i18n.SUPPORTED_LANGS.map((x) => x.code);
  assert.deepEqual(codes, EXPECTED_24, "Supported language code list mismatch");
  for (const meta of i18n.SUPPORTED_LANGS) {
    assert.ok(meta.label && meta.label.trim().length >= 2, `Missing native label for ${meta.code}`);
    assert.ok(!/[\u{1F1E6}-\u{1F1FF}]/u.test(meta.label), `Language label must not use flag emojis: ${meta.code}`);
    assert.equal(meta.dir, (meta.code === "ar" || meta.code === "he") ? "rtl" : "ltr", `Wrong dir for ${meta.code}`);
  }

  // 2. normalizeLang aliases & safe default to "en"
  assert.equal(i18n.normalizeLang("zh-CN"), "zh");
  assert.equal(i18n.normalizeLang("zh-HK"), "zh-TW");
  assert.equal(i18n.normalizeLang("pt-BR"), "pt-BR");
  assert.equal(i18n.normalizeLang("pt-PT"), "pt");
  assert.equal(i18n.normalizeLang("iw-IL"), "he");
  assert.equal(i18n.normalizeLang("in-ID"), "id");
  assert.equal(i18n.normalizeLang("ar-SA"), "ar");
  assert.equal(i18n.normalizeLang("xx-UNKNOWN"), "en", "Unknown locale must fall back to 'en'");
  assert.equal(i18n.normalizeLang(""), "en", "Empty locale must fall back to 'en'");

  // 3. RTL helpers
  assert.equal(i18n.isRtlLang("ar"), true);
  assert.equal(i18n.isRtlLang("he"), true);
  assert.equal(i18n.isRtlLang("en"), false);
  assert.equal(i18n.isRtlLang("zh"), false);

  // 4. All 18 offline-bundled JSON packs exist, parse cleanly, have 100% key parity, placeholder parity & zero raw script/XSS
  const enDict = i18n.I18N_MAP.en;
  const enKeys = Object.keys(enDict).sort();
  assert.ok(enKeys.length >= 860, `Expected 860+ keys in EN base, got ${enKeys.length}`);

  const lazyCodes = EXPECTED_24.filter((c) => !i18n.I18N_MAP[c]);
  assert.equal(lazyCodes.length, 18, "Must have 18 lazy offline-bundled locale packs");

  for (const code of lazyCodes) {
    const file = path.join(ROOT, "js", "locales", `${code}.json`);
    assert.ok(fs.existsSync(file), `Missing locale pack: js/locales/${code}.json`);
    const pack = JSON.parse(fs.readFileSync(file, "utf8"));
    const keys = Object.keys(pack).sort();
    assert.deepEqual(keys, enKeys, `Key parity mismatch in ${code}.json`);
    for (const k of enKeys) {
      const val = String(pack[k]);
      assert.ok(val.length > 0 || enDict[k] === "", `Empty value for ${code}.${k}`);
      assert.ok(!/<script|onerror=|onload=|javascript:/i.test(val), `Unsafe HTML/script in ${code}.${k}`);
      const enPh = extractPlaceholders(enDict[k]);
      const locPh = extractPlaceholders(val);
      assert.deepEqual(locPh, enPh, `Placeholder mismatch in ${code}.${k}`);
    }
    // Verify core UI keys are actually localized (not left in English)
    assert.notEqual(pack.newGame, enDict.newGame, `${code}.newGame must be localized`);
    assert.notEqual(pack.undo, enDict.undo, `${code}.undo must be localized`);
    assert.notEqual(pack.save, enDict.save, `${code}.save must be localized`);
  }

  console.log(`test_i18n_24.mjs: ALL PASS (24 languages x ${enKeys.length} keys, 18 offline packs, RTL ar/he verified)`);
}

main();
