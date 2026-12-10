// server/pythonRunner.js
//
// Running a learner's Python in a child process, with a timeout and a temp
// directory that always gets cleaned up.
//
// This was written for the Competitive Arena and lived inline in server.js. It
// is a module now because the merged problem grader needs the same thing, and
// two copies of "spawn python, feed stdin, kill it after N seconds" is exactly
// how the five different answer-checkers in this project came about.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

// Trailing whitespace and \r\n differences are not wrong answers.
const normalizeOutput = (value = '') => String(value ?? '').replace(/\r\n/g, '\n').trim();

// Most problems state one exact answer. A few cannot: Competitive Arena's
// "Password Generator" asks for a random 4-digit PIN, so its stored expected
// value is the pattern `regexp:\d{4}` instead of a literal. The prefix is a
// convention the data has used since before the merge, and nothing in the code
// had ever implemented it - so those problems compared a real answer against
// the literal string "regexp:..." and could never be passed.
//
// Lives here rather than in the grader because BOTH callers need it: the lesson
// and mini-game grader goes through runPythonCase, and so does Competitive
// Arena's own test runner.
const EXPECTED_PATTERN_PREFIX = 'regexp:';

const matchesExpected = (actual, expected) => {
    const want = String(expected ?? '');
    if (!want.startsWith(EXPECTED_PATTERN_PREFIX)) {
        return actual === normalizeOutput(want);
    }
    const source = want.slice(EXPECTED_PATTERN_PREFIX.length).trim();
    try {
        return new RegExp(source).test(actual);
    } catch {
        // A pattern that does not compile is a broken problem. Reject, so it
        // shows up as a problem nobody can pass rather than one everybody
        // passes without writing anything.
        return false;
    }
};

const resolvePythonBin = () => {
    const configuredPython = process.env.PYTHON_BIN || process.env.PYTHON;
    if (configuredPython) return configuredPython;

    const bundledPython = path.join(
        os.homedir(), '.cache', 'codex-runtimes', 'codex-primary-runtime',
        'dependencies', 'python', 'python.exe'
    );

    if (fs.existsSync(bundledPython)) return bundledPython;
    return 'python';
};

// The timeout bounds time, not memory: `a = []; while True: a.append(...)` grew
// to gigabytes before it fired. On Linux (the Docker image) every run goes
// through `prlimit --as`, so such a program dies with MemoryError instead of
// starving the server. 512 MB still imports pandas/matplotlib/flask - with
// OpenBLAS kept to one thread, which otherwise reserves memory per core and
// fails to start under the cap (measured 2026-10-29: a growing list stopped in
// 3.4 s). PYTHON_MEMORY_LIMIT_MB=0 turns it off; Windows has no prlimit.
const DEFAULT_MEMORY_LIMIT_MB = 512;
const MEMORY_LIMIT_MESSAGE = 'โปรแกรมใช้หน่วยความจำมากเกินไป (เช่น เพิ่มข้อมูลในลูปไม่รู้จบ หรือสร้างตัวเลข/ลิสต์ขนาดใหญ่มาก)';
const PRLIMIT_PATH = ['/usr/bin/prlimit', '/bin/prlimit'].find((candidate) => {
    try { return fs.existsSync(candidate); } catch { return false; }
}) || null;
const memoryLimitMb = () => {
    const configured = process.env.PYTHON_MEMORY_LIMIT_MB;
    return configured === undefined || configured === '' ? DEFAULT_MEMORY_LIMIT_MB : Number(configured) || 0;
};

// A learner's program runs on this server, so it must never see the server's
// environment: DATABASE_URL, the Supabase secret key and the SMTP password all
// live there. Until 2026-11-29 the child got `{ ...process.env }`, and a
// submission that printed its answer only `if 'DATABASE_URL' in os.environ`
// was graded correct (docs/bug-reports/2026-11-29-bug-hunt.md, C1). The child
// now gets this allow-list - what Python and Windows need to start, nothing
// that is a credential - plus the variables set below.
const LEARNER_ENV_ALLOWED = new Set([
    'PATH', 'PATHEXT', 'SYSTEMROOT', 'SYSTEMDRIVE', 'WINDIR', 'COMSPEC',
    'HOME', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA',
    'LANG', 'LC_ALL', 'LC_CTYPE', 'VIRTUAL_ENV', 'MPLBACKEND',
]);

const learnerEnvironment = ({ source = process.env, tempDir }) => {
    const env = {};
    for (const [name, value] of Object.entries(source || {})) {
        // Windows names are case-insensitive (Path, SystemRoot).
        if (value !== undefined && LEARNER_ENV_ALLOWED.has(name.toUpperCase())) env[name] = String(value);
    }
    if (tempDir) {
        env.TMPDIR = tempDir;
        env.TEMP = tempDir;
        env.TMP = tempDir;
    }
    // Without these, Python encodes stdout with the console codepage, and on
    // Windows that cannot represent Thai: every problem whose answer prints
    // Thai died with UnicodeEncodeError and produced empty output, which grades
    // as a wrong answer. This project's problems are largely Thai.
    env.PYTHONIOENCODING = 'utf-8';
    env.PYTHONUTF8 = '1';
    env.OPENBLAS_NUM_THREADS = '1';
    return env;
};

