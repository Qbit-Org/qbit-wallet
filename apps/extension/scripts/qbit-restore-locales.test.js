/* eslint-env node */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const localesDir = path.resolve(__dirname, '../src/_locales');
// The restore flow explains a restored wallet once, calmly (restore-demote,
// 1.0.14): the page after the report, its offer to move the funds, and the
// receive line about the rebuilt count.
const restoredWalletKeys = [
  'qbit_restore_about_title',
  'qbit_restore_about_body',
  'qbit_restore_about_move_hint',
  'qbit_restore_concurrent_use_notice',
  'qbit_restore_move_funds_after_scan',
  'qbit_restore_about_later',
  'qbit_restore_continue_to_wallet',
  'qbit_recovery_move_funds',
  'wallet_menu_move_funds',
  'qbit_receive_restored_count',
  'qbit_recovery_floors_pending',
  'qbit_recovery_unknown_status_signing_blocked'
];
// Gone with the home warning and the per-signature confirmation.
const droppedRestoredWalletKeys = [
  'qbit_restore_counters_minimum_warning',
  'qbit_restore_concurrent_instance_warning',
  'qbit_recovery_warning_title',
  'qbit_recovery_warning_body',
  'qbit_recovery_warning_recommendation',
  'qbit_recovery_or_divider',
  'qbit_recovery_continue_confirmation',
  'qbit_recovery_continue_using',
  'qbit_recovery_warning_collapsed_title',
  'qbit_recovery_dismiss_warning'
];

test('the restored-wallet explanation is translated in every locale, in calm words', () => {
  const read = (locale) => JSON.parse(fs.readFileSync(path.join(localesDir, locale, 'messages.json'), 'utf8'));
  const english = read('en');
  const locales = fs
    .readdirSync(localesDir)
    .filter((locale) => fs.existsSync(path.join(localesDir, locale, 'messages.json')));
  assert.ok(locales.length >= 6, 'expected the six supported locales');

  for (const locale of locales) {
    const messages = read(locale);
    for (const key of restoredWalletKeys) {
      const message = messages[key]?.message;
      assert.ok(message?.trim(), `${locale} must translate ${key}`);
      if (locale !== 'en')
        assert.notEqual(message, english[key].message, `${locale} must translate ${key}, not copy it`);
    }
    assert.deepEqual(
      (messages.qbit_receive_restored_count.message.match(/\$\d+/g) || []).sort(),
      ['$1'],
      `${locale} must keep the $1 of qbit_receive_restored_count`
    );
    for (const key of droppedRestoredWalletKeys) {
      assert.equal(messages[key], undefined, `${locale} must not keep ${key}`);
    }
  }
  for (const key of restoredWalletKeys) {
    assert.doesNotMatch(
      english[key].message,
      /risk|warning|danger|critical|strongly recommended/i,
      `the English ${key} must not alarm`
    );
  }
});

const summedFloorShareKeys = [
  'qbit_restore_summed_floor_share_regtest_history',
  'qbit_restore_summed_floor_share_regtest_stats',
  'qbit_restore_summed_floor_share_testnet4_history',
  'qbit_restore_summed_floor_share_testnet4_stats'
];
// By the restored network, and whether its own share is the larger one.
const summedFloorRefusalKeys = {
  qbit_restore_summed_floor_testnet4: { turnsOffLocalRegtest: true, namesDescriptors: false },
  qbit_restore_summed_floor_testnet4_own_share_larger: { turnsOffLocalRegtest: true, namesDescriptors: true },
  qbit_restore_summed_floor_regtest: { turnsOffLocalRegtest: false, namesDescriptors: true },
  qbit_restore_summed_floor_regtest_own_share_larger: { turnsOffLocalRegtest: false, namesDescriptors: true }
};
// Each locale's instruction to turn off Local Regtest in Advanced Settings,
// worded around the two settings labels.
const turnOffLocalRegtest = {
  en: 'turn off Local Regtest in Advanced Settings',
  es: 'desactive Regtest local en Configuración Avanzada',
  fr: 'désactivez Regtest local dans les Paramètres Avancés',
  ja: '詳細設定でローカル Regtest をオフに',
  ru: 'отключите «Локальный Regtest» в разделе «Расширенные настройки»',
  zh_TW: '在進階設定中關閉本機 Regtest'
};
const placeholders = (message) => (message.match(/\$\d+/g) || []).sort();

test('Qbit restore summed-floor refusals show both counts and say what to do in every locale', () => {
  const locales = fs
    .readdirSync(localesDir)
    .filter((locale) => fs.existsSync(path.join(localesDir, locale, 'messages.json')));
  assert.ok(locales.length >= 6, 'expected the six supported locales');

  for (const locale of locales) {
    const messages = JSON.parse(fs.readFileSync(path.join(localesDir, locale, 'messages.json'), 'utf8'));
    const label = (key) => {
      const message = messages[key]?.message;
      assert.ok(message?.trim(), `${locale} must translate ${key}`);
      return message;
    };

    for (const key of summedFloorShareKeys) {
      assert.deepEqual(placeholders(label(key)), ['$1'], `${locale} ${key} placeholders`);
    }

    const instruction = turnOffLocalRegtest[locale];
    assert.ok(instruction, `${locale} must have a Local Regtest instruction to check`);
    assert.ok(instruction.includes(label('local_regtest')), `${locale} instruction must name Local Regtest`);
    assert.ok(instruction.includes(label('advanced_settings')), `${locale} instruction must name Advanced Settings`);

    for (const [key, { turnsOffLocalRegtest, namesDescriptors }] of Object.entries(summedFloorRefusalKeys)) {
      const message = label(key);
      assert.deepEqual(placeholders(message), ['$1', '$2', '$3', '$4'], `${locale} ${key} placeholders`);
      // Turning off Local Regtest on a Regtest restore would leave Regtest.
      assert.equal(
        message.includes(instruction),
        turnsOffLocalRegtest,
        `${locale} ${key} ${turnsOffLocalRegtest ? 'must' : 'must not'} say to turn off Local Regtest`
      );
      if (namesDescriptors) {
        // The Testnet4 explorer cannot be turned off, so the funds stay
        // reachable through qbit Core.
        const lowered = message.toLocaleLowerCase();
        for (const name of ['qbit_core_recovery_descriptors', 'secret_recovery_phrase']) {
          assert.ok(lowered.includes(label(name).toLocaleLowerCase()), `${locale} ${key} must name ${name}`);
        }
      }
    }
  }
});
