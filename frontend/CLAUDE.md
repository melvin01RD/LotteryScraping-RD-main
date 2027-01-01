# Frontend — Express (puerto 3000)

Node.js 24, módulos ES. En Vercel, Express también sirve los archivos estáticos.

| Archivo | Responsabilidad |
|---|---|
| `src/server.js` | Cabeceras de seguridad, estáticos, proxy a Flask y 404 |
| `src/scrapper.js` | Consultas a `Flask /search` de cuatro rutas antiguas. Ya no hace scraping |
| `src/contact.js` | `POST /api/contact` con Resend; límite en memoria como respaldo del firewall de Vercel (ver README) |
| `public/app.js` | Inicio: tarjetas, fechas, estadísticas, consulta y tema |
| `public/js/mi-loto-core.js`, `mi-loto-ai.js` | Lógica pura e interfaz de Mi Loto AI |
| `public/js/mi-loto-theory.js` | Lógica pura de las teorías: uniformidad, jugadas y prueba histórica |
| `public/theme-init.js` | Tema guardado, antes de pintar |

## Puntos a tener en cuenta

- **CSP:** no se permiten scripts inline ni atributos `on*`. Un recurso externo nuevo exige cambiar la CSP
  de `server.js`.
- **CDN:** Bootstrap y Font Awesome llevan `integrity` y `crossorigin`. Al cambiar de versión hay que
  actualizar los hashes en todas las páginas y la ruta en la CSP; `tests/security.test.js` lo comprueba.
- Toda llamada a Flask usa timeout. Las rutas antiguas están en la tabla `legacyRoutes`.
- Las rutas `/api/*` inexistentes devuelven 404 en JSON; el resto, `pageNotFound.html` con código 404.
- El navegador nunca llama a Flask directamente.
- Las tarjetas de la portada están en `index.html`; cada fila `data-draw-id` es un sorteo y `app.js` la rellena.
- La tarjeta de Loto usa los datos de Mi Loto AI, no el ID 19, que sigue sin confirmar ni mapear.
- La marca visible es **TuNumeroLoteriaRD**.

## Tests

`npm test` (Jest), `npm run test:contact`, `node --test tests/rollover.mjs` y `npx playwright test`, que
levanta Express solo. `historical-real.spec.js` necesita datos reales y no corre en CI.
