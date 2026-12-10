/* Pyodide Web Worker — runs Python code in a separate thread */

let pyodide = null;
let isLoading = false;
// A Uint8Array over a SharedArrayBuffer, handed in by the main thread. Pyodide
// checks it while running Python; when the main-thread watchdog writes 2 (SIGINT)
// into it, a KeyboardInterrupt is raised at the next bytecode check - which is
// how a `while True:` gets stopped instead of freezing forever. Needs the page
// to be cross-origin isolated (COOP/COEP) for SharedArrayBuffer to exist.
let interruptBuffer = null;

// Interactive input(): the worker cannot show a prompt, so it asks the main
// thread and awaits the answer. No Atomics needed - the code runs under
// runPythonAsync, so input() (rewritten to `await input()`) simply awaits a JS
// promise that resolves when the page posts 'input_response' back. This is the
// same bridge the pages used on the main thread, just moved in here.
let pendingInputResolve = null;

// A cap on what one run may print. Without it `while True: print(1)` posted a
// message per line and the page re-rendered the whole growing log on every
// one, so the tab froze long before the 10-second watchdog could stop the
// loop. Past the cap nothing more is sent: one Thai notice goes out and the
// run is stopped at once - through the interrupt buffer when there is one,
// otherwise by asking the page to terminate this worker.
const MAX_OUTPUT_CHARS = 50000;
const MAX_OUTPUT_LINES = 2000;
let outputChars = 0;
let outputLines = 0;
let outputLimitHit = false;
const OUTPUT_LIMIT_MESSAGE = 'โปรแกรมพิมพ์ผลลัพธ์ออกมามากเกินไป ระบบจึงหยุดให้ (อาจมีลูปที่วนไม่รู้จบ)';

function removeFsEntry(path) {
    let stat;
    try { stat = pyodide.FS.stat(path); } catch { return; }
    if (pyodide.FS.isDir(stat.mode)) {
        for (const name of pyodide.FS.readdir(path).filter(n => n !== '.' && n !== '..')) {
            removeFsEntry(path + '/' + name);
        }
        try { pyodide.FS.rmdir(path); } catch { /* Ignore entries Pyodide cannot remove. */ }
    } else {
        try { pyodide.FS.unlink(path); } catch { /* Ignore entries Pyodide cannot remove. */ }
    }
}

function emitOutput(type, text) {
    if (outputLimitHit) return;
    const value = String(text == null ? '' : text);
    const room = MAX_OUTPUT_CHARS - outputChars;
    outputChars += value.length;
    outputLines += 1;
    if (outputChars <= MAX_OUTPUT_CHARS && outputLines <= MAX_OUTPUT_LINES) {
        self.postMessage({ type, text: value });
        return;
    }
    outputLimitHit = true;
    if (room > 0) self.postMessage({ type, text: value.slice(0, room) });
    self.postMessage({ type: 'stderr', text: OUTPUT_LIMIT_MESSAGE });
    if (interruptBuffer) interruptBuffer[0] = 2;
    else self.postMessage({ type: 'output_limit' });
}
self.requestInputFromJS = (prompt) => new Promise((resolve) => {
    pendingInputResolve = resolve;
    self.postMessage({ type: 'input_request', prompt: prompt || '' });
});

