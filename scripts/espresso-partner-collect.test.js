const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '../assets/espresso-partner-collect.js'), 'utf8');
const section = fs.readFileSync(path.join(__dirname, '../sections/section-partner-offer.liquid'), 'utf8');

assert.match(section, /You are signing up to receive product updates and newsletters in accordance with our privacy policy\. You can unsubscribe at any time\./);
assert.match(section, /partner-wework/);
assert.match(section, /partner-industrious/);
assert.match(section, /partner-amex/);
assert.doesNotMatch(section, /hilton/i);
assert.match(section, /settings\.espresso_collect_public_key/);
assert.doesNotMatch(section, /pk_go_/);

function createDom(options) {
  const listeners = {};
  const attrs = {
    'data-collect-key': options.key,
    'data-partner-form-name': options.formName,
  };
  const form = {
    hidden: false,
    style: {},
    addEventListener(type, handler) {
      listeners['form:' + type] = handler;
    },
  };
  const success = { hidden: true, style: {} };
  const email = { value: options.email };
  const openBtn = {
    addEventListener(type, handler) {
      listeners['open:' + type] = handler;
    },
  };
  const closeBtn = {
    addEventListener(type, handler) {
      listeners['close:' + type] = handler;
    },
  };
  const modal = {
    hidden: true,
    style: {},
    addEventListener(type, handler) {
      listeners['modal:' + type] = handler;
    },
  };
  const root = {
    getAttribute(name) {
      return attrs[name] || null;
    },
    setAttribute(name, value) {
      attrs[name] = value;
    },
    querySelector(selector) {
      if (selector === '[data-partner-form]') return form;
      if (selector === '[data-partner-success]') return success;
      if (selector === '[data-partner-email]') return email;
      if (selector === '[data-partner-open]') return openBtn;
      if (selector === '[data-partner-close]') return closeBtn;
      if (selector === '[data-partner-modal]') return modal;
      return null;
    },
  };
  return { root, form, success, listeners, modal };
}

async function runCase(options) {
  const requests = [];
  const { root, form, success, listeners } = createDom(options);
  const sandbox = {
    window: {
      location: { href: 'https://go.espres.so/pages/wework' },
      crypto: {
        getRandomValues(bytes) {
          for (let i = 0; i < bytes.length; i++) bytes[i] = i + 1;
          return bytes;
        },
      },
    },
    document: {
      readyState: 'complete',
      querySelectorAll() {
        return [root];
      },
      addEventListener() {},
    },
    fetch(url, init) {
      requests.push({ url, init });
      if (options.fail) return Promise.reject(new Error('network'));
      return Promise.resolve({ ok: true });
    },
    Uint8Array,
    Math,
    Promise,
    JSON,
    String,
  };
  sandbox.window.crypto = sandbox.window.crypto;
  vm.runInNewContext(source, sandbox);
  listeners['form:submit']({ preventDefault() {} });
  await new Promise((resolve) => setTimeout(resolve, 20));
  return { requests, form, success };
}

(async function () {
  const ok = await runCase({
    key: 'pk_test_key',
    formName: 'partner-wework',
    email: 'member@example.com',
  });
  assert.strictEqual(ok.form.hidden, true);
  assert.strictEqual(ok.success.hidden, false);
  assert.strictEqual(ok.requests.length, 1);
  assert.strictEqual(ok.requests[0].url, 'https://emails.espres.so/api/v1/collect');
  const body = JSON.parse(ok.requests[0].init.body);
  assert.strictEqual(body.store, 'go');
  assert.strictEqual(body.key, 'pk_test_key');
  assert.strictEqual(body.email, 'member@example.com');
  assert.strictEqual(body.consent, true);
  assert.strictEqual(body.form, 'partner-wework');
  assert.strictEqual(body.source, 'https://go.espres.so/pages/wework');
  assert.ok(body.sid.length >= 8 && body.sid.length <= 64);

  const failed = await runCase({
    key: 'pk_test_key',
    formName: 'partner-amex',
    email: 'member@example.com',
    fail: true,
  });
  assert.strictEqual(failed.form.hidden, true);
  assert.strictEqual(failed.success.hidden, false);

  const emptyKey = await runCase({
    key: '',
    formName: 'partner-industrious',
    email: 'member@example.com',
  });
  assert.strictEqual(emptyKey.form.hidden, true);
  assert.strictEqual(emptyKey.success.hidden, false);
  assert.strictEqual(emptyKey.requests.length, 0);

  console.log('espresso-partner-collect checks passed');
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
