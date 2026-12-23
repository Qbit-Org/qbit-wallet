/* eslint-env node */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const localesDir = path.resolve(__dirname, '../src/_locales');
const LOCALES = ['en', 'es', 'fr', 'ja', 'ru', 'zh_TW'];

// The home screen's update banner: its line, its Update button and its close
// control's accessible name.
const UPDATE_BANNER_KEYS = ['update_banner_available', 'update_banner_update', 'update_banner_dismiss'];

// Copy the About screen's pill and the Settings tab's badge already had.
const REUSED_KEYS = ['about_new_update', 'new_version'];

const placeholders = (message) => (message.match(/\$\d+/g) || []).sort();
const read = (locale) => JSON.parse(fs.readFileSync(path.join(localesDir, locale, 'messages.json'), 'utf8'));

test('the six locales are the ones the update banner copy is written for', () => {
  const present = fs
    .readdirSync(localesDir)
    .filter((locale) => fs.existsSync(path.join(localesDir, locale, 'messages.json')))
    .sort();
  assert.deepEqual(present, [...LOCALES].sort());
});

test('every update banner string is translated in every locale with the English placeholders', () => {
  const en = read('en');
  for (const locale of LOCALES) {
    const messages = read(locale);
    for (const key of [...UPDATE_BANNER_KEYS, ...REUSED_KEYS]) {
      const message = messages[key]?.message;
      assert.ok(message?.trim(), `${locale} must translate ${key}`);
      assert.doesNotMatch(message, /\[TODO\]/, `${locale} ${key} is a placeholder`);
      assert.deepEqual(
        placeholders(message),
        placeholders(en[key].message),
        `${locale} ${key} placeholders must match en`
      );
    }
    if (locale !== 'en') {
      for (const key of UPDATE_BANNER_KEYS) {
        assert.notEqual(messages[key].message, en[key].message, `${locale} ${key} must not be left in English`);
      }
    }
  }
});

test('the banner line names the product and the version, once each', () => {
  for (const locale of LOCALES) {
    const message = read(locale).update_banner_available.message;
    assert.deepEqual(placeholders(message), ['$1'], locale);
    assert.equal(message.split('Qbit Wallet').length - 1, 1, `${locale} names Qbit Wallet once`);
  }
});

test('the English copy is information, not a warning', () => {
  const en = read('en');
  assert.equal(en.update_banner_available.message, 'Qbit Wallet $1 is available');
  assert.equal(en.update_banner_update.message, 'Update');
  assert.equal(en.update_banner_dismiss.message, 'Dismiss update notice');
  for (const key of UPDATE_BANNER_KEYS) {
    assert.doesNotMatch(en[key].message, /warning|urgent|must|security|!/i, key);
  }
});
