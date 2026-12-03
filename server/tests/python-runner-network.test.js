// A learner's program must not reach the network or start other programs.
//
// Found 2026-11-29 (docs/bug-reports/2026-11-29-bug-hunt.md, C1): a submission
// opened a connection to the database port before printing its answer, and
// passed. Its secrets were already out of reach (python-runner-sandbox.test.js),
// but the server could still be used to call out, or to probe the machines next
// to it on the KKU network.
//
// learner-guard.py starts every run. On Linux it installs a seccomp filter
// (enforced by the kernel, so nothing the program does in Python can undo it);
// on every platform it adds an audit hook that turns the same calls into a
// readable error. Both are exercised here: on Windows only the hook runs.
const assert = require('node:assert/strict');
const net = require('node:net');
const test = require('node:test');
const { runPythonScript, pythonCommand } = require('../pythonRunner');

// Python writes \r\n on Windows.
const lines = (text) => text.replace(/\r\n/g, '\n').trim();

const listen = () => new Promise((resolve) => {
  const accepted = [];
  const server = net.createServer((socket) => { accepted.push(socket); socket.end(); });
  server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port, accepted }));
});

test('a program cannot open a connection, and the server never sees one', async () => {
  const { server, port, accepted } = await listen();
  try {
    const run = await runPythonScript({
      code: [
        'import socket',
        'try:',
        `    socket.create_connection(("127.0.0.1", ${port}), timeout=2)`,
        '    print("connected")',
        'except Exception as error:',
        '    print("blocked", type(error).__name__)',
      ].join('\n'),
    });
    assert.match(run.stdout, /^blocked /, run.stdout + run.stderr);
    assert.equal(accepted.length, 0, 'no connection reached the listener');
  } finally {
    server.close();
  }
});

test('the other ways out are closed too: urllib, name lookup, raw sockets', async () => {
  const run = await runPythonScript({
    code: [
      'import socket, urllib.request',
      'attempts = {',
      '    "urlopen": lambda: urllib.request.urlopen("http://127.0.0.1:9/", timeout=2),',
      '    "getaddrinfo": lambda: socket.getaddrinfo("example.com", 80),',
      '    "udp": lambda: socket.socket(socket.AF_INET, socket.SOCK_DGRAM).sendto(b"x", ("127.0.0.1", 9)),',
      '    "bind": lambda: socket.socket().bind(("0.0.0.0", 0)),',
      '}',
      'for name, attempt in attempts.items():',
      '    try:',
      '        attempt()',
      '        print(name, "open")',
      '    except Exception:',
      '        print(name, "blocked")',
    ].join('\n'),
  });
  assert.equal(lines(run.stdout), ['urlopen', 'getaddrinfo', 'udp', 'bind'].map((n) => `${n} blocked`).join('\n'), run.stderr);
});

test('a program cannot start another program (curl, a shell, another python)', async () => {
  const run = await runPythonScript({
    code: [
      'import os, subprocess, sys',
      'attempts = {',
      '    "subprocess": lambda: subprocess.run([sys.executable, "-c", "print(1)"], capture_output=True),',
      '    "system": lambda: os.system("echo hi"),',
      '    "popen": lambda: os.popen("echo hi").read(),',
      '}',
      'for name, attempt in attempts.items():',
      '    try:',
      '        attempt()',
      '        print(name, "open")',
      '    except Exception:',
      '        print(name, "blocked")',
    ].join('\n'),
  });
  assert.equal(lines(run.stdout), 'subprocess blocked\nsystem blocked\npopen blocked', run.stdout + run.stderr);
});

