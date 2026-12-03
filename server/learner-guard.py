# server/learner-guard.py
#
# Starts every learner program (server/pythonRunner.js runs
# `python learner-guard.py <the learner's file>`). It closes the network and
# the ability to start other programs, then runs the learner's file as
# __main__, so the program behaves as if Python had been given that file
# directly: same sys.argv[0], same sys.path[0], same traceback.
#
# Why: a submission could open a connection to the database port before
# printing its answer (docs/bug-reports/2026-11-29-bug-hunt.md, C1). Its
# secrets were already out of reach, but the server could still be used to
# call out, or to probe the machines next to it on the KKU network.
#
# Two layers:
#   1. Linux (the Docker image): a seccomp filter. The kernel refuses socket(),
#      execve() and friends for the rest of the process's life. Nothing the
#      program does in Python - not even writing to its own memory - can lift
#      it. If the filter cannot be installed the program does not run at all:
#      refusing to grade beats grading with the network open.
#   2. Every platform: an audit hook that turns the same calls into a readable
#      error before they reach the kernel. On Windows (local development) it
#      is the only layer, and Python's documentation is clear that audit hooks
#      are not a security boundary - the kernel filter is.
#
# No learner problem needs a socket or a subprocess: every gradable solution
# passes `npm run test:grader` with both layers on.
import os
import sys

BLOCKED_MESSAGE = 'โปรแกรมของผู้เรียนใช้เครือข่ายหรือเรียกโปรแกรมอื่นไม่ได้'

# ---------------------------------------------------------------- seccomp
# Syscall numbers per architecture. Only what a learner's program never needs.
_SYSCALLS = {
    # AUDIT_ARCH, socket, execve, execveat, ptrace, process_vm_writev,
    # io_uring_setup, tkill, kill, tgkill
    'x86_64': dict(arch=0xC000003E, deny=(41, 59, 322, 101, 311, 425, 200), kill=62, tgkill=234),
    'aarch64': dict(arch=0xC00000B7, deny=(198, 221, 281, 117, 271, 425, 130), kill=129, tgkill=131),
}

_BPF_LD_W_ABS = 0x20
_BPF_JEQ_K = 0x15
_BPF_JGE_K = 0x35
_BPF_RET_K = 0x06
_RET_ALLOW = 0x7FFF0000
_RET_KILL_PROCESS = 0x80000000
_RET_EPERM = 0x00050000 | 1
_OFF_NR, _OFF_ARCH, _OFF_ARG0 = 0, 4, 16


def _filter_program(machine, pid):
    """The BPF program as (code, jt, jf, k) tuples, jumps already resolved."""
    spec = _SYSCALLS[machine]
    # Each entry: (code, jump-if-true label or 0, jump-if-false label or 0, k).
    # Labels are resolved to relative offsets below.
    program = [
        (_BPF_LD_W_ABS, 0, 0, _OFF_ARCH),
        # A syscall made under another ABI (int 0x80 on x86_64) has different
        # numbers; nothing legitimate does that.
        (_BPF_JEQ_K, 0, 'kill_process', spec['arch']),
        (_BPF_LD_W_ABS, 0, 0, _OFF_NR),
        # x32 ABI numbers carry bit 30.
        (_BPF_JGE_K, 'deny', 0, 0x40000000),
    ]
    for number in spec['deny']:
        program.append((_BPF_JEQ_K, 'deny', 0, number))
    # Signals: only to itself. Other learners' programs run as the same user.
    program += [
        (_BPF_JEQ_K, 'own_pid_only', 0, spec['kill']),
        (_BPF_JEQ_K, 'own_pid_only', 0, spec['tgkill']),
        (_BPF_RET_K, 0, 0, _RET_ALLOW),
        ('own_pid_only',),
        (_BPF_LD_W_ABS, 0, 0, _OFF_ARG0),
        (_BPF_JEQ_K, 'allow', 'deny', pid),
        ('allow',),
        (_BPF_RET_K, 0, 0, _RET_ALLOW),
        ('deny',),
        (_BPF_RET_K, 0, 0, _RET_EPERM),
        ('kill_process',),
        (_BPF_RET_K, 0, 0, _RET_KILL_PROCESS),
    ]
    labels, instructions = {}, []
    for entry in program:
        if len(entry) == 1:
            labels[entry[0]] = len(instructions)
        else:
            instructions.append(entry)
    resolved = []
    for index, (code, jt, jf, k) in enumerate(instructions):
        offset = lambda target: 0 if target == 0 else labels[target] - (index + 1)
        resolved.append((code, offset(jt), offset(jf), k))
    return resolved


def _install_seccomp():
    machine = os.uname().machine
    if machine not in _SYSCALLS:
        raise OSError(f'no seccomp filter for {machine}')
    import ctypes

    class SockFilter(ctypes.Structure):
        _fields_ = [('code', ctypes.c_ushort), ('jt', ctypes.c_ubyte), ('jf', ctypes.c_ubyte), ('k', ctypes.c_uint)]

    class SockFprog(ctypes.Structure):
        _fields_ = [('len', ctypes.c_ushort), ('filter', ctypes.POINTER(SockFilter))]

    instructions = _filter_program(machine, os.getpid())
    table = (SockFilter * len(instructions))(*[SockFilter(*i) for i in instructions])
    prog = SockFprog(len(instructions), ctypes.cast(table, ctypes.POINTER(SockFilter)))
    libc = ctypes.CDLL(None, use_errno=True)
    prctl = libc.prctl
    prctl.argtypes = [ctypes.c_int, ctypes.c_ulong, ctypes.c_ulong, ctypes.c_ulong, ctypes.c_ulong]
    PR_SET_NO_NEW_PRIVS, PR_SET_SECCOMP, SECCOMP_MODE_FILTER = 38, 22, 2
    if prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0) != 0:
        raise OSError(ctypes.get_errno(), 'PR_SET_NO_NEW_PRIVS failed')
    if prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, ctypes.addressof(prog), 0, 0) != 0:
        raise OSError(ctypes.get_errno(), 'PR_SET_SECCOMP failed')


