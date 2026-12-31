(function () {
  'use strict';

  var ENDPOINT = 'https://emails.espres.so/api/v1/collect';
  var SID_CHARS = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

  function randomSid() {
    var length = 16;
    var bytes = new Uint8Array(length);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (var i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    var sid = '';
    for (var j = 0; j < length; j++) sid += SID_CHARS.charAt(bytes[j] % SID_CHARS.length);
    return sid;
  }

  function setShown(el, shown) {
    if (!el) return;
    el.hidden = !shown;
    el.style.display = shown ? '' : 'none';
  }

  function showSuccess(root) {
    setShown(root.querySelector('[data-partner-form]'), false);
    var success = root.querySelector('[data-partner-success]');
    setShown(success, true);
    if (success) success.style.display = 'flex';
  }

  function collect(root, email) {
    var key = (root.getAttribute('data-collect-key') || '').trim();
    var formName = root.getAttribute('data-partner-form-name') || '';
    if (!key || !formName) return Promise.resolve();

    var payload = {
      store: 'go',
      key: key,
      email: email,
      consent: true,
      sid: randomSid(),
      source: window.location.href,
      form: formName,
    };

    return fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(function () {
      return null;
    });
  }

  function bind(root) {
    if (root.getAttribute('data-partner-bound') === '1') return;
    root.setAttribute('data-partner-bound', '1');

    var openBtn = root.querySelector('[data-partner-open]');
    var modal = root.querySelector('[data-partner-modal]');
    var closeBtn = root.querySelector('[data-partner-close]');
    var form = root.querySelector('[data-partner-form]');
    var emailInput = root.querySelector('[data-partner-email]');
    var success = root.querySelector('[data-partner-success]');

    setShown(modal, false);
    setShown(success, false);
    if (form) form.style.display = 'flex';

    function openModal() {
      setShown(modal, true);
      if (modal) modal.style.display = 'flex';
    }

    function closeModal() {
      setShown(modal, false);
    }

    if (openBtn) openBtn.addEventListener('click', openModal);
    if (closeBtn) closeBtn.addEventListener('click', closeModal);
    if (modal) {
      modal.addEventListener('click', function (event) {
        if (event.target === modal) closeModal();
      });
    }

    if (!form) return;
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var email = emailInput ? String(emailInput.value || '').trim() : '';
      if (!email) return;
      showSuccess(root);
      collect(root, email);
    });
  }

  function start() {
    var roots = document.querySelectorAll('[data-partner-offer]');
    for (var i = 0; i < roots.length; i++) bind(roots[i]);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
