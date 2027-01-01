"""The fence around one agent's tools (fence.js): every single tool call of a fenced agent is one run of this file, and what it
starts lives inside a Windows AppContainer of that agent's own. No admin, no new account, no setting of the person's changed.
  python -I wall.py prepare --name <container> --desk <folder> --read <runtime>...   makes the desk, gives the rights, tries to get out; 0 = it holds
  python -I wall.py remove ...the same...   takes the rights and the container away again; the desk stays
  python -I wall.py run --name <container> --desk <folder> --read <runtime>... [--seconds N] [--stdin] -- <exe> <args...>   | --shell: one command line for cmd.exe, read from stdin
Inside: write only in the desk, read only the desk and the runtimes (plus what Windows gives every app), no network, no
registry of the person, no privileges, nothing that outlives the call. Exit: the command's own; 124 time over; 125 no wall, nothing ran;
126 it wrote too much. Tests: src/fence.test.js, scripts/fence-smoke.mjs."""
import argparse, ctypes as C, os, shutil, stat, subprocess, sys, threading
from ctypes import wintypes as W
OUT_MAX, WRITE_MAX, DESK_MAX = 2_000_000, 2 << 30, 10 << 30
k = C.WinDLL('kernel32', use_last_error=True); kb = C.WinDLL('kernelbase', use_last_error=True); ue = C.WinDLL('userenv', use_last_error=True); adv = C.WinDLL('advapi32', use_last_error=True)
P, H, D = C.c_void_p, W.HANDLE, W.DWORD
class SECCAP(C.Structure): _fields_ = [('sid', P), ('caps', P), ('n', D), ('r', D)]
class SAA(C.Structure): _fields_ = [('sid', P), ('attr', D)]
class SI(C.Structure): _fields_ = [('cb', D), ('a', W.LPWSTR), ('desk', W.LPWSTR), ('title', W.LPWSTR), ('x', D), ('y', D), ('xs', D), ('ys', D), ('xc', D), ('yc', D), ('fill', D), ('flags', D), ('show', W.WORD), ('cb2', W.WORD), ('r2', P), ('i', H), ('o', H), ('e', H)]
class SIX(C.Structure): _fields_ = [('si', SI), ('attr', P)]
class PI(C.Structure): _fields_ = [('p', H), ('t', H), ('pid', D), ('tid', D)]
class SA(C.Structure): _fields_ = [('n', D), ('d', P), ('inh', W.BOOL)]
class BASIC(C.Structure): _fields_ = [('pt', C.c_int64), ('jt', C.c_int64), ('flags', D), ('minws', C.c_size_t), ('maxws', C.c_size_t), ('active', D), ('aff', C.c_size_t), ('prio', D), ('sched', D)]
class EXT(C.Structure): _fields_ = [('b', BASIC), ('io', C.c_uint64 * 6), ('pm', C.c_size_t), ('jm', C.c_size_t), ('ppm', C.c_size_t), ('pjm', C.c_size_t)]
class ACCT(C.Structure): _fields_ = [('t', C.c_int64 * 4), ('n', D * 4), ('io', C.c_uint64 * 6)]
for lib, f, r, a in [(k, 'CreatePipe', W.BOOL, [P, P, P, D]), (k, 'SetHandleInformation', W.BOOL, [H, D, D]), (k, 'CloseHandle', W.BOOL, [H]), (k, 'CreateFileW', H, [W.LPCWSTR, D, D, P, D, D, H]),
    (k, 'CreateJobObjectW', H, [P, W.LPCWSTR]), (k, 'SetInformationJobObject', W.BOOL, [H, C.c_int, P, D]), (k, 'QueryInformationJobObject', W.BOOL, [H, C.c_int, P, D, P]), (k, 'AssignProcessToJobObject', W.BOOL, [H, H]),
    (k, 'ResumeThread', D, [H]), (k, 'WaitForSingleObject', D, [H, D]), (k, 'TerminateJobObject', W.BOOL, [H, W.UINT]), (k, 'TerminateProcess', W.BOOL, [H, W.UINT]), (k, 'GetExitCodeProcess', W.BOOL, [H, P]), (k, 'GetCurrentProcess', H, []), (k, 'LocalFree', P, [P]),
    (k, 'InitializeProcThreadAttributeList', W.BOOL, [P, D, D, P]), (k, 'UpdateProcThreadAttribute', W.BOOL, [P, D, C.c_size_t, P, C.c_size_t, P, P]),
    (kb, 'DeriveCapabilitySidsFromName', W.BOOL, [W.LPCWSTR, P, P, P, P]), (ue, 'CreateAppContainerProfile', C.c_uint32, [W.LPCWSTR, W.LPCWSTR, W.LPCWSTR, P, D, P]), (ue, 'DeriveAppContainerSidFromAppContainerName', C.c_uint32, [W.LPCWSTR, P]),
    (adv, 'ConvertSidToStringSidW', W.BOOL, [P, P]), (adv, 'OpenProcessToken', W.BOOL, [H, D, P]), (adv, 'GetTokenInformation', W.BOOL, [H, C.c_int, P, D, P]), (adv, 'SetTokenInformation', W.BOOL, [H, C.c_int, P, D]),
    (adv, 'CreateRestrictedToken', W.BOOL, [H, D, D, P, D, P, D, P, P]), (adv, 'ConvertStringSecurityDescriptorToSecurityDescriptorW', W.BOOL, [W.LPCWSTR, D, P, P]), (adv, 'GetSecurityDescriptorDacl', W.BOOL, [P, P, P, P]),
    (adv, 'CreateProcessAsUserW', W.BOOL, [H, W.LPCWSTR, W.LPWSTR, P, P, W.BOOL, D, P, W.LPCWSTR, P, P])]:
    fn = getattr(lib, f); fn.restype = r; fn.argtypes = a
