// Standalone CPython, only if no usable system interpreter exists. No shell, PATH change or global install.
// Digests from https://github.com/astral-sh/python-build-standalone/releases/tag/20261215
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const builds = {
  'win32-x64': ['x86_64-pc-windows-msvc', '51ce1061f62891598a63d3adefd55d4e6381ac82f2d2dbc7fe352511789831da'],
  'darwin-arm64': ['aarch64-apple-darwin', '608715a9847420a9928bdf8d2fb8138b85fdd688880a5f957c25513160597255'],
  'linux-x64': ['x86_64-unknown-linux-gnu', '482ab7e324d42b0701f9ae88a8a86e9591b84a9a89d69e91d760796474609aad'],
  'linux-arm64': ['aarch64-unknown-linux-gnu', '377068f63325422b75679c9c1b3f9a73d5630ea545b289cfe4bc6b969dfd1c20'],
};

export function pythonBuild(platform = process.platform, arch = process.arch) {
  const build = builds[platform + '-' + arch];
  if (!build) throw new Error('No bundled Python for this platform. Install Python 3.12 and retry.');
  const [target, digest] = build;
  const name = 'cpython-3.12.16+20261215-' + target + '-install_only_stripped.tar.gz';
  return { url: 'https://github.com/astral-sh/python-build-standalone/releases/download/20261215/' + name, digest };
}

export async function privatePython(folder, status, download = fetch) {
  const { url, digest } = pythonBuild();
  const destination = path.join(folder, 'python-' + digest.slice(0, 12));
  const executable = path.join('python', process.platform === 'win32' ? 'python.exe' : 'bin/python3');
  const python = path.join(destination, executable);
  if (await fs.stat(python).then(s => s.isFile(), () => false)) return python;
  await fs.mkdir(folder, { recursive: true });
  const temp = await fs.mkdtemp(path.join(folder, '.python-'));
  try {
    status?.('Downloading a private copy of Python for voice…');
    const response = await download(url, { signal: AbortSignal.timeout(180_000) });
    if (!response.ok || !response.body) throw new Error('Voice Python download failed (HTTP ' + response.status + ').');
    const archive = path.join(temp, 'runtime.tar.gz');
    const hash = createHash('sha256');
    const file = await fs.open(archive, 'wx');
    let bytes = 0;
    try {
      for await (const chunk of response.body) {
        bytes += chunk.length;
        if (bytes > 100 * 1024 * 1024) throw new Error('Unexpected voice Python archive size.');
        hash.update(chunk);
        await file.writeFile(chunk);
      }
    } finally { await file.close(); }
    if (hash.digest('hex') !== digest) throw new Error('The voice Python download failed verification. Please retry.');
    status?.('Unpacking the private voice helper…');
    const tar = process.platform === 'win32' ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : '/usr/bin/tar';
    // From inside the folder: Windows' tar cannot find a path with letters outside the computer's old alphabet (a user named Jänő).
    await promisify(execFile)(tar, ['-xzf', path.basename(archive)], { cwd: temp, windowsHide: true, timeout: 120_000 });
    await fs.access(path.join(temp, executable));
    await fs.unlink(archive);
    await fs.rename(temp, destination);
    return python;
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}
