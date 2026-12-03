// A learner's program runs on the server, so it must not be able to read the
// server's secrets. Found 2026-11-29 (docs/bug-reports/2026-11-29-bug-hunt.md,
// C1): the runner handed the child `{ ...process.env }`, so a submission that
// printed the answer only `if 'DATABASE_URL' in os.environ` was graded correct.
//
// Two layers, both checked here:
//   1. Every platform: the child gets an allow-list of variables, never the
//      server's environment.
//   2. Linux with PYTHON_SANDBOX_USER (the Docker image): the child runs as
//      that unprivileged user through sudo, so it cannot read the server's
//      environment from /proc/1/environ either, and `timeout` kills it even
//      when the server is not allowed to signal it.
const assert = require('node:assert/strict');
const test = require('node:test');
const { pythonCommand, runPythonScript, learnerEnvironment } = require('../pythonRunner');

const SECRETS = {
  DATABASE_URL: 'postgres://user:secret@db.example.test:5432/app',
  SUPABASE_SECRET_KEY: 'sb_secret_test_value',
  AUTH_SMTP_PASS: 'smtp-test-password',
  NVIDIA_API_KEY: 'nvapi-test-value',
  PYSIM_SANDBOX_CANARY: 'canary',
};

test('the learner environment carries no server secret, only what Python needs', () => {
  const env = learnerEnvironment({ source: { ...SECRETS, PATH: '/usr/bin', LANG: 'C.UTF-8', HOME: '/home/node' }, tempDir: '/tmp/run-1' });
  for (const name of Object.keys(SECRETS)) assert.equal(env[name], undefined, `${name} must not reach learner code`);
  assert.equal(env.PATH, '/usr/bin');
  assert.equal(env.PYTHONIOENCODING, 'utf-8');
  assert.equal(env.PYTHONUTF8, '1');
  assert.equal(env.TMPDIR, '/tmp/run-1', 'scratch files go to the run directory');
});

test('a running program cannot see the server environment', async () => {
  const saved = {};
  for (const [name, value] of Object.entries(SECRETS)) { saved[name] = process.env[name]; process.env[name] = value; }
  try {
    const code = [
      'import os',
      `names = ${JSON.stringify(Object.keys(SECRETS))}`,
      'print(sorted(n for n in names if n in os.environ))',
    ].join('\n');
    const run = await runPythonScript({ code });
    assert.equal(run.error, '', run.stderr);
    assert.equal(run.stdout.trim(), '[]');
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  }
});

test('Thai output still works with the reduced environment', async () => {
  const run = await runPythonScript({ code: 'print("ยินดีต้อนรับ")' });
  assert.equal(run.stdout.trim(), 'ยินดีต้อนรับ');
});

test('on Linux with a sandbox user the run goes through sudo as that user, with a clean env and a kill timer', () => {
  const launch = pythonCommand({
    pythonBin: '/opt/venv/bin/python',
    filePath: '/tmp/run-1/solution.py',
    platform: 'linux',
    prlimitPath: '/usr/bin/prlimit',
    memoryLimitMb: 512,
    sandboxUser: 'pyrunner',
    sudoPath: '/usr/bin/sudo',
    env: { PATH: '/opt/venv/bin:/usr/bin', PYTHONIOENCODING: 'utf-8', TMPDIR: '/tmp/run-1' },
    timeoutMs: 4000,
  });
  assert.equal(launch.command, '/usr/bin/sudo');
  const args = launch.args;
  assert.deepEqual(args.slice(0, 5), ['-n', '-u', 'pyrunner', '--', 'env']);
  assert.equal(args[5], '-i', 'env -i drops everything sudo might have kept');
  assert.ok(args.includes('PYTHONIOENCODING=utf-8'));
  assert.ok(args.includes('HOME=/home/pyrunner'), 'HOME is the sandbox user\'s own');
  assert.ok(!args.some((a) => /DATABASE_URL|SECRET|PASS/.test(a)), 'no secret on the command line');
  const timeoutAt = args.indexOf('timeout');
  assert.ok(timeoutAt > 0, 'timeout kills a runaway program even if the server cannot signal sudo');
  assert.deepEqual(args.slice(timeoutAt, timeoutAt + 4), ['timeout', '-s', 'KILL', '6']);
  assert.deepEqual(args.slice(-5, -2), ['/usr/bin/prlimit', `--as=${512 * 1024 * 1024}`, '/opt/venv/bin/python']);
  assert.match(args.at(-2), /learner-guard\.py$/, 'the guard starts the program (python-runner-network.test.js)');
  assert.equal(args.at(-1), '/tmp/run-1/solution.py');
});

test('without a sandbox user (or off Linux) the run starts Python directly, as before', () => {
  const plain = pythonCommand({ pythonBin: 'python', filePath: 'C:\\t\\solution.py', platform: 'win32', prlimitPath: null, memoryLimitMb: 512, sandboxUser: 'pyrunner', sudoPath: null });
  assert.equal(plain.command, 'python');
  assert.match(plain.args[0], /learner-guard\.py$/);
  assert.deepEqual(plain.args.slice(1), ['C:\\t\\solution.py']);
});