// The Docker image sets PYTHON_SANDBOX_USER (an unprivileged account) and lets
// the server run commands as it through sudo. A clean env alone is not enough
// on Linux: a program running as the SAME user as the server can read the
// server's environment from /proc/1/environ. As another user it cannot.
const SUDO_PATH = ['/usr/bin/sudo', '/bin/sudo'].find((candidate) => {
    try { return fs.existsSync(candidate); } catch { return false; }
}) || null;

// Every program starts through learner-guard.py, which closes the network and
// the ability to start other programs before running the learner's file as
// __main__ (seccomp on Linux, an audit hook everywhere). A submission used to
// be able to open a connection to the database port (docs/bug-reports/
// 2026-11-29-bug-hunt.md, C1).
const LEARNER_GUARD_PATH = path.join(__dirname, 'learner-guard.py');

// A traceback names every file by its full path: the temp directory on this
// server (C:\Users\...\Temp\pysim-run-xxxx\solution.py) and the server's
// own folder (learner-guard.py). Learners saw that in their error messages.
// Keep only the file name; the line numbers are what they need.
const scrubPaths = (text) => (typeof text === 'string'
    ? text.replace(/File "(?:[^"\n]*[\\/])?([^"\\/\n]+)"/g, 'File "$1"')
    : text);

const pythonCommand = ({
    pythonBin,
    filePath,
    platform = process.platform,
    prlimitPath = PRLIMIT_PATH,
    memoryLimitMb: limitMb = memoryLimitMb(),
    sandboxUser = process.env.PYTHON_SANDBOX_USER || '',
    sudoPath = SUDO_PATH,
    guardPath = LEARNER_GUARD_PATH,
    env = {},
    timeoutMs = 4000,
}) => {
    const capped = platform === 'linux' && prlimitPath && limitMb > 0;
    const program = [pythonBin, guardPath, filePath];
    const python = capped
        ? [prlimitPath, `--as=${Math.floor(limitMb * 1024 * 1024)}`, ...program]
        : program;

    if (platform === 'linux' && sandboxUser && sudoPath) {
        const childEnv = { ...env, HOME: process.env.PYTHON_SANDBOX_HOME || `/home/${sandboxUser}` };
        return {
            command: sudoPath,
            args: [
                '-n', '-u', sandboxUser, '--',
                // env -i: start from nothing, whatever sudo's own policy keeps.
                'env', '-i', ...Object.entries(childEnv).map(([name, value]) => `${name}=${value}`),
                // The server cannot always signal a process sudo started, so the
                // program carries its own deadline as well.
                'timeout', '-s', 'KILL', String(Math.ceil(timeoutMs / 1000) + 2),
                ...python,
            ],
            env: {},
            sandboxed: true,
        };
    }
    if (capped) {
        return { command: python[0], args: python.slice(1), env: { OPENBLAS_NUM_THREADS: '1' } };
    }
    return { command: pythonBin, args: program.slice(1), env: {} };
};

/**
 * Run a script and hand back whatever it printed. Never rejects: a crash, a
 * syntax error and a timeout all come back as a resolved result with `error`
 * set, because every caller here wants to score the attempt rather than fail
 * the request.
 */