// Wrap the learner's code so that input() works and top-level await is allowed.
// input( -> await input( makes the (async) bridge callable inline, and compiling
// with PyCF_ALLOW_TOP_LEVEL_AWAIT lets that await sit at module level. The user
// code is compiled under its own filename, so a traceback's line numbers still
// match the editor.
function buildInteractiveWrapper(code, mainFileName) {
    const processed = String(code == null ? '' : code).replace(/\binput\(/g, 'await input(');
    return [
        'import asyncio, sys, builtins, ast',
        'async def custom_input(prompt=""):',
        '    return await requestInputFromJS(prompt)',
        'builtins.input = custom_input',
        'async def __user_main__():',
        '    local_vars = {}',
        '    compiled = compile(' + JSON.stringify(processed) + ', ' + JSON.stringify(mainFileName || 'main.py') + ', "exec", flags=ast.PyCF_ALLOW_TOP_LEVEL_AWAIT)',
        '    if compiled.co_flags & 0x80:',
        '        await eval(compiled, globals(), local_vars)',
        '    else:',
        '        exec(compiled, globals(), local_vars)',
        'await __user_main__()',
    ].join('\n');
}

// Keep Pyodide's JavaScript bridge out of learner imports. The input callback
// is injected only for the duration of a run; it does not expose fetch, the DOM,
// storage, or other browser APIs. An audit hook also blocks dynamic imports
// such as importlib.import_module(), and cannot be removed by learner code.
function installImportRestrictions() {
    pyodide.runPython(`
import builtins as _pyarena_builtins
import sys as _pyarena_sys
import types as _pyarena_types

def _pyarena_make_import_guard():
    blocked = (
        'js', 'pyodide', 'pyodide_js', '_pyodide_core', 'micropip',
        'urllib.request', 'http.client', 'ftplib', 'telnetlib', 'webbrowser',
        'xmlrpc.client', 'smtplib', 'imaplib', 'poplib', 'requests', 'httpx',
        'aiohttp', 'websockets',
    )
    string_type = str
    import_error = ImportError
    is_instance = isinstance
    any_match = any
    original_import = _pyarena_builtins.__import__
    def is_blocked(name):
        return is_instance(name, string_type) and any_match(name == prefix or name.startswith(prefix + '.') for prefix in blocked)
    def guard_import(name, globals=None, locals=None, fromlist=(), level=0):
        if is_blocked(name):
            raise import_error('การ import โมดูลนี้ถูกปิดไว้ในกล่องรันโค้ด')
        return original_import(name, globals, locals, fromlist, level)
    def audit_guard(event, args):
        if event != 'import' or not args:
            return
        if is_blocked(args[0]):
            raise import_error('การ import โมดูลนี้ถูกปิดไว้ในกล่องรันโค้ด')
    return guard_import, audit_guard

_pyarena_guard_import, _pyarena_audit_guard = _pyarena_make_import_guard()
_pyarena_builtins.__import__ = _pyarena_guard_import
_pyarena_sys.addaudithook(_pyarena_audit_guard)

# Pyodide's js module is special and does not always emit an import audit
# event. Replace browser bridge modules in sys.modules as a second barrier for
# dynamic importlib lookups, and make attribute access fail with a clear error.
def _pyarena_make_blocked_module(name):
    module = _pyarena_types.ModuleType(name)
    def deny_attribute(attribute):
        raise ImportError('การ import โมดูลนี้ถูกปิดไว้ในกล่องรันโค้ด')
    module.__getattr__ = deny_attribute
    return module

for _pyarena_name in ('js', 'pyodide', 'pyodide_js', '_pyodide_core'):
    _pyarena_sys.modules[_pyarena_name] = _pyarena_make_blocked_module(_pyarena_name)

del _pyarena_make_import_guard, _pyarena_make_blocked_module
del _pyarena_guard_import, _pyarena_audit_guard, _pyarena_name
del _pyarena_builtins, _pyarena_sys, _pyarena_types
`);
}

// Pyodide must fetch its own runtime files before this point. Once loaded,
// learner code can fetch only the self-hosted runtime path, not same-origin API
// routes or outside hosts, even if it finds a browser API through another route.
// The worker CSP independently blocks connections to outside hosts.
function restrictExternalFetch() {
    if (typeof self.fetch !== 'function') return;
    const nativeFetch = self.fetch.bind(self);
    self.fetch = (input, init) => {
        const target = typeof input === 'string' || input instanceof URL
            ? input
            : input?.url;
        let url;
        try { url = new URL(target, self.location.href); }
        catch { return Promise.reject(new TypeError('โหลดข้อมูลจากภายนอกไม่ได้')); }
        if (url.origin !== self.location.origin || !url.pathname.startsWith('/pyodide/')) {
            return Promise.reject(new TypeError('โหลดข้อมูลได้เฉพาะไฟล์ runtime ของ Python'));
        }
        return nativeFetch(input, init);
    };
}

self.onmessage = async function (e) {
    const { type, payload } = e.data;

    if (type === 'input_response') {
        // The page collected the learner's typed line; hand it to the awaiting
        // input() call. The main thread also restarts the run watchdog around
        // this, so typing slowly is never mistaken for an infinite loop.
        if (pendingInputResolve) {
            pendingInputResolve(e.data.value == null ? '' : String(e.data.value));
            pendingInputResolve = null;
        }
        return;
    }

    if (type === 'init') {
        if (pyodide || isLoading) return;
        isLoading = true;
        if (payload && payload.interruptBuffer) interruptBuffer = payload.interruptBuffer;
        self.postMessage({ type: 'status', status: 'loading' });
        try {
            // Self-hosted (see client/scripts/sync-pyodide.mjs). A CDN <script> cannot
            // be embedded once the page is cross-origin isolated, and self-hosting is
            // what makes SharedArrayBuffer - and thus killing an infinite loop - possible.
            importScripts('/pyodide/pyodide.js');
            pyodide = await loadPyodide({
                indexURL: '/pyodide/',
                stdout: (text) => emitOutput('stdout', text),
                stderr: (text) => emitOutput('stderr', text),
            });
            restrictExternalFetch();
            installImportRestrictions();
            if (interruptBuffer) {
                try { pyodide.setInterruptBuffer(interruptBuffer); } catch { /* no SAB: falls back to hard terminate */ }
            }
            self.postMessage({ type: 'status', status: 'ready' });
        } catch (err) {
            self.postMessage({ type: 'error', error: 'Failed to load Pyodide: ' + err.message });
        } finally {
            isLoading = false;
        }
    }

    if (type === 'run') {
        if (!pyodide) {
            self.postMessage({ type: 'error', error: 'Python runtime not loaded yet' });
            return;
        }

        const { code, files, workDir, interactive, mainFileName } = payload;
        // Clear a leftover interrupt from a previous run so this one is not
        // killed the instant it starts.
        if (interruptBuffer) interruptBuffer[0] = 0;
        pendingInputResolve = null;
        outputChars = 0;
        outputLines = 0;
        outputLimitHit = false;

        try {
            // Setup virtual filesystem — create working directory
            const wd = workDir || '/home/user';
            try { pyodide.FS.mkdirTree(wd); } catch { /* Optional filesystem operation; continue when absent. */ }

            // Remove entries deleted from the editor before syncing the latest
            // file list; otherwise MEMFS would make deleted files reappear.
            const expectedNames = new Set((files || []).map(f => f.name));
            try {
                for (const name of pyodide.FS.readdir(wd).filter(n => n !== '.' && n !== '..')) {
                    if (!expectedNames.has(name)) removeFsEntry(wd + '/' + name);
                }
            } catch { /* Optional filesystem operation; continue when absent. */ }

            // Write the latest editor files into Pyodide FS.
            if (files && files.length > 0) {
                for (const f of files) {
                    if (f.type === 'folder') {
                        try { pyodide.FS.mkdirTree(wd + '/' + f.name); } catch { /* Optional filesystem operation; continue when absent. */ }
                    } else {
                        try {
                            pyodide.FS.writeFile(wd + '/' + f.name, f.content || '');
                        } catch { /* Optional filesystem operation; continue when absent. */ }
                    }
                }
            }

            // Snapshot after syncing editor contents but before Python runs.
            let filesBefore = new Map();
            try {
                for (const name of pyodide.FS.readdir(wd).filter(n => n !== '.' && n !== '..')) {
                    const path = wd + '/' + name;
                    const stat = pyodide.FS.stat(path);
                    filesBefore.set(name, pyodide.FS.isDir(stat.mode)
                        ? { type: 'folder' }
                        : { type: 'file', content: pyodide.FS.readFile(path, { encoding: 'utf8' }) });
                }
            } catch { /* Optional filesystem operation; continue when absent. */ }

            // Change to working directory and run code. Put the cwd on sys.path
            // too, so an exercise whose main.py does `import helper` finds the
            // helper.py written alongside it.
            pyodide.runPython(`
import os, sys
os.chdir("${wd}")
if "" not in sys.path:
    sys.path.insert(0, "")
`);

            self.postMessage({ type: 'run_start' });

            if (interactive) {
                pyodide.globals.set('requestInputFromJS', self.requestInputFromJS);
                await pyodide.runPythonAsync(buildInteractiveWrapper(code, mainFileName));
            } else {
                await pyodide.runPythonAsync(code);
            }

            // Check for file changes AFTER execution
            let filesAfter = [];
            try {
                const allNames = pyodide.FS.readdir(wd).filter(n => n !== '.' && n !== '..');
                for (const name of allNames) {
                    try {
                        const stat = pyodide.FS.stat(wd + '/' + name);
                        const isDir = pyodide.FS.isDir(stat.mode);
                        if (isDir) {
                            filesAfter.push({ name, type: 'folder', content: undefined });
                        } else {
                            const content = pyodide.FS.readFile(wd + '/' + name, { encoding: 'utf8' });
                            filesAfter.push({ name, type: 'file', content });
                        }
                    } catch { /* Optional filesystem operation; continue when absent. */ }
                }
            } catch { /* Optional filesystem operation; continue when absent. */ }

            // Determine changes
            const created = filesAfter.filter(f => !filesBefore.has(f.name));
            const deleted = [...filesBefore.keys()].filter(n => !filesAfter.find(f => f.name === n));
            const modified = filesAfter.filter(f => {
                const previous = filesBefore.get(f.name);
                return previous && f.type === 'file' && previous.type === 'file' && previous.content !== f.content;
            });

            self.postMessage({
                type: 'result',
                success: true,
                fsChanges: { created, deleted, modified }
            });

        } catch (err) {
            const errMsg = err.message || String(err);
            // A KeyboardInterrupt here is the watchdog stopping a runaway loop,
            // not a mistake in the learner's logic - say so in plain Thai.
            if (errMsg.includes('KeyboardInterrupt')) {
                // The output cap already posted its own notice.
                const msg = outputLimitHit
                    ? OUTPUT_LIMIT_MESSAGE
                    : 'โค้ดรันนานเกินไป อาจมีลูปที่วนไม่รู้จบ ระบบจึงหยุดให้ — ลองตรวจเงื่อนไขที่ทำให้ลูปไม่จบ';
                if (!outputLimitHit) self.postMessage({ type: 'stderr', text: msg });
                self.postMessage({ type: 'result', success: false, error: msg, interrupted: true });
                return;
            }
            if (errMsg.includes('MemoryError')) {
                const msg = 'โปรแกรมใช้หน่วยความจำมากเกินไป (เช่น เพิ่มข้อมูลในลูปไม่รู้จบ หรือสร้างตัวเลข/ลิสต์ขนาดใหญ่มาก)';
                self.postMessage({ type: 'stderr', text: msg });
                self.postMessage({ type: 'result', success: false, error: msg });
                return;
            }
            // Extract just the Python traceback if available
            const pyErr = errMsg.includes('PythonError')
                ? errMsg.split('\n').filter(l => !l.includes('PythonError')).join('\n')
                : errMsg;
            self.postMessage({ type: 'stderr', text: pyErr });
            self.postMessage({ type: 'result', success: false, error: pyErr });
        } finally {
            // Do not leave the UI input callback in Python globals between runs.
            try { pyodide.runPython("globals().pop('requestInputFromJS', None)"); } catch { /* Runtime may be interrupted or disposed. */ }
        }
    }
};
