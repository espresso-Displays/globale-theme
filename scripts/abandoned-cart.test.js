const assert = require('assert');
const fs = require('fs');
const path = require('path');
const cart = require('../assets/abandoned-cart.js');

const occurredAt = '2026-12-18T00:00:00.000Z';

function sampleItem(overrides) {
  return Object.assign(
    {
      product_id: 111,
      variant_id: 9001,
      sku: 'D15',
      product_title: 'espresso Display 15',
      title: 'espresso Display 15 - Black',
      variant_title: 'Black',
      quantity: 1,
      price: 50000,
      final_price: 44900,
      image: '//cdn.shopify.com/d15.jpg',
      url: '/products/espresso-display-15',
    },
    overrides || {},
  );
}

function sampleCart(overrides) {
  return Object.assign(
    {
      currency: 'usd',
      total_price: 44900,
      items: [sampleItem()],
    },
    overrides || {},
  );
}

const tests = [];
function test(name, fn) {
  tests.push({ name: name, fn: fn });
}

test('converts cents to decimal dollars', function () {
  assert.strictEqual(cart.centsToDollars(44900), '449.00');
  assert.strictEqual(cart.centsToDollars(199), '1.99');
  assert.strictEqual(cart.centsToDollars(0), '0.00');
  assert.strictEqual(cart.centsToDollars(10), '0.10');
  assert.strictEqual(cart.centsToDollars('44900'), '449.00');
  assert.strictEqual(cart.centsToDollars(-1), null);
  assert.strictEqual(cart.centsToDollars(undefined), null);
  assert.notStrictEqual(cart.centsToDollars(44900), '44900');
});

test('builds the GO cart payload in dollars', function () {
  const payload = cart.buildPayload(sampleCart(), { email: 'shopper@example.com' }, { occurredAt: occurredAt });
  assert.strictEqual(payload.store, 'GO');
  assert.strictEqual(payload.storefront_host, 'go.espres.so');
  assert.strictEqual(payload.market, 'GO');
  assert.strictEqual(payload.email, 'shopper@example.com');
  assert.strictEqual(payload.subscriber_token, undefined);
  assert.strictEqual(payload.currency, 'USD');
  assert.strictEqual(payload.total_price, '449.00');
  assert.strictEqual(payload.cart_total, '449.00');
  assert.strictEqual(payload.cart_url, 'https://go.espres.so/cart');
  assert.strictEqual(payload.occurred_at, occurredAt);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(payload, 'event_id'), false);
  assert.strictEqual(payload.line_items.length, 1);
  const line = payload.line_items[0];
  assert.strictEqual(line.product_id, '111');
  assert.strictEqual(line.variant_id, '9001');
  assert.strictEqual(line.sku, 'D15');
  assert.strictEqual(line.title, 'espresso Display 15');
  assert.strictEqual(line.variant_title, 'Black');
  assert.strictEqual(line.quantity, 1);
  assert.strictEqual(line.price, '449.00');
  assert.strictEqual(line.image_url, 'https://cdn.shopify.com/d15.jpg');
  assert.strictEqual(line.url, 'https://go.espres.so/products/espresso-display-15');
});

test('falls back to Shopify currency and item.price', function () {
  const payload = cart.buildPayload(
    sampleCart({
      currency: '',
      total_price: 199,
      items: [sampleItem({ final_price: null, price: 199, product_title: '', title: 'Cable' })],
    }),
    { subscriber_token: 'tok' },
    { currency: 'aud', occurredAt: occurredAt },
  );
  assert.strictEqual(payload.currency, 'AUD');
  assert.strictEqual(payload.total_price, '1.99');
  assert.strictEqual(payload.cart_total, '1.99');
  assert.strictEqual(payload.email, undefined);
  assert.strictEqual(payload.subscriber_token, 'tok');
  assert.strictEqual(payload.line_items[0].title, 'Cable');
  assert.strictEqual(payload.line_items[0].price, '1.99');
});

