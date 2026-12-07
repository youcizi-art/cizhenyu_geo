#!/usr/bin/env node
/**
 * 磁帧鱼外贸 GEO 自动优化平台 — 进程生命周期管理器
 * 支持命令：start | stop | status | serve
 */
import { spawn } from 'node:child_process';
import { closeSync, existsSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { join } from 'node:path';
import {
  ROOT,
  codeStamp,
  defaultPort,
  ensureHome,
  logPath,
  pidPath,
  portPath,
  resolveNode,
} from './server/core/paths.mjs';

function readIntFile(filePath) {
  if (!existsSync(filePath)) return 0;
  const num = Number.parseInt(String(readFileSync(filePath, 'utf8')).trim(), 10);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function probeHealth(port, timeoutMs = 1200) {
  return new Promise((resolvePromise) => {
    if (!port) {
      resolvePromise(null);
      return;
    }
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: '/health',
        method: 'GET',
        timeout: timeoutMs,
        headers: { Connection: 'close' },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(raw);
            resolvePromise(parsed && parsed.ok ? parsed : null);
          } catch {
            resolvePromise(null);
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      resolvePromise(null);
    });
    req.on('error', () => resolvePromise(null));
    req.end();
  });
}

function killPidQuiet(pid) {
  if (!pid || pid <= 0) return;
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    // 进程可能已退出，忽略异常
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function getStatus() {
  ensureHome();
  const port = readIntFile(portPath()) || defaultPort();
  const pid = readIntFile(pidPath());
  const health = await probeHealth(port);
  const running = Boolean(health && health.service === 'cizhenyu-geo');
  return {
    ok: true,
    running,
    pid: running ? health.pid || pid : 0,
    port: running ? port : defaultPort(),
    url: `http://127.0.0.1:${running ? port : defaultPort()}/`,
    stamp: running ? health.stamp || '' : '',
  };
}

async function stopService() {
  ensureHome();
  const pid = readIntFile(pidPath());
  const port = readIntFile(portPath()) || defaultPort();
  const health = await probeHealth(port, 800);
  const targetPid = (health && health.pid) || pid;
  if (targetPid) {
    killPidQuiet(targetPid);
    for (let i = 0; i < 15; i += 1) {
      await sleep(150);
      const check = await probeHealth(port, 400);
      if (!check) break;
    }
  }
  if (existsSync(pidPath())) {
    try {
      unlinkSync(pidPath());
    } catch {
      // ignore
    }
  }
  return { ok: true, running: false, stoppedPid: targetPid || 0 };
}

async function startService() {
  ensureHome();
  const expectedStamp = codeStamp();
  const current = await getStatus();
  if (current.running) {
    if (current.stamp === expectedStamp) {
      return current;
    }
    // 检测到代码或静态资源已更新，自动热重启服务进程
    await stopService();
  }

  const port = defaultPort();
  const outFd = openSync(logPath(), 'a');
  const child = spawn(resolveNode(), ['--no-warnings', join(ROOT, 'server.mjs')], {
    cwd: ROOT,
    detached: true,
    stdio: ['ignore', outFd, outFd],
    windowsHide: true,
    env: {
      ...process.env,
      CIZHENYU_GEO_PORT: String(port),
    },
  });
  child.unref();
  try {
    closeSync(outFd);
  } catch {
    // ignore
  }

  if (child.pid) {
    writeFileSync(pidPath(), String(child.pid), 'utf8');
    writeFileSync(portPath(), String(port), 'utf8');
  }

  for (let i = 0; i < 30; i += 1) {
    await sleep(200);
    const status = await getStatus();
    if (status.running) {
      return status;
    }
  }
  throw new Error(`GEO 服务启动超时，请检查日志：${logPath()}`);
}

async function main() {
  const cmd = String(process.argv[2] || 'status').trim().toLowerCase();
  if (cmd === 'serve') {
    await import('./server.mjs');
    return;
  }
  if (cmd === 'start') {
    const res = await startService();
    process.stdout.write(`${JSON.stringify(res)}\n`);
    return;
  }
  if (cmd === 'stop') {
    const res = await stopService();
    process.stdout.write(`${JSON.stringify(res)}\n`);
    return;
  }
  if (cmd === 'status') {
    const res = await getStatus();
    process.stdout.write(`${JSON.stringify(res)}\n`);
    return;
  }
  throw new Error(`未知命令: ${cmd}（支持 start | stop | status | serve）`);
}

main().catch((err) => {
  process.stderr.write(`${JSON.stringify({ ok: false, error: String(err?.message || err) })}\n`);
  process.exit(1);
});