# ------------------------------------------------------------- audit hook
# Calls are refused, imports are not: `subprocess`, `socket` and `ctypes` are
# imported at module level by the standard library and by numpy/pandas/
# matplotlib, and refusing the import broke them (seen 2026-12-03 when
# `import subprocess` failed on Linux).
_NETWORK_EVENTS = frozenset({
    'socket.__new__', 'socket.connect', 'socket.bind', 'socket.sendto', 'socket.sendmsg',
    'socket.getaddrinfo', 'socket.gethostbyname', 'socket.gethostbyaddr', 'socket.getnameinfo',
    'socket.sethostname',
})
_PROCESS_EVENTS = frozenset({
    'subprocess.Popen', 'os.system', 'os.exec', 'os.posix_spawn', 'os.spawn', 'os.startfile',
    'os.fork', 'os.forkpty', 'os.kill', 'os.killpg', '_winapi.CreateProcess',
})
# The hook does not try to protect itself (refusing writes to __defaults__
# broke namedtuple, and with it logging and asyncio, 2026-12-03). It does not
# have to: on Linux the kernel filter holds whatever the program does to it.
_LOOPBACK = frozenset({'127.0.0.1', '::1'})


def _stdlib_codes():
    """Code objects of the two standard-library paths that must keep working.

    socket.socketpair(): asyncio makes one for its event loop. On Linux it is a
    native pair of connected sockets; on Windows it is a listener on 127.0.0.1
    and a connection to it. Either way it reaches nothing outside the process.
    platform._syscmd_ver(): on Windows, platform.uname() runs `cmd /c ver`, and
    pandas calls platform.uname() when it is imported.
    Without these, every asyncio and pandas lesson failed (9 solutions,
    `npm run test:grader`, 2026-12-03).
    """
    import platform
    import socket
    socket_codes = frozenset(c for c in [getattr(socket.socketpair, '__code__', None)] if c)
    process_codes = frozenset(c for c in [getattr(getattr(platform, '_syscmd_ver', None), '__code__', None)] if c)
    return socket_codes, process_codes


_SOCKETPAIR_CODES, _PLATFORM_CODES = _stdlib_codes()


def _called_from(codes, getframe):
    frame = getframe(1)
    depth = 0
    while frame is not None and depth < 30:
        if frame.f_code in codes:
            return True
        frame = frame.f_back
        depth += 1
    return False


# Everything the hook uses is bound as a default, so rebinding a global or a
# builtin from the learner's program does not change what it does.
def _audit(event, args, _network=_NETWORK_EVENTS, _process=_PROCESS_EVENTS,
           _message=BLOCKED_MESSAGE, _denied=PermissionError,
           _pair=_SOCKETPAIR_CODES, _platform=_PLATFORM_CODES, _loopback=_LOOPBACK,
           _called_from=_called_from, _getframe=sys._getframe, _tuple=tuple, _isinstance=isinstance):
    if event in _network:
        if event in ('socket.__new__', 'socket.bind', 'socket.connect') and _called_from(_pair, _getframe):
            address = args[1] if event != 'socket.__new__' else None
            if address is None or (_isinstance(address, _tuple) and address[0] in _loopback):
                return
        raise _denied(_message)
    if event in _process:
        if event in ('subprocess.Popen', '_winapi.CreateProcess') and _called_from(_platform, _getframe):
            return
        raise _denied(_message)


# ------------------------------------------------------------------- run
def _run(path, _guard_file=os.path.abspath(__file__)):
    import builtins
    import types

    with open(path, 'rb') as source_file:
        source = source_file.read()
    sys.argv = [path]
    sys.path[0] = os.path.dirname(os.path.abspath(path))
    main = types.ModuleType('__main__')
    main.__file__ = path
    main.__builtins__ = builtins
    main.__cached__ = None
    sys.modules['__main__'] = main
    try:
        exec(compile(source, path, 'exec'), main.__dict__)
    except SystemExit:
        raise
    except BaseException as error:
        # Drop the frames of this file so the traceback starts at the
        # learner's code, the way it would have without the guard.
        tb = error.__traceback__
        while tb is not None and os.path.abspath(tb.tb_frame.f_code.co_filename) == _guard_file:
            tb = tb.tb_next
        # The hook prints error.__traceback__, not the tb argument.
        error.__traceback__ = tb
        sys.__excepthook__(type(error), error, tb)
        raise SystemExit(1)


def main():
    if len(sys.argv) != 2:
        sys.stderr.write('usage: learner-guard.py <program.py>\n')
        raise SystemExit(2)
    path = sys.argv[1]
    if sys.platform.startswith('linux'):
        try:
            _install_seccomp()
        except Exception as error:
            sys.stderr.write(f'learner-guard: the network filter could not be installed ({error}); not running.\n')
            raise SystemExit(70)
    sys.addaudithook(_audit)
    _run(path)


if __name__ == '__main__':
    main()