test('normalizes urls and omits non-https values', function () {
  assert.strictEqual(cart.toHttpsUrl('//cdn.shopify.com/d15.jpg'), 'https://cdn.shopify.com/d15.jpg');
  assert.strictEqual(cart.toHttpsUrl('https://cdn.shopify.com/d15.jpg'), 'https://cdn.shopify.com/d15.jpg');
  assert.strictEqual(cart.toHttpsUrl('http://cdn.shopify.com/d15.jpg'), undefined);
  assert.strictEqual(cart.toHttpsUrl('https://user:pass@cdn.shopify.com/d15.jpg'), undefined);
  const dropped = cart.buildLineItem(
    sampleItem({
      image: 'http://cdn.shopify.com/d15.jpg',
      url: 'https://evil.example/products/espresso-display-15',
      sku: '',
      variant_title: null,
    }),
  );
  assert.strictEqual(dropped.image_url, undefined);
  assert.strictEqual(dropped.url, undefined);
  assert.strictEqual(dropped.sku, undefined);
  assert.strictEqual(dropped.variant_title, undefined);
  const relative = cart.buildLineItem(sampleItem({ image: '', url: '/products/espresso-display-15?variant=9001' }));
  assert.strictEqual(relative.url, 'https://go.espres.so/products/espresso-display-15?variant=9001');
  const featured = cart.buildLineItem(
    sampleItem({ image: null, featured_image: { url: '//cdn.shopify.com/alt.jpg' } }),
  );
  assert.strictEqual(featured.image_url, 'https://cdn.shopify.com/alt.jpg');
});

test('clamps quantity and caps line items at 40', function () {
  const line = cart.buildLineItem(sampleItem({ quantity: 5000 }));
  assert.strictEqual(line.quantity, 999);
  assert.strictEqual(cart.buildLineItem(sampleItem({ quantity: 0 })).quantity, 1);
  assert.strictEqual(cart.buildLineItem(sampleItem({ quantity: 2.9 })).quantity, 2);
  const items = [];
  for (let i = 0; i < 45; i++) items.push(sampleItem({ variant_id: 1000 + i }));
  const payload = cart.buildPayload(sampleCart({ items: items }), { email: 'a@b.co' }, { occurredAt: occurredAt });
  assert.strictEqual(payload.line_items.length, 40);
  assert.strictEqual(cart.buildLineItem({ quantity: 1 }), null);
});

test('keeps the JSON body within 32 KB', function () {
  const items = [];
  for (let i = 0; i < 40; i++) {
    items.push(
      sampleItem({
        variant_id: 2000 + i,
        product_title: 'X'.repeat(500),
        variant_title: 'V'.repeat(500),
        sku: 'S'.repeat(120),
        image: 'https://cdn.shopify.com/' + 'i'.repeat(1800) + '.jpg',
        url: '/products/' + 'p'.repeat(1800),
      }),
    );
  }
  const payload = cart.buildPayload(
    sampleCart({ items: items, total_price: 100 }),
    { email: 'a@b.co' },
    { occurredAt: occurredAt },
  );
  const full = JSON.stringify(payload);
  assert.ok(full.length > cart.MAX_BODY_BYTES);
  const body = cart.serializePayload(payload);
  assert.ok(body);
  assert.ok(body.length <= cart.MAX_BODY_BYTES);
  const parsed = JSON.parse(body);
  assert.ok(parsed.line_items.length >= 1);
  assert.ok(parsed.line_items.length < 40);
});

test('request matches the cart event contract', function () {
  const body = cart.serializePayload(
    cart.buildPayload(sampleCart(), { email: 'shopper@example.com' }, { occurredAt: occurredAt }),
  );
  const req = cart.cartEventRequest(body);
  assert.strictEqual(req.url, 'https://emails.espres.so/api/v1/events/cart');
  assert.strictEqual(req.init.method, 'POST');
  assert.deepStrictEqual(req.init.headers, { 'Content-Type': 'application/json' });
  assert.strictEqual(req.init.mode, 'cors');
  assert.strictEqual(req.init.credentials, 'omit');
  assert.strictEqual(req.init.keepalive, true);
  assert.ok(req.init.body.length <= 32768);
});