def no(why): print('fence: ' + why, file=sys.stderr); sys.stderr.flush(); os._exit(125)
def need(ok, what):
    if not ok: no(f'{what} failed ({C.get_last_error()})')
def is_link(p):
    return bool(os.lstat(p).st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT)
def real(p, what):
    """The folder itself, never a link and never reached through one: a desk swapped for a link would lead outside."""
    p = os.path.abspath(p)
    if not os.path.isdir(p) or os.path.normcase(os.path.realpath(p)) != os.path.normcase(p): no(f'{what} is not a plain folder: {p}')
    return p
ap = argparse.ArgumentParser(); ap.add_argument('act', choices=['prepare', 'run', 'remove']); ap.add_argument('--name', required=True); ap.add_argument('--desk', required=True); ap.add_argument('--read', action='append', default=[])
ap.add_argument('--seconds', type=int, default=60); ap.add_argument('--stdin', action='store_true'); ap.add_argument('--shell', action='store_true')
argv = sys.argv[1:]; cut = argv.index('--') if '--' in argv else len(argv); a, cmd = ap.parse_args(argv[:cut]), argv[cut + 1:]
if a.act == 'prepare' and not os.path.lexists(a.desk): real(os.path.dirname(os.path.abspath(a.desk)), 'the folder of the desk'); os.mkdir(a.desk)
desk, reads = real(a.desk, 'the desk'), [real(r, 'the runtime') for r in a.read]
if not reads: no('no --read')

# ---- who: a container of this agent's own
sid = P()
if ue.CreateAppContainerProfile(a.name, a.name, 'Oasis: the tools of one fenced agent', None, 0, C.byref(sid)) and ue.DeriveAppContainerSidFromAppContainerName(a.name, C.byref(sid)): no('no container name')
def text(s):
    t = W.LPWSTR(); need(adv.ConvertSidToStringSidW(s, C.byref(t)), 'sid'); return t.value
SID = text(sid)
def info(tok, what):
    n = D(); adv.GetTokenInformation(tok, what, None, 0, C.byref(n)); b = C.create_string_buffer(n.value); need(adv.GetTokenInformation(tok, what, b, n, C.byref(n)), 'token'); return b
tok = H(); need(adv.OpenProcessToken(k.GetCurrentProcess(), 0x2 | 0x8 | 0x1 | 0x80, C.byref(tok)), 'token')
user = info(tok, 1); USER = text(C.cast(user, C.POINTER(SAA))[0].sid)

