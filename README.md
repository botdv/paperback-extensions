# botdv Extensions

Repositorio de extensiones para [Paperback](https://paperback.moe).

| Extensión | Sitio |
| --- | --- |
| TCB Scans | [tcbonepiecechapters.com](https://tcbonepiecechapters.com/) |
| MANGA Plus (solo 0.8) | [mangaplus.shueisha.co.jp](https://mangaplus.shueisha.co.jp/) |

| App | Código | URL del repositorio |
| --- | --- | --- |
| 0.8 (App Store) | `legacy/` | `https://botdv.github.io/paperback-extensions/` |
| 0.9 (beta) | `src/` | `https://botdv.github.io/paperback-extensions/0.9/` |

Las dos versiones comparten los parsers de `src/TCBScans/lib`. MANGA Plus de
momento solo tiene versión 0.8 (`legacy/src/MangaPlus`), con su lógica en
`src/MangaPlus/lib`. `src/shared` tiene utilidades comunes (caché).

## TCB Scans

- **Descubrir**: novedades (series con capítulo reciente), últimos capítulos y
  todas las series.
- **Buscar**: filtra por título la lista de series (el sitio no tiene buscador).
- **Serie**: título, portada y sinopsis, y la lista de capítulos.
- **Lector**: las páginas de cada capítulo.
- Cloudflare: si el sitio pide verificación, la app abre el navegador integrado.
- **Fechas**: cada capítulo lleva su fecha si la lista o la portada la muestran.
- **Ajustes (0.8)**: mostrar u ocultar secciones de Descubrir y vaciar la caché.
  La portada y el listado se guardan 10 minutos y se reutilizan si el sitio falla.

## MANGA Plus

Catálogo oficial y gratuito de Shueisha. Usa la API web (protobuf), con un
decodificador propio (`src/MangaPlus/lib/protobuf.ts`), y descifra las páginas
(XOR) en el interceptor. Los tests usan respuestas reales de la API tomadas de
[luevano/mangoplus](https://github.com/luevano/mangoplus) (MIT).

- **Descubrir**: banners destacados, últimos capítulos, más populares, en
  tendencia, listas de la portada web, completadas y todas las series, en el
  idioma elegido (español por defecto). Cada sección se carga por separado: si
  una falla, el resto se muestra igual.
- **Buscar**: por título o autor.
- **Capítulos**: los que la web deja leer gratis (los primeros y los últimos).
- **Ajustes**: idioma, calidad de imagen y vaciar la caché.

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
