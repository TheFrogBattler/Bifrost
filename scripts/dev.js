const { spawn, spawnSync } = require('child_process');
const http = require('http');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const FRONTEND_DIR = path.join(ROOT_DIR, 'frontend');
const DEFAULT_VITE_URL = 'http://localhost:5173';

function checkHttpReady(url) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: 800 }, (res) => {
      res.resume();
      resolve(res.statusCode >= 200 && res.statusCode < 500);
    });
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.on('error', () => {
      resolve(false);
    });
  });
}

function spawnNpm(args, cwd, stdioMode = 'inherit') {
  if (process.platform === 'win32') {
    return spawn('cmd.exe', ['/d', '/s', '/c', 'npm', ...args], {
      cwd,
      stdio: stdioMode,
      windowsHide: false,
    });
  }
  return spawn('npm', args, { cwd, stdio: stdioMode });
}

function spawnElectron(devUrl) {
  const env = { ...process.env, BIFROST_DEV_URL: devUrl };
  if (process.platform === 'win32') {
    const electronExe = path.join(ROOT_DIR, 'node_modules', 'electron', 'dist', 'electron.exe');
    return spawn(electronExe, ['.'], { cwd: ROOT_DIR, stdio: 'inherit', env });
  }
  return spawn('npx', ['electron', '.'], { cwd: ROOT_DIR, stdio: 'inherit', env });
}

function killTree(child) {
  if (!child || child.killed) return;
  if (process.platform === 'win32') {
    try {
      spawnSync('taskkill', ['/pid', String(child.pid), '/f', '/t']);
    } catch {
      // Ignore cleanup errors
    }
  } else {
    child.kill('SIGTERM');
  }
}

function startViteAndWait() {
  return new Promise((resolve, reject) => {
    console.log('[dev:app] Starting Vite dev server...');
    const viteProc = spawnNpm(['run', 'dev'], FRONTEND_DIR, ['ignore', 'pipe', 'pipe']);
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        killTree(viteProc);
        reject(new Error('Timed out waiting for Vite dev server to report its local URL.'));
      }
    }, 30000);

    const handleOutput = (chunk, isErr = false) => {
      const text = chunk.toString();
      if (isErr) process.stderr.write(text);
      else process.stdout.write(text);

      // Strip ANSI escape codes before matching Vite's Local URL
      const clean = text.replace(/\x1b\[[0-9;]*m/g, '');
      const match = clean.match(/Local:\s*(https?:\/\/[^\s/]+:\d+)/i);
      if (match && !settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ viteProc, devUrl: match[1] });
      }
    };

    viteProc.stdout.on('data', (d) => handleOutput(d, false));
    viteProc.stderr.on('data', (d) => handleOutput(d, true));

    viteProc.on('exit', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(new Error(`Vite dev server exited early with code ${code}`));
      }
    });
  });
}

async function main() {
  let viteProc = null;
  let devUrl = DEFAULT_VITE_URL;

  const alreadyRunning = await checkHttpReady(DEFAULT_VITE_URL);
  if (alreadyRunning) {
    console.log(`[dev:app] Reusing existing Vite dev server at ${DEFAULT_VITE_URL}`);
  } else {
    const started = await startViteAndWait();
    viteProc = started.viteProc;
    devUrl = started.devUrl;
  }

  console.log(`[dev:app] Launching Electron (${devUrl})...`);
  const electronProc = spawnElectron(devUrl);

  const cleanup = () => {
    killTree(electronProc);
    killTree(viteProc);
  };

  process.on('SIGINT', () => {
    cleanup();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    cleanup();
    process.exit(0);
  });

  electronProc.on('exit', (code) => {
    killTree(viteProc);
    process.exit(code ?? 0);
  });
}

main().catch((err) => {
  console.error('[dev:app] Startup failed:', err);
  process.exit(1);
});
