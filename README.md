# TCB Scans para Paperback

Extensión para [Paperback](https://paperback.moe) 0.9 que lee los capítulos de
[tcbonepiecechapters.com](https://tcbonepiecechapters.com/).

## Qué hace

- **Descubrir**: carrusel con todas las series del sitio (`/projects`).
- **Buscar**: filtra por título la lista de series (el sitio no tiene buscador).
- **Serie**: título, portada y sinopsis, y la lista de capítulos.
- **Lector**: las páginas de cada capítulo.
- Cloudflare: si el sitio pide verificación, la app abre el navegador integrado.

El HTML se analiza con un parser propio (`src/TCBScans/lib/html.ts`), sin
dependencias en tiempo de ejecución aparte de `@paperback/types`.

## Desarrollo

Requiere Node 24 o superior y pnpm.

```sh
pnpm install
pnpm test        # tests unitarios de los parsers (vitest)
pnpm typecheck
pnpm bundle      # genera bundles/
pnpm dev         # sirve el repo en local para probarlo desde la app
pnpm test:live   # suite de la toolchain contra el sitio real
```

Para probar en el iPhone: `pnpm dev`, y en Paperback añade como repositorio
`http://<ip-de-tu-ordenador>:8080` (o el puerto que indique la consola).

## Publicación

El workflow `.github/workflows/deploy.yml` publica `bundles/` en GitHub Pages en
cada push a `main`. Activa Pages en *Settings → Pages → Source: GitHub Actions* y
añade en Paperback la URL `https://<usuario>.github.io/<repo>/`.