test('gates identity so email and subscriber_token are never both sent', function () {
  assert.deepStrictEqual(cart.resolveIdentity({ email: 'shopper@example.com', accepts_marketing: true }, 'tok'), {
    email: 'shopper@example.com',
  });
  assert.deepStrictEqual(cart.resolveIdentity({ email: 'shopper@example.com', accepts_marketing: false }, 'tok'), {
    subscriber_token: 'tok',
  });
  assert.strictEqual(cart.resolveIdentity({ email: 'shopper@example.com', accepts_marketing: false }, ''), null);
  assert.strictEqual(cart.resolveIdentity({ email: null, accepts_marketing: false }, ''), null);
  assert.deepStrictEqual(cart.resolveIdentity({ email: '  ', accepts_marketing: true }, ' tok '), {
    subscriber_token: 'tok',
  });
  assert.strictEqual(cart.resolveIdentity(null, '   '), null);
});

test('gates the host and an explicit marketing denial', function () {
  assert.strictEqual(cart.isGoHost('go.espres.so'), true);
  assert.strictEqual(cart.isGoHost('GO.ESPRES.SO'), true);
  assert.strictEqual(cart.isGoHost('go.espres.so.evil.com'), false);
  assert.strictEqual(cart.isGoHost('preview.myshopify.com'), false);
  assert.strictEqual(cart.isGoHost(''), false);
  assert.strictEqual(
    cart.marketingExplicitlyDenied({
      customerPrivacy: {
        marketingAllowed: function () {
          return false;
        },
      },
    }),
    true,
  );
  assert.strictEqual(
    cart.marketingExplicitlyDenied({
      customerPrivacy: {
        marketingAllowed: function () {
          return true;
        },
      },
    }),
    false,
  );
  assert.strictEqual(cart.marketingExplicitlyDenied({}), false);
  assert.strictEqual(cart.marketingExplicitlyDenied(undefined), false);
  assert.strictEqual(
    cart.marketingExplicitlyDenied({
      customerPrivacy: {
        marketingAllowed: function () {
          throw new Error('privacy unavailable');
        },
      },
    }),
    false,
  );
});

test('persists subscriber_token and strips it from the url', function () {
  const logs = [];
  const original = console.log;
  console.log = function () {
    logs.push(Array.from(arguments).join(' '));
  };
  try {
    const captured = cart.captureSubscriberToken({
      protocol: 'https:',
      pathname: '/products/espresso-display-15',
      search: '?foo=1&subscriber_token=abc.def_xyz&bar=2',
      hash: '#details',
    });
    assert.strictEqual(captured.changed, true);
    assert.strictEqual(captured.url, '/products/espresso-display-15?foo=1&bar=2#details');
    assert.strictEqual(captured.cookie, 'subscriber_token=abc.def_xyz; Path=/; SameSite=Lax; Max-Age=31536000; Secure');
    assert.strictEqual(captured.cookie.includes('Domain='), false);
    assert.strictEqual(
      logs.some((line) => line.includes('abc.def_xyz')),
      false,
    );

    const http = cart.captureSubscriberToken({
      protocol: 'http:',
      pathname: '/cart',
      search: '?subscriber_token=%20tok%20en%20',
      hash: '',
    });
    assert.strictEqual(http.url, '/cart');
    assert.strictEqual(http.cookie, 'subscriber_token=tok%20en; Path=/; SameSite=Lax; Max-Age=31536000');
    assert.strictEqual(http.cookie.includes('Secure'), false);
    assert.strictEqual(cart.readCookie(http.cookie, 'subscriber_token'), 'tok en');

    const empty = cart.captureSubscriberToken({
      protocol: 'https:',
      pathname: '/',
      search: '?subscriber_token=%20%20&keep=1',
      hash: '',
    });
    assert.strictEqual(empty.cookie, null);
    assert.strictEqual(empty.url, '/?keep=1');

    const absent = cart.captureSubscriberToken({ pathname: '/cart', search: '?keep=1', hash: '' });
    assert.deepStrictEqual(absent, { changed: false });
  } finally {
    console.log = original;
  }
});

