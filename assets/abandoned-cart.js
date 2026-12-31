/*
  Pre-checkout abandoned cart events for go.espres.so.

  After a successful POST /cart/add, sends the /cart.js snapshot to
  https://emails.espres.so/api/v1/events/cart. Prices are decimal dollars
  (cents / 100), not cents. Network and JSON failures are swallowed so
  add-to-cart is never blocked. subscriber_token is never logged.

  Also listens for espresso:subscriber (espresso Email form identify) and
  for jQuery cart mutations from the mini-cart / upsell path, which uses
  $.ajax rather than fetch.
*/
(function () {
  'use strict';

  var ENDPOINT = 'https://emails.espres.so/api/v1/events/cart';
  var STOREFRONT_HOST = 'go.espres.so';
  var CART_URL = 'https://go.espres.so/cart';
  var COOKIE_NAME = 'subscriber_token';
  var MAX_AGE = 31536000;
  var MAX_BODY_BYTES = 32 * 1024;
  var MAX_TOKEN_LENGTH = 2000;
  var MAX_LINE_ITEMS = 40;

  function isGoHost(hostname) {
    return String(hostname || '').toLowerCase() === STOREFRONT_HOST;
  }

  function marketingExplicitlyDenied(shopify) {
    try {
      var privacy = shopify && shopify.customerPrivacy;
      if (!privacy || typeof privacy.marketingAllowed !== 'function') return false;
      return privacy.marketingAllowed() === false;
    } catch (e) {
      return false;
    }
  }

  function readCookie(cookieString, name) {
    var parts = String(cookieString || '').split(';');
    for (var i = 0; i < parts.length; i++) {
      var part = parts[i].replace(/^\s+/, '');
      var eq = part.indexOf('=');
      var key = eq === -1 ? part : part.slice(0, eq);
      if (key !== name) continue;
      var raw = eq === -1 ? '' : part.slice(eq + 1);
      try {
        return decodeURIComponent(raw);
      } catch (e) {
        return raw;
      }
    }
    return '';
  }

  function captureSubscriberToken(loc) {
    var params = new URLSearchParams(loc && loc.search ? loc.search : '');
    if (!params.has(COOKIE_NAME)) return { changed: false };
    var token = (params.get(COOKIE_NAME) || '').trim();
    if (token.length > MAX_TOKEN_LENGTH) token = '';
    params.delete(COOKIE_NAME);
    var qs = params.toString();
    var pathname = (loc && loc.pathname) || '/';
    var hash = (loc && loc.hash) || '';
    var url = pathname + (qs ? '?' + qs : '') + hash;
    var cookie = null;
    if (token) {
      var secure = loc && loc.protocol === 'https:' ? '; Secure' : '';
      cookie = COOKIE_NAME + '=' + encodeURIComponent(token) + '; Path=/; SameSite=Lax; Max-Age=' + MAX_AGE + secure;
    }
    return { changed: true, url: url, cookie: cookie };
  }

  function resolveIdentity(context, subscriberToken) {
    var email = context && typeof context.email === 'string' ? context.email.trim() : '';
    var optedIn = !!(context && context.accepts_marketing === true);
    if (optedIn && email) return { email: email };
    var token = typeof subscriberToken === 'string' ? subscriberToken.trim() : '';
    if (token) return { subscriber_token: token };
    return null;
  }

  function centsToDollars(cents) {
    var n;
    if (typeof cents === 'number') n = cents;
    else if (typeof cents === 'string' && cents.trim() !== '') n = Number(cents);
    else return null;
    if (!Number.isFinite(n) || n < 0) return null;
    return (n / 100).toFixed(2);
  }

  function toHttpsUrl(value) {
    if (typeof value !== 'string') return undefined;
    var url = value.trim();
    if (!url) return undefined;
    if (url.indexOf('//') === 0) url = 'https:' + url;
    if (url.indexOf('https://') !== 0 || url.length > 2000) return undefined;
    try {
      var parsed = new URL(url);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return undefined;
    } catch (e) {
      return undefined;
    }
    return url;
  }

  function idString(value) {
    if (value === undefined || value === null || value === '') return undefined;
    var s = String(value);
    if (!/^\d{1,20}$/.test(s) || s === '0') return undefined;
    return s;
  }

  function clampQuantity(value) {
    var n = Math.trunc(Number(value));
    if (!Number.isFinite(n) || n < 1) return 1;
    if (n > 999) return 999;
    return n;
  }

  function clipped(value, max) {
    if (typeof value !== 'string') return undefined;
    var text = value.trim();
    if (!text) return undefined;
    return text.length > max ? text.slice(0, max) : text;
  }

  function buildLineItem(item) {
    if (!item) return null;
    var productId = idString(item.product_id);
    var variantId = idString(item.variant_id);
    if (!productId && !variantId) return null;
    var line = { quantity: clampQuantity(item.quantity) };
    if (productId) line.product_id = productId;
    if (variantId) line.variant_id = variantId;
    var sku = clipped(item.sku, 80);
    if (sku) line.sku = sku;
    var title = clipped(item.product_title || item.title, 300);
    if (title) line.title = title;
    var variantTitle = clipped(item.variant_title, 300);
    if (variantTitle) line.variant_title = variantTitle;
    var cents = item.final_price != null ? item.final_price : item.price;
    var price = centsToDollars(cents);
    if (price != null) line.price = price;
    var imageSource = typeof item.image === 'string' ? item.image : item.featured_image && item.featured_image.url;
    var imageUrl = toHttpsUrl(imageSource);
    if (imageUrl) line.image_url = imageUrl;
    if (typeof item.url === 'string' && item.url.charAt(0) === '/') {
      var productUrl = toHttpsUrl('https://' + STOREFRONT_HOST + item.url);
      if (productUrl) line.url = productUrl;
    }
    return line;
  }

  function buildPayload(cart, identity, options) {
    options = options || {};
    var currencySource = (cart && cart.currency) || options.currency || 'USD';
    var total = centsToDollars(cart && cart.total_price);
    var sourceItems = cart && Array.isArray(cart.items) ? cart.items : [];
    var lineItems = [];
    var limit = Math.min(sourceItems.length, MAX_LINE_ITEMS);
    for (var i = 0; i < limit; i++) {
      var line = buildLineItem(sourceItems[i]);
      if (line) lineItems.push(line);
    }
    var payload = {
      store: 'GO',
      storefront_host: STOREFRONT_HOST,
      market: 'GO',
    };
    if (identity && identity.email) payload.email = identity.email;
    else if (identity && identity.subscriber_token) payload.subscriber_token = identity.subscriber_token;
    payload.currency = String(currencySource).toUpperCase();
    payload.total_price = total == null ? '0.00' : total;
    payload.cart_total = payload.total_price;
    payload.cart_url = CART_URL;
    payload.occurred_at = options.occurredAt || new Date().toISOString();
    payload.line_items = lineItems;
    return payload;
  }

  function serializePayload(payload) {
    if (!payload || !payload.line_items || !payload.line_items.length) return null;
    if (payload.total_price == null || payload.cart_total == null) return null;
    var body = JSON.stringify(payload);
    if (body.length <= MAX_BODY_BYTES) return body;
    var items = payload.line_items.slice();
    while (items.length > 1) {
      items.pop();
      body = JSON.stringify(Object.assign({}, payload, { line_items: items }));
      if (body.length <= MAX_BODY_BYTES) return body;
    }
    return body.length <= MAX_BODY_BYTES ? body : null;
  }

  function cartEventRequest(body) {
    return {
      url: ENDPOINT,
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        mode: 'cors',
        credentials: 'omit',
        keepalive: true,
        body: body,
      },
    };
  }

  function readContext(doc) {
    var empty = { email: null, accepts_marketing: false };
    try {
      if (!doc || typeof doc.getElementById !== 'function') return empty;
      var el = doc.getElementById('abandoned-cart-context');
      if (!el) return empty;
      var raw = el.textContent != null ? el.textContent : el.innerHTML;
      var data = JSON.parse(raw);
      return {
        email: typeof data.email === 'string' ? data.email : null,
        accepts_marketing: data.accepts_marketing === true,
      };
    } catch (e) {
      return empty;
    }
  }

  function requestPath(raw, location) {
    if (!raw) return '';
    try {
      var origin = (location && location.origin) || 'https://' + STOREFRONT_HOST;
      return new URL(raw, origin).pathname.replace(/\/+$/, '');
    } catch (e) {
      return '';
    }
  }

  function requestUrl(input) {
    if (typeof input === 'string') return input;
    if (typeof URL !== 'undefined' && input instanceof URL) return String(input);
    if (input && typeof input.url === 'string') return input.url;
    return '';
  }

  function requestMethod(input, init) {
    var method = 'GET';
    if (init && init.method) method = String(init.method);
    else if (input && typeof input === 'object' && input.method) method = String(input.method);
    return method.toUpperCase();
  }

  function isCartAdd(input, init, location) {
    if (requestMethod(input, init) !== 'POST') return false;
    return /\/cart\/add(?:\.js)?$/.test(requestPath(requestUrl(input), location));
  }

  function isCartMutation(url, method, location) {
    if (String(method || 'GET').toUpperCase() !== 'POST') return false;
    return /\/cart\/(?:add|change|update)(?:\.js)?$/.test(requestPath(url, location));
  }

  function subscriberEventAllowed(event) {
    var detail = event && event.detail;
    if (!detail || detail.store == null || detail.store === '') return true;
    return String(detail.store).toLowerCase() === 'go';
  }

  function ajaxSucceeded(xhr) {
    if (!xhr) return false;
    var status = Number(xhr.status);
    return status >= 200 && status < 300;
  }

  function sendCartEvent(win, fetchImpl) {
    try {
      if (!win || !win.location || !isGoHost(win.location.hostname)) return;
      if (marketingExplicitlyDenied(win.Shopify)) return;
      var doc = win.document;
      var identity = resolveIdentity(readContext(doc), readCookie(doc && doc.cookie, COOKIE_NAME));
      if (!identity) return;
      Promise.resolve(fetchImpl('/cart.js', { credentials: 'same-origin', headers: { Accept: 'application/json' } }))
        .then(function (res) {
          if (!res || !res.ok || typeof res.json !== 'function') return null;
          return res.json();
        })
        .then(function (cart) {
          if (!cart || !win.location || !isGoHost(win.location.hostname)) return;
          if (marketingExplicitlyDenied(win.Shopify)) return;
          var fresh = resolveIdentity(readContext(doc), readCookie(doc && doc.cookie, COOKIE_NAME));
          if (!fresh) return;
          if (centsToDollars(cart.total_price) == null) return;
          var active = win.Shopify && win.Shopify.currency && win.Shopify.currency.active;
          var body = serializePayload(buildPayload(cart, fresh, { currency: active }));
          if (!body) return;
          var req = cartEventRequest(body);
          return fetchImpl(req.url, req.init);
        })
        .catch(function () {});
    } catch (e) {}
  }

  function cartFetch(win) {
    if (win && typeof win.__espressoAbandonedCartNativeFetch === 'function') {
      return win.__espressoAbandonedCartNativeFetch;
    }
    if (win && typeof win.fetch === 'function') return win.fetch.bind(win);
    return null;
  }

  function installFetchHook(win) {
    if (!win || typeof win.fetch !== 'function' || win.__espressoAbandonedCartFetch) return;
    var nativeFetch = win.fetch.bind(win);
    win.__espressoAbandonedCartNativeFetch = nativeFetch;
    win.__espressoAbandonedCartFetch = true;
    win.fetch = function (input, init) {
      var responsePromise = nativeFetch(input, init);
      try {
        if (isCartAdd(input, init, win.location)) {
          Promise.resolve(responsePromise).then(
            function (response) {
              if (response && response.ok) sendCartEvent(win, nativeFetch);
            },
            function () {},
          );
        }
      } catch (e) {}
      return responsePromise;
    };
  }

  function installJqueryHook(win) {
    if (!win || win.__espressoAbandonedCartJquery) return;
    var jq = win.jQuery || win.$;
    if (typeof jq !== 'function') return;
    var $doc;
    try {
      $doc = jq(win.document);
    } catch (e) {
      return;
    }
    if (!$doc || typeof $doc.ajaxComplete !== 'function') return;
    win.__espressoAbandonedCartJquery = true;
    $doc.ajaxComplete(function (event, xhr, settings) {
      try {
        if (!settings) return;
        var method = settings.type || settings.method || 'GET';
        if (!isCartMutation(settings.url, method, win.location)) return;
        if (!ajaxSucceeded(xhr)) return;
        var fetchImpl = cartFetch(win);
        if (fetchImpl) sendCartEvent(win, fetchImpl);
      } catch (e) {}
    });
  }

  function installSubscriberListener(win) {
    if (!win || typeof win.addEventListener !== 'function' || win.__espressoAbandonedCartSubscriber) return;
    win.__espressoAbandonedCartSubscriber = true;
    win.addEventListener('espresso:subscriber', function (event) {
      try {
        if (win.__espressoAbandonedCartSubscriberSent) return;
        if (!subscriberEventAllowed(event)) return;
        win.__espressoAbandonedCartSubscriberSent = true;
        var fetchImpl = cartFetch(win);
        if (fetchImpl) sendCartEvent(win, fetchImpl);
      } catch (e) {}
    });
  }

  function boot(win) {
    if (!win || win.__espressoAbandonedCartBooted) return;
    win.__espressoAbandonedCartBooted = true;
    try {
      var captured = captureSubscriberToken(win.location || {});
      if (captured.changed) {
        if (captured.cookie && win.document) win.document.cookie = captured.cookie;
        if (win.history && typeof win.history.replaceState === 'function') {
          win.history.replaceState(win.history.state, '', captured.url);
        }
      }
    } catch (e) {}
    try {
      installFetchHook(win);
    } catch (e) {}
    try {
      installJqueryHook(win);
    } catch (e) {}
    try {
      installSubscriberListener(win);
    } catch (e) {}
  }

  var api = {
    ENDPOINT: ENDPOINT,
    MAX_BODY_BYTES: MAX_BODY_BYTES,
    isGoHost: isGoHost,
    marketingExplicitlyDenied: marketingExplicitlyDenied,
    readCookie: readCookie,
    captureSubscriberToken: captureSubscriberToken,
    resolveIdentity: resolveIdentity,
    centsToDollars: centsToDollars,
    toHttpsUrl: toHttpsUrl,
    buildLineItem: buildLineItem,
    buildPayload: buildPayload,
    serializePayload: serializePayload,
    cartEventRequest: cartEventRequest,
    readContext: readContext,
    isCartAdd: isCartAdd,
    isCartMutation: isCartMutation,
    subscriberEventAllowed: subscriberEventAllowed,
    sendCartEvent: sendCartEvent,
    boot: boot,
  };

  if (typeof module === 'object' && module.exports && typeof window === 'undefined') {
    module.exports = api;
  }

  if (typeof window !== 'undefined' && window.document) {
    try {
      boot(window);
    } catch (e) {}
  }
})();
