import { readdirSync, readFileSync } from 'node:fs';
import supertest from 'supertest';
import { app } from '../src/server.js';

const SITE = 'https://tunumeroloteriard.vercel.app';
const request = supertest(app);
const publicDir = new URL('../public/', import.meta.url);
const read = name => readFileSync(new URL(name, publicDir), 'utf8');
const pages = readdirSync(publicDir, { recursive: true }).map(name => String(name).replaceAll('\\', '/'))
    .filter(name => name.endsWith('.html'));

async function brokenLinks(links, base) {
    const broken = [];
    for (const link of new Set(links)) {
        const url = new URL(link, base);
        if (url.origin !== SITE) continue;
        const res = await request.get(url.pathname);
        const id = decodeURIComponent(url.hash.slice(1));
        if (res.status !== 200 || (id && !res.text.includes(`id="${id}"`))) broken.push(link);
    }
    return broken;
}

test.each(pages)('%s no tiene enlaces internos rotos', async name => {
    // href="#" son controles de menú que maneja JavaScript.
    const links = [...read(name).matchAll(/\s(?:href|src|content)="([^"]+)"/g)].map(match => match[1])
        .filter(link => link !== '#' && (/^(https?:|\.{0,2}\/|#)/.test(link) || /^[\w./-]+\.\w+(#.*)?$/.test(link)));
    expect(links.length).toBeGreaterThan(0);
    expect(await brokenLinks(links, `${SITE}/${name}`)).toEqual([]);
});

test('todas las páginas del sitemap existen', async () => {
    const links = [...read('sitemap.xml').matchAll(/<loc>([^<]+)</g)].map(match => match[1]);
    expect(links).toHaveLength(6);
    expect(await brokenLinks(links, SITE)).toEqual([]);
});