test('recognizes cart add requests only', function () {
  const location = { origin: 'https://go.espres.so' };
  assert.strictEqual(cart.isCartAdd('/cart/add', { method: 'POST' }, location), true);
  assert.strictEqual(cart.isCartAdd('/cart/add.js', { method: 'post' }, location), true);
  assert.strictEqual(cart.isCartAdd('https://go.espres.so/en/cart/add.js', { method: 'POST' }, location), true);
  assert.strictEqual(cart.isCartAdd('/cart/add', { method: 'GET' }, location), false);
  assert.strictEqual(cart.isCartAdd('/cart/update.js', { method: 'POST' }, location), false);
  assert.strictEqual(cart.isCartAdd('/cart.js', { method: 'GET' }, location), false);
  assert.strictEqual(cart.isCartAdd({ url: '/cart/add', method: 'POST' }, null, location), true);
});

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise(function (res, rej) {
    resolve = res;
    reject = rej;
  });
  return { promise: promise, resolve: resolve, reject: reject };
}

function flush() {
  return new Promise(function (resolve) {
    setTimeout(resolve, 0);
  });
}

function fakeWindow(options) {
  options = options || {};
  const cookies = { value: options.cookie || '' };
  const calls = [];
  const doc = {
    get cookie() {
      return cookies.value;
    },
    set cookie(value) {
      cookies.value = value;
    },
    getElementById: function (id) {
      if (id !== 'abandoned-cart-context') return null;
      return { textContent: JSON.stringify(options.context || { email: null, accepts_marketing: false }) };
    },
  };
  const win = {
    location: {
      protocol: 'https:',
      hostname: options.hostname || 'go.espres.so',
      origin: 'https://' + (options.hostname || 'go.espres.so'),
      pathname: '/products/espresso-display-15',
      search: options.search || '',
      hash: options.hash || '',
    },
    history: {
      state: { shopify: true },
      replaceState: function (state, title, url) {
        this.state = state;
        this.replaced = url;
      },
    },
    document: doc,
    Shopify: options.shopify || { currency: { active: 'USD' } },
    fetch: function (input, init) {
      calls.push({ input: input, init: init });
      const pending = deferred();
      return pending.promise;
    },
    addEventListener: function (type, fn) {
      if (!this._listeners[type]) this._listeners[type] = [];
      this._listeners[type].push(fn);
    },
    dispatchEvent: function (event) {
      const list = this._listeners[event && event.type] || [];
      for (let i = 0; i < list.length; i++) list[i](event);
      return true;
    },
    _listeners: {},
  };
  win._calls = calls;
  win._cookies = cookies;
  return win;
}

test('boot stores the cookie and strips the param without logging it', function () {
  const logs = [];
  const original = console.log;
  console.log = function () {
    logs.push(Array.from(arguments).join(' '));
  };
  const win = fakeWindow({ search: '?utm=spring&subscriber_token=secret-token', hash: '#buy' });
  try {
    cart.boot(win);
    assert.strictEqual(win.history.replaced, '/products/espresso-display-15?utm=spring#buy');
    assert.strictEqual(win.history.state.shopify, true);
    assert.strictEqual(
      win._cookies.value,
      'subscriber_token=secret-token; Path=/; SameSite=Lax; Max-Age=31536000; Secure',
    );
    assert.strictEqual(win._cookies.value.indexOf('Domain='), -1);
    assert.strictEqual(logs.join('\n').indexOf('secret-token'), -1);
  } finally {
    console.log = original;
  }
});

