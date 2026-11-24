const assert = require('node:assert/strict');
const path = require('node:path');
const test = require('node:test');

// The built page is served with per-file cache policies. The locale files are
// loaded by a fixed name, so they must be re-checked on each visit: a copy
// cached before a deploy would otherwise show raw translation keys.
process.env.DATABASE_URL = 'postgres://health:health@127.0.0.1:1/health';
process.env.SUPABASE_URL = 'https://example.supabase.co';
process.env.SUPABASE_SECRET_KEY = 'sb_secret_health_test_only';

const { clientCacheHeaders } = require('../server');

const root = path.join(path.sep, 'dist');
const policy = (...parts) => {
  let value = null;
  clientCacheHeaders(root)({ setHeader: (_name, v) => { value = v; } }, path.join(root, ...parts));
  return value;
};

test('locale files and the page are re-checked; hashed assets are immutable', () => {
  assert.equal(policy('locales', 'th', 'translation.json'), 'no-cache');
  assert.equal(policy('locales', 'en', 'translation.json'), 'no-cache');
  assert.equal(policy('index.html'), 'no-cache');
  assert.equal(policy('assets', 'index-Ab3dEf9Z.js'), 'public, max-age=31536000, immutable');
  assert.equal(policy('pyodide', 'pyodide.asm.wasm'), 'public, max-age=604800');
  assert.equal(policy('robots.txt'), 'public, max-age=86400');
});