// The audit hook can be stepped around (ctypes calls libc directly). On Linux
// that must not matter: the kernel refuses the syscall itself.
test('on Linux the kernel refuses the calls even when the Python hook is bypassed', { skip: process.platform !== 'linux' }, async () => {
  const { server, port, accepted } = await listen();
  try {
    const run = await runPythonScript({
      code: [
        'import ctypes, ctypes.util, socket, struct',
        'libc = ctypes.CDLL(ctypes.util.find_library("c") or "libc.so.6", use_errno=True)',
        'fd = libc.socket(socket.AF_INET, socket.SOCK_STREAM, 0)',
        'print("socket", fd, ctypes.get_errno())',
        // execve through system(): the shell never starts.
        'print("system", libc.system(b"echo started") != 0)',
        // Signals to other processes (other learners run as the same user).
        'print("kill", libc.kill(1, 0), ctypes.get_errno())',
      ].join('\n'),
    });
    assert.equal(lines(run.stdout), 'socket -1 1\nsystem True\nkill -1 1', run.stdout + run.stderr);
    assert.equal(accepted.length, 0);
    void port;
  } finally {
    server.close();
  }
});

test('ordinary programs behave exactly as before', async () => {
  // input(), Thai output, __name__, a class attribute, sys.exit codes.
  const run = await runPythonScript({
    input: '5\n',
    code: [
      'import sys',
      'class Counter:',
      '    count = 0',
      'Counter.count += 1',
      'n = int(input())',
      'print("ผลรวม", sum(range(n + 1)), __name__, Counter.count, sys.argv[0].endswith("solution.py"))',
    ].join('\n'),
  });
  assert.equal(run.error, '', run.stderr);
  assert.equal(run.stdout.trim(), 'ผลรวม 15 __main__ 1 True');

  const exited = await runPythonScript({ code: 'import sys\nprint("x")\nsys.exit(3)' });
  assert.equal(exited.exitCode, 3);
});

// asyncio builds a socket pair for its event loop (a loopback connection on
// Windows); the asyncio lessons failed until the guard let that one path through.
test('asyncio still runs', async () => {
  const run = await runPythonScript({
    code: [
      'import asyncio',
      'async def job(name):',
      '    await asyncio.sleep(0.01)',
      '    print("Job", name)',
      'async def main():',
      '    await asyncio.gather(job("A"), job("B"))',
      'asyncio.run(main())',
    ].join('\n'),
  });
  assert.equal(lines(run.stdout), 'Job A\nJob B', run.stderr);
});

test('a sibling file is importable, as before', async () => {
  const run = await runPythonScript({
    code: 'from helper import double\nprint(double(4))',
    files: { 'helper.py': 'def double(x):\n    return x * 2\n' },
  });
  assert.equal(run.stdout.trim(), '8', run.stderr);
});

test('an error points at the learner\'s own line, with no guard frames in the traceback', async () => {
  const run = await runPythonScript({ code: 'x = 1\ny = 0\nprint(x / y)' });
  assert.match(run.stderr, /File ".*solution\.py", line 3/);
  assert.match(run.stderr, /ZeroDivisionError/);
  assert.doesNotMatch(run.stderr, /learner-guard|runpy|<frozen/);
  assert.equal(run.stderr.match(/File "/g).length, 1, run.stderr);

  const syntax = await runPythonScript({ code: 'print("a"\n' });
  assert.match(syntax.stderr, /SyntaxError/);
  assert.match(syntax.stderr, /solution\.py", line 1/);
  assert.doesNotMatch(syntax.stderr, /learner-guard/);
});

test('every launch, sandboxed or not, starts the guard with the learner\'s file after it', () => {
  const linux = pythonCommand({
    pythonBin: '/opt/venv/bin/python', filePath: '/tmp/run-1/solution.py', platform: 'linux',
    prlimitPath: '/usr/bin/prlimit', memoryLimitMb: 512, sandboxUser: 'pyrunner', sudoPath: '/usr/bin/sudo',
    env: {}, timeoutMs: 4000,
  });
  assert.match(linux.args.at(-2), /learner-guard\.py$/);
  assert.equal(linux.args.at(-1), '/tmp/run-1/solution.py');

  const plain = pythonCommand({ pythonBin: 'python', filePath: 'C:\\t\\solution.py', platform: 'win32', prlimitPath: null, sudoPath: null });
  assert.match(plain.args[0], /learner-guard\.py$/);
  assert.equal(plain.args[1], 'C:\\t\\solution.py');
});