function instrument(win) {
  const calls = [];
  win.fetch = function (input, init) {
    const entry = { input: input, init: init || {}, pending: deferred() };
    calls.push(entry);
    return entry.pending.promise;
  };
  return calls;
}

test('a successful add posts the cart snapshot and a failed add does not', async function () {
  const hooked = fakeWindow({
    context: { email: 'shopper@example.com', accepts_marketing: true },
    cookie: 'subscriber_token=should-not-send',
  });
  const responses = instrument(hooked);
  cart.boot(hooked);
  const addPromise = hooked.fetch('/cart/add.js', { method: 'POST', body: '{}' });
  assert.strictEqual(addPromise, responses[0].pending.promise);
  assert.strictEqual(responses.length, 1);
  responses[0].pending.resolve({
    ok: true,
    json: function () {
      return Promise.resolve({ status: 'bad' });
    },
  });
  await addPromise;
  await flush();
  const cartCall = responses.find(function (entry) {
    return entry.input === '/cart.js';
  });
  assert.ok(cartCall, 'expected GET /cart.js');
  cartCall.pending.resolve({
    ok: true,
    json: function () {
      return Promise.resolve(sampleCart());
    },
  });
  await flush();
  const post = responses.find(function (entry) {
    return entry.input === cart.ENDPOINT;
  });
  assert.ok(post, 'expected cart event POST');
  assert.strictEqual(post.init.method, 'POST');
  assert.strictEqual(post.init.mode, 'cors');
  assert.strictEqual(post.init.credentials, 'omit');
  assert.strictEqual(post.init.keepalive, true);
  assert.deepStrictEqual(post.init.headers, { 'Content-Type': 'application/json' });
  const body = JSON.parse(post.init.body);
  assert.strictEqual(body.email, 'shopper@example.com');
  assert.strictEqual(body.subscriber_token, undefined);
  assert.strictEqual(body.total_price, '449.00');
  assert.strictEqual(body.cart_total, '449.00');
  assert.strictEqual(body.event_id, undefined);
  assert.strictEqual(body.line_items[0].price, '449.00');

  const failed = fakeWindow({
    context: { email: 'shopper@example.com', accepts_marketing: true },
  });
  const failedCalls = instrument(failed);
  cart.boot(failed);
  const failedAdd = failed.fetch('/cart/add', { method: 'POST' });
  failedCalls[0].pending.resolve({ ok: false, status: 422 });
  await failedAdd;
  await flush();
  assert.strictEqual(
    failedCalls.some(function (entry) {
      return entry.input === cart.ENDPOINT || entry.input === '/cart.js';
    }),
    false,
  );
});

test('skips the network when the host, consent, or identity does not qualify', async function () {
  async function attempt(options) {
    const win = fakeWindow(options);
    const calls = [];
    win.fetch = function (input, init) {
      const entry = { input: input, init: init, pending: deferred() };
      calls.push(entry);
      return entry.pending.promise;
    };
    cart.boot(win);
    const add = win.fetch('/cart/add', { method: 'POST' });
    calls[0].pending.resolve({ ok: true });
    await add;
    await flush();
    await flush();
    return calls;
  }

  function inputs(calls) {
    return calls.map(function (entry) {
      return entry.input;
    });
  }

  const preview = await attempt({
    hostname: 'globale-theme.myshopify.com',
    context: { email: 'a@b.co', accepts_marketing: true },
  });
  assert.deepStrictEqual(inputs(preview), ['/cart/add']);

  const denied = await attempt({
    context: { email: 'a@b.co', accepts_marketing: true },
    shopify: {
      customerPrivacy: {
        marketingAllowed: function () {
          return false;
        },
      },
    },
  });
  assert.deepStrictEqual(inputs(denied), ['/cart/add']);

  const anonymous = await attempt({ context: { email: null, accepts_marketing: false }, cookie: '' });
  assert.deepStrictEqual(inputs(anonymous), ['/cart/add']);

  const guest = await attempt({
    context: { email: null, accepts_marketing: false },
    cookie: 'subscriber_token=guest-token',
  });
  const guestCart = guest.find(function (entry) {
    return entry.input === '/cart.js';
  });
  assert.ok(guestCart);
  guestCart.pending.resolve({
    ok: true,
    json: function () {
      return Promise.resolve(sampleCart());
    },
  });
  await flush();
  const guestPost = guest.find(function (entry) {
    return entry.input === cart.ENDPOINT;
  });
  assert.ok(guestPost);
  const guestBody = JSON.parse(guestPost.init.body);
  assert.strictEqual(guestBody.subscriber_token, 'guest-token');
  assert.strictEqual(guestBody.email, undefined);
  assert.strictEqual(guestBody.store, 'GO');
});