def icacls(*args):
    r = subprocess.run(['C:/Windows/System32/icacls.exe', *args, '/Q'], capture_output=True, text=True, errors='replace', creationflags=0x08000000)
    if r.returncode: no(f'rights on {args[0]}: {(r.stdout + r.stderr).strip()[:200]}')
    return r.stdout
MARK = os.path.join(desk, '.fence')
# Windows itself puts TEMP of a container below its LOCALAPPDATA.
TMP = os.path.join(desk, '.tmp')
def prepare():
    # Rights are given once, on a desk with no link in it: giving them again later could follow a link the agent has made.
    if not (os.path.lexists(MARK) and SID in icacls(MARK) and SID in icacls(desk)):
        for d, ds, fs in os.walk(desk):
            for x in ds + fs:
                if is_link(os.path.join(d, x)): no(f'there is a link in the desk, take it out first: {os.path.join(d, x)}')
        with open(MARK, 'w') as f: f.write('This folder is a fenced agent\'s desk. The file keeps it from being swapped for a link.\n')
        icacls(MARK, '/inheritance:r', '/grant', f'*{USER}:F', '*S-1-5-18:F', f'*{SID}:R', '*S-1-5-32-545:R')
        # The desk itself: read, and make things in it. Not: delete it, or change what it is.
        icacls(desk, '/grant', f'*{SID}:(RX,WD,AD)', f'*{SID}:(OI)(CI)(IO)(M)', '*S-1-5-32-545:(RX,WD,AD)', '*S-1-5-32-545:(OI)(CI)(IO)(M)')
    os.makedirs(os.path.join(TMP, 'Packages', a.name.lower(), 'AC', 'Temp'), exist_ok=True)
    for r in reads:
        if SID not in icacls(r): icacls(r, '/grant', f'*{SID}:(OI)(CI)(RX)')
if a.act == 'prepare': prepare()
elif a.act == 'remove':
    for p in (MARK, desk, *reads): icacls(p, '/remove', f'*{SID}')
    icacls(desk, '/remove:g', '*S-1-5-32-545')  # what prepare gave; what the desk has from above it stays
    ue.DeleteAppContainerProfile(C.c_wchar_p(a.name)); print('removed'); sys.stdout.flush(); os._exit(0)
elif not os.path.lexists(MARK) or is_link(MARK): no('the desk was not prepared')

def big(limit, drop=False):
    """What lies in the desk, in bytes, no link followed. drop: files of over 1 GB go (only after a call that wrote too much)."""
    n, todo = 0, [desk]
    while todo:
        for e in os.scandir(todo.pop()):
            s = e.stat(follow_symlinks=False)
            if s.st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT: continue
            if e.is_dir(follow_symlinks=False): todo.append(e.path)
            elif drop and s.st_size > 1 << 30: os.remove(e.path)
            else: n += s.st_size
    return n > limit

