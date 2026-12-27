// Inicia Flask con el Python del entorno virtual, o el del sistema, en cualquier plataforma.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const windows = process.platform === 'win32';
const root = fileURLToPath(new URL('..', import.meta.url));
const python = ['.venv', 'venv']
  .map(name => root + name + (windows ? '\\Scripts\\python.exe' : '/bin/python'))
  .find(existsSync) || (windows ? 'python' : 'python3');

const flask = spawn(python, ['app.py'], { cwd: root + 'backend', stdio: 'inherit' });
flask.on('error', error => {
  console.error(`No se pudo iniciar Python (${error.code}). Crea el entorno virtual como indica el README.`);
  process.exitCode = 1;
});
flask.on('exit', code => { process.exitCode = code ?? 1; });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => flask.kill(signal));
