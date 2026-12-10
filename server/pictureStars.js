// Stars for the picture mini game: shorter code earns more. Length is counted
// in Python tokens, not lines or characters, so a whole picture typed out as
// one long list on one line is still long, and comments, blank lines and
// indentation cost nothing. A string longer than LONG_STRING characters costs
// one token per character: otherwise the whole picture pasted in as one string
// is a single token and wins 3 stars (final review 2026-12-11). Colour names
// are far shorter, so ordinary answers and every par are unchanged.

const { runPythonScript } = require('./pythonRunner');

const MARKER = '__PYSIM_TOKENS__';
const LONG_STRING = 16;

const TOKEN_COUNTER = `
import base64, io, tokenize
src = base64.b64decode(__SRC).decode("utf-8")
skip = {tokenize.COMMENT, tokenize.NL, tokenize.NEWLINE, tokenize.INDENT,
        tokenize.DEDENT, tokenize.ENDMARKER, tokenize.ENCODING}
try:
    n = sum(len(t.string) if t.type == tokenize.STRING and len(t.string) > ${LONG_STRING} else 1
            for t in tokenize.generate_tokens(io.StringIO(src).readline) if t.type not in skip)
    print("${MARKER}" + str(n))
except (tokenize.TokenError, IndentationError, SyntaxError):
    print("${MARKER}-1")
`;

// The number of tokens in `code`, or null when Python cannot tokenize it.
async function countTokens(code) {
  const b64 = Buffer.from(String(code || ''), 'utf8').toString('base64');
  const run = await runPythonScript({ code: `__SRC = "${b64}"\n${TOKEN_COUNTER}`, timeoutMs: 4000 });
  const line = String(run.stdout || '').split('\n').find((l) => l.startsWith(MARKER));
  const n = line ? Number(line.slice(MARKER.length)) : -1;
  return Number.isInteger(n) && n >= 0 ? n : null;
}

// 3 stars at or under par, 2 within half again, 1 for any picture that matches.
function starsFor(tokens, par) {
  if (!Number.isInteger(tokens) || !Number.isInteger(par) || par <= 0) return 1;
  if (tokens <= par) return 3;
  if (tokens <= Math.floor(par * 1.5)) return 2;
  return 1;
}

// Picture creations (docs/superpowers/specs/2026-12-11-picture-creations-design.md):
// a picture passes when at least passPercent of its squares match. Compared in
// whole numbers, so 84.96% is not rounded up to 85.
function passesRule(passed, total, passPercent) {
  if (!Number.isInteger(total) || total <= 0) return false;
  return passed * 100 >= passPercent * total;
}

// 'exact' pictures earn stars by length alone. 'approx' ones need closeness
// too, or a short answer that paints only the background would earn three.
function starsForRule(rule, tokens, par, passed, total) {
  if (rule !== 'approx') return starsFor(tokens, par);
  const short = starsFor(tokens, par);
  if (short === 3 && passesRule(passed, total, 95)) return 3;
  if (short >= 2 && passesRule(passed, total, 90)) return 2;
  return 1;
}

module.exports = { countTokens, starsFor, passesRule, starsForRule };