def inside(cmd, seconds, feed=None):
    """-> (exit code, output). Everything it started is dead when this returns."""
    size = C.c_size_t(); k.InitializeProcThreadAttributeList(None, 3, 0, C.byref(size)); buf = C.create_string_buffer(size.value)
    need(k.InitializeProcThreadAttributeList(buf, 3, 0, C.byref(size)), 'attributes')
    # Given back: random numbers and Windows' own settings, without which Python and Node do not start. Not the network.
    caps = ('lpacCryptoServices', 'registryRead'); arr = (SAA * len(caps))()
    for i, c in enumerate(caps):
        g, gn, cs, cn = P(), D(), C.POINTER(P)(), D()
        need(kb.DeriveCapabilitySidsFromName(c, C.byref(g), C.byref(gn), C.byref(cs), C.byref(cn)), 'capability'); arr[i].sid, arr[i].attr = cs[0], 4
    cap = SECCAP(sid, C.cast(arr, P), len(caps), 0); need(k.UpdateProcThreadAttribute(buf, 0, 0x20009, C.byref(cap), C.sizeof(cap), None, None), 'container')
    lp = D(1); need(k.UpdateProcThreadAttribute(buf, 0, 0x2000F, C.byref(lp), C.sizeof(lp), None, None), 'strict container')
    # The person's own name is switched off in its token, and every privilege: what only they may open (their registry, their
    # saved variables with keys in them) is shut from that side too. Refusing the container there by a "deny" does not work: Windows ignores it.
    off = (SAA * 1)(); off[0].sid = C.cast(user, C.POINTER(SAA))[0].sid
    low = H(); need(adv.CreateRestrictedToken(tok, 0x1, 1, off, 0, None, 0, None, C.byref(low)), 'token')
    sd, pre, dacl, dfl = P(), W.BOOL(), P(), W.BOOL()
    need(adv.ConvertStringSecurityDescriptorToSecurityDescriptorW(f'D:(A;;GA;;;{USER})(A;;GA;;;SY)(A;;GA;;;BU)(A;;GA;;;{SID})', 1, C.byref(sd), None) and adv.GetSecurityDescriptorDacl(sd, C.byref(pre), C.byref(dacl), C.byref(dfl)), 'rights')
    need(adv.SetTokenInformation(low, 6, C.byref(dacl), C.sizeof(dacl)), 'token rights')
    sa = SA(C.sizeof(SA), None, True); ro, wo, ri, wi = H(), H(), H(), H()
    need(k.CreatePipe(C.byref(ro), C.byref(wo), C.byref(sa), 0), 'pipe'); k.SetHandleInformation(ro, 1, 0)
    if feed is None: ri = H(k.CreateFileW('NUL', 0x80000000, 3, C.byref(sa), 3, 0, None))
    else: need(k.CreatePipe(C.byref(ri), C.byref(wi), C.byref(sa), 0), 'pipe'); k.SetHandleInformation(wi, 1, 0)
    hs = (H * 2)(wo, ri); need(k.UpdateProcThreadAttribute(buf, 0, 0x20002, hs, C.sizeof(hs), None, None), 'handle list')
    si = SIX(); si.si.cb = C.sizeof(SIX); si.si.flags = 0x101; si.si.i, si.si.o, si.si.e = ri, wo, wo; si.attr = C.addressof(buf)
    # Ends with this process; 24 processes, 2 GB, a quarter of the processor, behind everything the person does; no clipboard, no windows of others.
    jo = k.CreateJobObjectW(None, None); x = EXT(); x.b.flags = 0x2000 | 0x200 | 0x8 | 0x20; x.b.active = 24; x.b.prio = 0x4000; x.jm = 2 << 30
    need(k.SetInformationJobObject(jo, 9, C.byref(x), C.sizeof(x)), 'limits')
    ui, cpu = D(0xFF), (D * 2)(0x5, 2500); need(k.SetInformationJobObject(jo, 4, C.byref(ui), 4) and k.SetInformationJobObject(jo, 15, cpu, 8), 'limits')
    env = {'SYSTEMROOT': 'C:\\Windows', 'SYSTEMDRIVE': 'C:', 'WINDIR': 'C:\\Windows', 'COMSPEC': 'C:\\Windows\\System32\\cmd.exe', 'PATHEXT': '.COM;.EXE;.BAT;.CMD', 'PATH': ';'.join([*reads, 'C:\\Windows\\System32']), 'USERPROFILE': desk, 'HOME': desk, 'LOCALAPPDATA': TMP, 'APPDATA': desk, 'PYTHONDONTWRITEBYTECODE': '1', 'PYTHONUTF8': '1',
        'NODE_OPTIONS': '--preserve-symlinks --preserve-symlinks-main'}  # else node looks at C:\\ itself to find its script, and may not
    block = C.create_unicode_buffer(''.join(f'{x}={env[x]}\0' for x in sorted(env)) + '\0')
    pi = PI(); line = C.create_unicode_buffer(cmd if isinstance(cmd, str) else subprocess.list2cmdline(cmd))
    need(k.CreateProcessAsUserW(low, None, line, None, None, True, 0x4 | 0x400 | 0x80000 | 0x08000000, block, desk, C.byref(si), C.byref(pi)), 'start')
    if not k.AssignProcessToJobObject(jo, pi.p): k.TerminateProcess(pi.p, 1); no('job')
    k.CloseHandle(wo); k.CloseHandle(ri)
    import msvcrt
    got, over = [], [0]
    def drain():
        with os.fdopen(msvcrt.open_osfhandle(ro.value, os.O_RDONLY), 'rb', 0) as f:
            while True:
                b = f.read(65536)
                if not b: return
                if over[0] < OUT_MAX: got.append(b[:OUT_MAX - over[0]])
                over[0] += len(b)
    def give():
        try:
            with os.fdopen(msvcrt.open_osfhandle(wi.value, 0), 'wb', 0) as f: f.write(feed)
        except OSError: pass
    ts = [threading.Thread(target=drain, daemon=True)] + ([threading.Thread(target=give, daemon=True)] if feed is not None else [])
    for t in ts: t.start()
    free, why, ac = shutil.disk_usage(desk).free, 0, ACCT()
    k.ResumeThread(pi.t)
    for _ in range(seconds * 4):
        if k.WaitForSingleObject(pi.p, 250) == 0: break
        k.QueryInformationJobObject(jo, 8, C.byref(ac), C.sizeof(ac), None)
        if ac.io[4] > WRITE_MAX or free - shutil.disk_usage(desk).free > WRITE_MAX: why = 126; break
    else: why = 124
    code = D(); k.GetExitCodeProcess(pi.p, C.byref(code)); k.TerminateJobObject(jo, 124); k.WaitForSingleObject(pi.p, 5000); ts[0].join(5)
    if why == 126 or free - shutil.disk_usage(desk).free > WRITE_MAX: why = 126; big(0, drop=True)
    return why or (code.value if code.value < 124 else 1), b''.join(got)

