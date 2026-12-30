(function () {
  if (window.__espressoBisBound) return;
  window.__espressoBisBound = true;

  var config = { productId: '', variants: {} };
  var configParsed = false;
  var configEl = document.getElementById('espresso-bis-variants');
  if (!configEl) {
    if (window.console) console.warn('espresso-bis: variant config element is missing');
  } else {
    try {
      var parsed = JSON.parse(configEl.textContent);
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('variant config is not an object');
      }
      config = parsed;
      configParsed = true;
    } catch (e) {
      if (window.console) console.warn('espresso-bis: variant config failed to parse', e);
    }
  }
  config.variants = config.variants || {};

  var holder = document.querySelector('[data-espresso-bis]');
  var currentVariantId = (holder && holder.getAttribute('data-variant-id')) || selectedVariantId();
  var restoring = false;

  function variantAvailable(variantId, availableFlag) {
    if (availableFlag === true || availableFlag === false) return availableFlag;
    if (variantId == null || variantId === '') return true;
    var key = String(variantId);
    if (Object.prototype.hasOwnProperty.call(config.variants, key)) {
      return config.variants[key] === true;
    }
    return true;
  }

  function selectedVariantId() {
    var input = document.querySelector(
      '.collection-quick-add-to-cart input[name="id"], form[action*="/cart/add"] input[name="id"], product-form input[name="id"]'
    );
    if (input && input.value) return input.value;
    try {
      return new URLSearchParams(window.location.search).get('variant');
    } catch (e) {
      return null;
    }
  }

  function buyAnchor() {
    return (
      document.querySelector('.collection-quick-add-to-cart') ||
      document.querySelector('product-form') ||
      document.querySelector('product-info') ||
      document.querySelector('form[action*="/cart/add"]')
    );
  }

  function placeHolder() {
    if (!holder) return;
    if (document.documentElement.contains(holder)) return;
    var anchor = buyAnchor();
    if (anchor && anchor.parentNode) {
      anchor.parentNode.insertBefore(holder, anchor.nextSibling);
    } else {
      document.body.appendChild(holder);
    }
  }

  function removeHolders() {
    var nodes = document.querySelectorAll('[data-espresso-bis]');
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].parentNode) nodes[i].parentNode.removeChild(nodes[i]);
    }
  }

  function ensureHolder(variantId) {
    if (!holder) {
      holder = document.createElement('div');
    }
    holder.setAttribute('data-espresso-bis', '');
    holder.setAttribute('data-product-id', String(config.productId || holder.getAttribute('data-product-id') || ''));
    holder.setAttribute('data-variant-id', String(variantId));
    placeHolder();

    var nodes = document.querySelectorAll('[data-espresso-bis]');
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i] !== holder && nodes[i].parentNode) {
        nodes[i].parentNode.removeChild(nodes[i]);
      }
    }
  }

  function syncVariant(variantId, availableFlag) {
    if (!configParsed) return;
    currentVariantId = variantId || null;
    if (!variantId) {
      removeHolders();
      return;
    }
    if (variantAvailable(variantId, availableFlag)) {
      removeHolders();
      return;
    }
    ensureHolder(variantId);
  }

  function restoreHolder() {
    if (restoring) return;
    restoring = true;
    try {
      syncVariant(currentVariantId || selectedVariantId());
    } finally {
      restoring = false;
    }
  }

  document.addEventListener('click', function (event) {
    var target = event.target;
    if (!target || !target.closest) return;
    var btn = target.closest('.collection-variant-button');
    if (!btn) return;
    var id = btn.getAttribute('data-variant-id');
    if (!id) return;
    var availableAttr = btn.getAttribute('data-variant-available');
    var availableFlag;
    if (availableAttr === 'true') availableFlag = true;
    else if (availableAttr === 'false') availableFlag = false;
    else if (btn.disabled) availableFlag = false;
    syncVariant(id, availableFlag);
  });

  document.addEventListener('change', function (event) {
    var target = event.target;
    if (!target) return;
    if (target.name === 'id' && target.value) {
      syncVariant(target.value);
      return;
    }
    if (target.closest && (target.closest('variant-selects') || target.closest('variant-radios'))) {
      syncVariant(selectedVariantId());
    }
  });

  function bindPubSub() {
    if (typeof subscribe !== 'function' || typeof PUB_SUB_EVENTS === 'undefined') return;
    subscribe(PUB_SUB_EVENTS.variantChange, function (event) {
      var variant = event && event.data && event.data.variant;
      if (variant && variant.id) {
        syncVariant(variant.id, variant.available);
      } else {
        syncVariant(null);
      }
      restoreHolder();
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindPubSub);
  } else {
    bindPubSub();
  }

  if (typeof MutationObserver === 'function') {
    var observer = new MutationObserver(function () {
      restoreHolder();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
})();