const runPythonScript = ({ code, input = '', timeoutMs = 4000, files = {}, mainFileName = 'solution.py' }) => new Promise((resolve) => {
    const pythonBin = resolvePythonBin();
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pysim-run-'));
    // Extra files let a caller run the learner's code as its OWN module rather
    // than pasted into a bigger script. That is what keeps the line numbers in
    // an error message the same as the ones in the learner's editor.
    for (const [name, contents] of Object.entries(files || {})) {
        fs.writeFileSync(path.join(tempDir, path.basename(name)), String(contents ?? ''), 'utf8');
    }
    const filePath = path.join(tempDir, mainFileName);
    fs.writeFileSync(filePath, String(code || ''), 'utf8');

    const cleanup = () => fs.rm(tempDir, { recursive: true, force: true }, () => {});

    let child;
    try {
        const env = learnerEnvironment({ tempDir });
        const launch = pythonCommand({ pythonBin, filePath, env, timeoutMs });
        if (launch.sandboxed) {
            // The sandbox user reads the code and may write scratch files here;
            // sudoers gives it umask 0 so the server can still delete them.
            fs.chmodSync(tempDir, 0o777);
        }
        child = spawn(launch.command, launch.args, {
            cwd: tempDir,
            stdio: ['pipe', 'pipe', 'pipe'],
            windowsHide: true,
            // Sandboxed, the learner's variables travel on `env -i`; sudo itself
            // needs only PATH.
            env: launch.sandboxed ? { PATH: process.env.PATH || '/usr/bin:/bin' } : { ...env, ...launch.env },
        });
    } catch (error) {
        cleanup();
        resolve({ stdout: '', stderr: '', exitCode: null, error: `Python runner failed (${pythonBin}): ${error.message}`, timedOut: false });
        return;
    }

    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        cleanup();
        resolve({ ...result, stderr: scrubPaths(result.stderr), error: scrubPaths(result.error) });
    };

    const timer = setTimeout(() => {
        child.kill();
        finish({ stdout, stderr, exitCode: null, error: 'Execution timed out', timedOut: true });
    }, timeoutMs);

    // A correct answer prints a handful of lines. Output anywhere near this size
    // is a runaway `print` loop, and letting the buffers grow without a ceiling
    // lets one submission exhaust the server's memory in the few seconds before
    // the timeout fires - the timeout bounds TIME, not memory. When the ceiling
    // is hit we stop the program early rather than wait it out, and report it as
    // a beginner-readable Thai message, not a wrong answer with silent empty
    // output.
    const MAX_OUTPUT_BYTES = 256 * 1024;
    let outputBytes = 0;
    let outputCapped = false;
    const appendOutput = (stream, chunk) => {
        if (outputCapped) return;
        const text = chunk.toString();
        outputBytes += Buffer.byteLength(text, 'utf8');
        if (stream === 'out') stdout += text; else stderr += text;
        if (outputBytes >= MAX_OUTPUT_BYTES) {
            outputCapped = true;
            try { child.kill(); } catch { /* already gone; close/error reports it */ }
            finish({
                stdout,
                stderr,
                exitCode: null,
                error: 'โปรแกรมพิมพ์ผลลัพธ์ออกมามากเกินไป อาจเกิดจากลูปที่ทำงานวนไม่รู้จบ',
                timedOut: true,
            });
        }
    };

    child.stdout.on('data', (chunk) => appendOutput('out', chunk));
    child.stderr.on('data', (chunk) => appendOutput('err', chunk));
    child.on('error', (error) => {
        finish({ stdout, stderr, exitCode: null, error: `Python runner failed (${pythonBin}): ${error.message}`, timedOut: false });
    });
    child.on('close', (code) => {
        // Whether the program FAILED is the exit status, not whether it wrote
        // anything to stderr. Python puts warnings there too, and a learner may
        // print their own debugging there, neither of which makes a correct
        // answer wrong. `error` still carries the traceback when the program
        // really did fail, because that is what the learner needs to read.
        const exitCode = Number.isInteger(code) ? code : 0;
        const failure = stderr.trim() || `โปรแกรมจบด้วยรหัส ${exitCode}`;
        finish({
            stdout,
            stderr,
            exitCode,
            error: exitCode === 0 ? '' : (/^MemoryError\b/m.test(stderr) ? MEMORY_LIMIT_MESSAGE : failure),
            timedOut: false,
        });
    });

    // A program that exits without reading all of its input (`exit()`, or a
    // crash on line 1) closes the pipe while the input is still being written.
    // That surfaces as an 'error' event on stdin (EPIPE / EOF) - asynchronous,
    // so the try/catch below never sees it - and an unhandled 'error' event
    // ends the whole server. The close handler already reports the result.
    child.stdin.on('error', () => {});
    try {
        child.stdin.write(String(input || ''));
        if (!String(input || '').endsWith('\n')) child.stdin.write('\n');
        child.stdin.end();
    } catch {
        // The process can already be gone; the close/error handler reports it.
    }
});

/**
 * One stdin/stdout test case. Kept with the exact result shape the Competitive
 * Arena already builds its feedback from.
 */
const runPythonCase = async ({ code, input, expected, timeoutMs = 4000, files, mainFileName }) => {
    const run = await runPythonScript({ code, input, timeoutMs, files, mainFileName });
    const actual = normalizeOutput(run.stdout);
    // A case passes when the program finished cleanly AND printed the expected
    // output. Both halves matter: `passed` used to be gated on stderr being
    // empty, which failed correct answers that emitted a warning, and it never
    // looked at the exit status at all, so a program that printed the right
    // thing and then crashed was counted as passing.
    const ranCleanly = !run.timedOut && run.exitCode === 0;
    return {
        input,
        expected,
        actual,
        stderr: run.stderr || '',
        error: run.error || '',
        passed: ranCleanly && matchesExpected(actual, expected),
    };
};

module.exports = {
    scrubPaths, normalizeOutput, matchesExpected, resolvePythonBin, runPythonScript, runPythonCase, pythonCommand, learnerEnvironment, MEMORY_LIMIT_MESSAGE };