test('recognizes jQuery cart mutations and subscriber store gating', function () {
  const location = { origin: 'https://go.espres.so' };
  assert.strictEqual(cart.isCartMutation('/cart/add.js', 'POST', location), true);
  assert.strictEqual(cart.isCartMutation('/cart/change.js', 'post', location), true);
  assert.strictEqual(cart.isCartMutation('https://go.espres.so/en/cart/update.js', 'POST', location), true);
  assert.strictEqual(cart.isCartMutation('/cart/add.js', 'GET', location), false);
  assert.strictEqual(cart.isCartMutation('/cart.js', 'GET', location), false);
  assert.strictEqual(cart.isCartMutation('/cart/clear.js', 'POST', location), false);
  assert.strictEqual(cart.subscriberEventAllowed({ detail: { store: 'go' } }), true);
  assert.strictEqual(cart.subscriberEventAllowed({ detail: { store: 'GO' } }), true);
  assert.strictEqual(cart.subscriberEventAllowed({ detail: {} }), true);
  assert.strictEqual(cart.subscriberEventAllowed({}), true);
  assert.strictEqual(cart.subscriberEventAllowed({ detail: { store: 'us' } }), false);
});

async function resolveCartAndCollect(calls, cartData) {
  await flush();
  const cartCall = calls.find(function (entry) {
    return entry.input === '/cart.js';
  });
  if (!cartCall) return { cartCall: null, post: null };
  cartCall.pending.resolve({
    ok: true,
    json: function () {
      return Promise.resolve(cartData);
    },
  });
  await flush();
  const post = calls.find(function (entry) {
    return entry.input === cart.ENDPOINT;
  });
  return { cartCall: cartCall, post: post || null };
}

function attachJquery(win) {
  const handlers = [];
  function jq() {
    return {
      ajaxComplete: function (fn) {
        handlers.push(fn);
      },
    };
  }
  jq.complete = function (xhr, settings) {
    handlers.forEach(function (fn) {
      fn({}, xhr, settings);
    });
  };
  win.jQuery = jq;
  win.$ = jq;
  return jq;
}

test('espresso:subscriber posts the cart once with subscriber_token and never logs it', async function () {
  const logs = [];
  const original = console.log;
  console.log = function () {
    logs.push(Array.from(arguments).join(' '));
  };
  const win = fakeWindow({
    context: { email: null, accepts_marketing: false },
    cookie: 'subscriber_token=form-token',
  });
  const calls = instrument(win);
  try {
    cart.boot(win);
    win.dispatchEvent({ type: 'espresso:subscriber', detail: { store: 'go' } });
    const first = await resolveCartAndCollect(calls, sampleCart());
    assert.ok(first.cartCall, 'expected GET /cart.js after subscriber identify');
    assert.ok(first.post, 'expected cart event POST');
    const body = JSON.parse(first.post.init.body);
    assert.strictEqual(body.subscriber_token, 'form-token');
    assert.strictEqual(body.email, undefined);
    assert.strictEqual(body.store, 'GO');
    assert.strictEqual(logs.join('\n').indexOf('form-token'), -1);

    win.dispatchEvent({ type: 'espresso:subscriber', detail: { store: 'go' } });
    await flush();
    assert.strictEqual(
      calls.filter(function (entry) {
        return entry.input === '/cart.js' || entry.input === cart.ENDPOINT;
      }).length,
      2,
    );
  } finally {
    console.log = original;
  }
});

