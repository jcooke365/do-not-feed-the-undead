// Runs the Socket.IO server (port 3000) and the Vite dev client (port 5173) together.
import { spawn } from 'node:child_process';
const run = (cmd, args) => spawn(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' });
const procs = [run('npx', ['tsx', 'watch', 'server/index.ts']), run('npx', ['vite'])];
const stop = () => { procs.forEach((p) => p.kill()); process.exit(); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);