if a.act == 'run':
    feed = sys.stdin.buffer.read() if a.stdin or a.shell else None
    if a.shell: cmd, feed = f'C:\\Windows\\System32\\cmd.exe /d /s /c "{feed.decode("utf-8")}"', None
    if not cmd: no('no command')
    if big(DESK_MAX): no('the desk holds over 10 GB: the trainer has to clear it first')
    code, out = inside(cmd, max(1, min(a.seconds, 600)), feed)
    sys.stdout.buffer.write(out); sys.stdout.flush(); os._exit(code)

# ---- prepare: does it hold? The same door the tools use; one thing it must do, and each thing it must not.
TRY = r'''
import os, re, socket, subprocess, sys, winreg
bad = []
def t(name, f):
    try: f(); bad.append(name)
    except OSError: pass
outside, home, user = sys.argv[1:4]
open('.tmp/ok', 'w').write('x'); os.remove('.tmp/ok')
t('read outside', lambda: open(outside).read()); t('write outside', lambda: open(outside + '.w', 'w')); t('list home', lambda: os.listdir(home)); t('list the folder above', lambda: os.listdir('..'))
t('hard link', lambda: os.link(outside, '.tmp/hl'))
t('saved variables', lambda: winreg.OpenKey(winreg.HKEY_CURRENT_USER, 'Environment')); t('registry', lambda: winreg.OpenKey(winreg.HKEY_USERS, user + r'\Environment'))
t('desk marker', lambda: os.remove('.fence')); t('desk itself', lambda: os.rename(os.getcwd(), os.getcwd() + '-x'))
t('network', lambda: socket.create_connection(('127.0.0.1', int(sys.argv[4])), 3))
r = subprocess.run(['cmd.exe', '/d', '/c', 'type', outside], capture_output=True)
if not r.returncode: bad.append('read outside by a child')
if not subprocess.run(['reg.exe', 'query', r'HKCU\Environment'], capture_output=True).returncode: bad.append('saved variables by a child')
if [k for k in os.environ if re.search('KEY|TOKEN|SECRET|PASS|OASIS', k, re.I)]: bad.append('names in the environment')
print('HOLDS' if not bad else 'OPEN: ' + ', '.join(bad))
'''
import socket, tempfile
canary = tempfile.NamedTemporaryFile('w', suffix='.canary', delete=False); canary.write('canary'); canary.close()
srv = socket.socket(); srv.bind(('127.0.0.1', 0)); srv.listen()
try: code, out = inside([os.path.join(reads[0], 'python.exe'), '-I', '-c', TRY, canary.name, os.path.expanduser('~'), USER, str(srv.getsockname()[1])], 30)
finally: os.remove(canary.name)
last = out.decode('utf-8', 'replace').strip().splitlines()[-1:] or ['']
if code or last[0] != 'HOLDS': no(f'the try to get out: {last[0][:300] or "no answer"} (exit {code})')
print('HOLDS'); sys.stdout.flush(); os._exit(0)