test('espresso:subscriber skips other stores, empty carts, and keeps email over token', async function () {
  const other = fakeWindow({
    context: { email: null, accepts_marketing: false },
    cookie: 'subscriber_token=form-token',
  });
  const otherCalls = instrument(other);
  cart.boot(other);
  other.dispatchEvent({ type: 'espresso:subscriber', detail: { store: 'us' } });
  await flush();
  assert.strictEqual(
    otherCalls.some(function (entry) {
      return entry.input === '/cart.js' || entry.input === cart.ENDPOINT;
    }),
    false,
  );

  other.dispatchEvent({ type: 'espresso:subscriber', detail: {} });
  const missingStore = await resolveCartAndCollect(otherCalls, sampleCart({ items: [], total_price: 0 }));
  assert.ok(missingStore.cartCall, 'missing store should still identify');
  assert.strictEqual(missingStore.post, null);

  const loggedIn = fakeWindow({
    context: { email: 'shopper@example.com', accepts_marketing: true },
    cookie: 'subscriber_token=form-token',
  });
  const loggedInCalls = instrument(loggedIn);
  cart.boot(loggedIn);
  loggedIn.dispatchEvent({ type: 'espresso:subscriber', detail: { store: 'go' } });
  const identified = await resolveCartAndCollect(loggedInCalls, sampleCart());
  assert.ok(identified.post);
  const body = JSON.parse(identified.post.init.body);
  assert.strictEqual(body.email, 'shopper@example.com');
  assert.strictEqual(body.subscriber_token, undefined);
});

test('jQuery cart add, change, and update post the cart snapshot', async function () {
  async function mutate(url) {
    const win = fakeWindow({
      context: { email: null, accepts_marketing: false },
      cookie: 'subscriber_token=upsell-token',
    });
    const jq = attachJquery(win);
    const calls = instrument(win);
    cart.boot(win);
    jq.complete({ status: 200 }, { type: 'POST', url: url });
    return resolveCartAndCollect(calls, sampleCart());
  }

  const added = await mutate('/cart/add.js');
  assert.ok(added.post, 'expected POST after jQuery /cart/add.js');
  assert.strictEqual(JSON.parse(added.post.init.body).subscriber_token, 'upsell-token');

  const changed = await mutate('/cart/change.js');
  assert.ok(changed.post, 'expected POST after jQuery /cart/change.js');

  const updated = await mutate('/cart/update.js');
  assert.ok(updated.post, 'expected POST after jQuery /cart/update.js');

  const failed = fakeWindow({
    context: { email: null, accepts_marketing: false },
    cookie: 'subscriber_token=upsell-token',
  });
  const failedJq = attachJquery(failed);
  const failedCalls = instrument(failed);
  cart.boot(failed);
  failedJq.complete({ status: 422 }, { type: 'POST', url: '/cart/add.js' });
  await flush();
  assert.strictEqual(
    failedCalls.some(function (entry) {
      return entry.input === cart.ENDPOINT || entry.input === '/cart.js';
    }),
    false,
  );
});

test('source never logs subscriber_token', function () {
  const source = fs.readFileSync(path.join(__dirname, '../assets/abandoned-cart.js'), 'utf8');
  assert.strictEqual(source.indexOf('console.'), -1);
});

async function main() {
  let passed = 0;
  for (let i = 0; i < tests.length; i++) {
    await tests[i].fn();
    passed += 1;
    console.log('ok - ' + tests[i].name);
  }
  console.log(passed + ' tests passed');
}

main().catch(function (err) {
  console.error(err);
  process.exit(1);
});
