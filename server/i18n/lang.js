// The language of one request. The client sends X-PyArena-Lang on every /api
// call; anything else (no header, an old cached client, a bot, a background
// job, garbage) is Thai, which is exactly what the server did before the header
// existed. The value is never echoed or logged: it is only compared.
const LANG_HEADER = 'X-PyArena-Lang';

function requestLang(req) {
  const value = typeof req?.get === 'function' ? req.get(LANG_HEADER) : undefined;
  return value === 'en' ? 'en' : 'th';
}

module.exports = { LANG_HEADER, requestLang };
