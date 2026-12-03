# botdv Extensions

<img src="src/TCBScans/static/icon.png" width="96" align="right" alt="">

Repositorio de extensiones para [Paperback](https://paperback.moe).

| Extensión | Sitio |
| --- | --- |
| TCB Scans | [tcbonepiecechapters.com](https://tcbonepiecechapters.com/) |

| App | Código | URL del repositorio |
| --- | --- | --- |
| 0.8 (App Store) | `legacy/` | `https://botdv.github.io/paperback-extensions/` |
| 0.9 (beta) | `src/` | `https://botdv.github.io/paperback-extensions/0.9/` |

Las dos versiones comparten los parsers de `src/TCBScans/lib`.

## TCB Scans

- **Descubrir**: novedades (series con capítulo reciente), últimos capítulos y
  todas las series.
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

El workflow `.github/workflows/deploy.yml` compila las dos versiones y las
publica en GitHub Pages en cada push a `main` (0.8 en la raíz, 0.9 en `/0.9/`).
Para la versión 0.8: `cd legacy && pnpm install --ignore-workspace && pnpm bundle`.
