import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const server = fileURLToPath(new URL('../src/server.js', import.meta.url));

test('con el puerto ocupado avisa y termina con código 1', async () => {
    const busy = createServer();
    await new Promise(resolve => busy.listen(0, resolve));
    const { port } = busy.address();
    try {
        const child = spawn(process.execPath, [server], { env: { ...process.env, PORT: String(port) } });
        let output = '', errors = '';
        child.stdout.on('data', data => { output += data; });
        child.stderr.on('data', data => { errors += data; });
        const code = await new Promise(resolve => child.on('close', resolve));
        expect(code).toBe(1);
        expect(errors).toContain(`el puerto ${port} ya está en uso`);
        expect(output).not.toContain('Servidor corriendo');
    } finally {
        busy.close();
    }
}, 20000);
