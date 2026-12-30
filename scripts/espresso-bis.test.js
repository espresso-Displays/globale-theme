const assert = require('assert');
const fs = require('fs');
const path = require('path');

const snippet = fs.readFileSync(path.join(__dirname, '../snippets/espresso-bis.liquid'), 'utf8');

function renderVariantMap(productId, variants) {
  const entries = variants
    .map((variant, index) => {
      const key = JSON.stringify(String(variant.id));
      const comma = index === variants.length - 1 ? '' : ',';
      return `        ${key}: ${variant.available}${comma}`;
    })
    .join('\n');
  return `{
    "productId": ${productId},
    "variants": {
${entries}
    }
  }`;
}

assert.match(
  snippet,
  /\{\{\s*variant\.id\s*\|\s*append:\s*''\s*\|\s*json\s*\}\}/,
  'variant map keys must be quoted via append + json',
);
assert.doesNotMatch(
  snippet,
  /\{\{\s*variant\.id\s*\|\s*json\s*\}\}\s*:/,
  'variant map must not use unquoted numeric keys',
);

const rendered = renderVariantMap(8332694651034, [
  { id: 45161106145434, available: false },
  { id: 45161106178202, available: true },
]);
const parsed = JSON.parse(rendered);
assert.strictEqual(parsed.productId, 8332694651034);
assert.strictEqual(parsed.variants['45161106145434'], false);
assert.strictEqual(parsed.variants['45161106178202'], true);

assert.throws(() => {
  JSON.parse('{"productId": 8332694651034, "variants": {45161106145434: false, 45161106178202: true}}');
});

async function runBrowserChecks() {
  let JSDOM;
  try {
    ({ JSDOM } = require('jsdom'));
  } catch (e) {
    console.log('jsdom not installed; skipped DOM fallback checks');
    return;
  }

  const bisJs = fs.readFileSync(path.join(__dirname, '../assets/espresso-bis.js'), 'utf8');

  function boot(configText) {
    const html = `<!doctype html><html><body>
      <script type="application/json" id="espresso-bis-variants">${configText}</script>
      <form class="collection-quick-add-to-cart" action="/cart/add">
        <input type="hidden" name="id" value="45161106145434">
      </form>
      <div data-espresso-bis data-product-id="8332694651034" data-variant-id="45161106145434"></div>
    </body></html>`;
    const warnings = [];
    const dom = new JSDOM(html, { runScripts: 'dangerously', url: 'https://go.espres.so/products/x' });
    dom.window.console.warn = (...args) => warnings.push(args);
    const script = dom.window.document.createElement('script');
    script.textContent = bisJs;
    dom.window.document.body.appendChild(script);
    dom.window.document.body.appendChild(dom.window.document.createElement('span'));
    return { window: dom.window, warnings };
  }

  const invalid = boot('{"productId": 8332694651034, "variants": {45161106145434: false, 45161106178202: true}}');
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(invalid.window.document.querySelector('[data-espresso-bis]'), 'invalid config must keep the server-rendered placeholder');
  assert.ok(invalid.warnings.length > 0, 'invalid config must log a console.warn');

  const valid = boot(rendered);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(valid.window.document.querySelector('[data-espresso-bis]'), 'valid sold-out config must keep the placeholder');
}

runBrowserChecks()
  .then(() => {
    console.log('espresso-bis checks passed');
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
