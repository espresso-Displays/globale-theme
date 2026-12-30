(function () {
  if (window.__espressoBisBound) return;
  window.__espressoBisBound = true;

  var holder = document.querySelector('[data-espresso-bis]');
  if (!holder) return;

  var restoring = false;

  function setVariantId(id) {
    if (!id) return;
    var value = String(id);
    holder.setAttribute('data-variant-id', value);
    var nodes = document.querySelectorAll('[data-espresso-bis]');
    for (var i = 0; i < nodes.length; i++) {
      nodes[i].setAttribute('data-variant-id', value);
    }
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

  function restoreHolder() {
    if (restoring || !holder) return;
    restoring = true;
    try {
      if (!document.documentElement.contains(holder)) {
        var anchor = buyAnchor();
        if (anchor && anchor.parentNode) {
          anchor.parentNode.insertBefore(holder, anchor.nextSibling);
        } else {
          document.body.appendChild(holder);
        }
      }
      var replacementId = null;
      var nodes = document.querySelectorAll('[data-espresso-bis]');
      for (var i = 0; i < nodes.length; i++) {
        if (nodes[i] !== holder && nodes[i].parentNode) {
          replacementId = nodes[i].getAttribute('data-variant-id') || replacementId;
          nodes[i].parentNode.removeChild(nodes[i]);
        }
      }
      if (replacementId) setVariantId(replacementId);
    } finally {
      restoring = false;
    }
  }

  document.addEventListener('click', function (event) {
    var target = event.target;
    if (!target || !target.closest) return;
    var btn = target.closest('.collection-variant-button');
    if (!btn || btn.disabled) return;
    var id = btn.getAttribute('data-variant-id');
    if (id) setVariantId(id);
  });

  document.addEventListener('change', function (event) {
    var target = event.target;
    if (!target) return;
    if (target.name === 'id' && target.value) {
      setVariantId(target.value);
      return;
    }
    if (target.closest && (target.closest('variant-selects') || target.closest('variant-radios'))) {
      var id = selectedVariantId();
      if (id) setVariantId(id);
    }
  });

  function bindPubSub() {
    if (typeof subscribe !== 'function' || typeof PUB_SUB_EVENTS === 'undefined') return;
    subscribe(PUB_SUB_EVENTS.variantChange, function (event) {
      var variant = event && event.data && event.data.variant;
      if (variant && variant.id) setVariantId(variant.id);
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
