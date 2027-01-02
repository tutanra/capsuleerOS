# capsuleerOS

Companion de escritorio para [EVE Online](https://www.eveonline.com/). Una ventana para mirar tus personajes sin abrir el cliente: dónde están, qué entrenan, qué tienen, qué venden y cómo van las colonias.

La interfaz está en español. Los datos se leen en vivo y el acceso es solo de lectura. Puedes conectar varios personajes y pasar de uno a otro desde el retrato de la barra superior.

## Probarlo

La versión actual es la **0.4.0**.

**[Descargar capsuleerOS 0.4.0](https://github.com/tutanra/capsuleerOS/releases/tag/v0.4.0)**

- **Windows:** instalador.
- **Linux:** AppImage.

Al abrirla, pulsa **Añadir personaje**. Se abre el navegador con el inicio de sesión de EVE. capsuleerOS pide permiso para leer los datos y guarda el acceso solo en tu equipo. La aplicación de EVE ya va incluida: no hay que crear otra ni pegar ninguna clave.

En Windows, SmartScreen puede avisar la primera vez, porque el instalador no está firmado.

## La aplicación

El menú de la izquierda sigue al personaje: resumen, habilidades, inventario, monedero, industry, planetary y killmails. Esos botones van en oro. Debajo, en cian, están las utilidades, que sirven igual para cualquiera: el buscador de precios, la valoración de objetos, la UniWiki y los ajustes.

### Resumen

A la izquierda, quién es el personaje, el entrenamiento en curso y los datos de sistema, estación, nave, clon, puntos de habilidad y monedero. A la derecha, un tablero con el estado de las colonias, los planos, y las órdenes de mercado. Cada bloque abre su apartado.

![Resumen: identidad, entrenamiento y tablero de estado](docs/images/resumen.png)

### Habilidades

La cola de entrenamiento, con los puntos que faltan, los días y el nivel al que va cada habilidad. En el lateral están las habilidades ya entrenadas y una calculadora de puntos.

![Cola de habilidades](docs/images/habilidades.png)

### Inventario

Los activos agrupados por estación o estructura. Cada ubicación se abre y enseña naves y objetos, con cantidad, volumen y un valor estimado. Arriba queda el total del personaje. Se puede filtrar por nombre o ver todas las ubicaciones a la vez.

![Inventario por ubicación, con naves y valor estimado](docs/images/inventario.png)

### Monedero

El saldo y el diario de movimientos: fecha, referencia, la otra parte del apunte, el importe y el saldo que quedó después. En la misma ventana, la pestaña **Mercado** muestra las órdenes de compra y venta del personaje: precio, lo que queda por cumplir, ubicación, alcance, caducidad y valor. Hay un filtro por nombre. La caducidad se ve en días que faltan; un clic pasa a la fecha. Un clic en una venta abre el libro de esa estación o citadela, con el puesto de tu orden y el ritmo de ventas de la región.

![Saldo y diario del monedero](docs/images/monedero.png)

![Órdenes de venta del personaje](docs/images/mercado.png)

### Industry

Los planos que el personaje tiene en sus activos. Al elegir uno se ven los materiales, el coste de comprarlos en el mercado de referencia y en el sistema del plano, y el beneficio de vender lo fabricado. El beneficio principal no descuenta lo que el personaje ya tiene; eso aparece aparte. Si el plano está en una citadela a la que el personaje puede entrar, el coste del sistema usa esas órdenes.

El cuadro de beneficio del mercado de referencia abre las órdenes de compra y venta de esa estación. Ese mercado se elige en Ajustes y, por defecto, es Jita 4-4.

Para leer la eficiencia del plano hay que volver a conectar el personaje. Hasta entonces el coste usa ME 0.

### Planetary

Las colonias del personaje. Cada planeta abre en una vista simple, de un vistazo: extracción, almacén, fábricas y lo que ya ha llegado al final.

- La extracción es el avance del programa. Al 100 % el programa ha terminado.
- El almacén es lo lleno que está.
- Las fábricas dicen si están funcionando.
- El launchpad, o el almacén donde termina la cadena, muestra la mercancía que ya ha llegado: cantidad, volumen y precio, y qué parte del material de la colonia está ya ahí.

Cada planeta muestra el ingreso por hora y por día, y el estimado, solo mientras sigue fabricando. Si el launchpad ya está al 100 % o todo está parado, no aparecen: el valor de esa mercancía ya se ve en el launchpad. El ingreso es el valor del producto final al ritmo de las fábricas. El estimado es lo que valdrá ese producto cuando termine lo que hay y lo que se está fabricando.

A la derecha del título de Planetary queda **Valor actual**, la mercancía que ya ha llegado al final.

Los números se proyectan desde la última vez que se abrió la colonia en el cliente. La ESI guarda esa visita, y capsuleerOS avanza extractores y fábricas hasta ahora.

![Colonias en vista simple](docs/images/planetary.png)

**Detalle** pasa a la cadena, puesto a puesto: cada extractor, almacén, fábrica y launchpad, con lo que contiene y la ruta entre ellos. Simple y Detalle se eligen en cada planeta por separado.

![Cadena de una colonia en detalle](docs/images/planetary-detalle.png)

### Killmails

Combate del personaje conectado, de su corporación y de su alianza. **Normal** pone a la izquierda el listado de killmails, con filtro **Todos**, **Naves destruidas** y **Naves perdidas**, y a la derecha Top Characters, Top Corporations, Top Ships y Top Ship Used. Encima de Top Characters, N e ISK ordenan todos esos cuadros por número de kills o por ISK. Si el killboard es de personaje, no se muestra Top Characters; si es de corporación, no se muestra Top Corporations. En 30 días, este mes y este año, Top Characters lista a los miembros de la corporación o de la alianza con sus kills de ese periodo. En personaje, Top Corporations lista las corporaciones a las que perteneció, con los kills hechos en cada una durante ese periodo. Top Ships lista las naves destruidas. Top Ship Used lista la nave usada en cada kill: la del personaje, o la del golpe final de la corporación o de la alianza. Si hay más de diez filas, una línea Resto recoge el resto. En alianza, Top Corporations lista las corporaciones de las víctimas, o las del golpe final en naves perdidas, con los killmails del periodo. Si un killmail no trae la nave usada, ese kill entra en Nave desconocida. En personaje, Top Corporations, Top Ships y Top Ship Used suman los mismos kills. En corporación y alianza, Top Ships y Top Ship Used suman los kills de la entidad; Top Characters suma las participaciones de cada miembro, así que puede ser mayor. En Todos, Top Characters, Top Ships y Top Ship Used se cuentan con los killmails. En alianza, el periodo Todos de esos tops usa los últimos 24 meses. En Naves perdidas, ambos listan las naves que se perdieron. El listado de killmails aparece en cuanto llega. En alianza, Top Characters de 30 días, este mes y este año se rellena con las estadísticas de los miembros; Top Corporations, Top Ships y Top Ship Used se van completando mes a mes mientras se leen los killmails. **Estadísticas** muestra las columnas de naves, ISK y eficiencia, el gráfico de los últimos 12 meses y el de clases de nave, sin el listado. Un clic en un killmail lo abre en zKillboard. **Todos**, **30 días**, **Este mes** y **Este año** recortan cifras y listado. En Ajustes se elige la vista, el periodo y la entidad con los que se abre. Si el personaje no tiene alianza, esa columna lo dice. No hace falta un permiso extra de ESI: las cifras son públicas.

### Market

Buscador de precios, aparte de las órdenes del personaje. Escribes un objeto y ves dónde se vende y dónde se compra: cantidad, precio, ubicación y caducidad. Puedes limitar la búsqueda a la región del personaje, a los hubs (The Forge, Domain, Sinq Laison, Heimatar, Metropolis y Essence) o a todo el k-space.

![Libro de órdenes de un objeto](docs/images/market.png)

### Valoración

Pegas la lista de un contrato o del inventario, o añades un objeto y su cantidad. capsuleerOS calcula compra y venta con el mercado de referencia de Ajustes y, si hay un personaje conectado, con el sistema donde está. Compra es la orden de compra más alta; venta, la de venta más baja. Cada mercado tiene un selector: todos, venta, compra o ninguno. Por defecto se ven los precios de venta, que es lo que costaría comprar esos materiales. Un clic en un objeto abre las mismas órdenes de compra y venta que en Industry. Los nombres pueden ir en inglés o en español. Lo que no se reconoce queda aparte.

### UniWiki

Atajos a la wiki de EVE University. Anomalías que salen en el escáner, sin sondas, y firmas de exploración: sondas, reliquias, gas y agujeros de gusano. Cada tarjeta abre el artículo. También se puede buscar.

![Atajos de la UniWiki](docs/images/wiki.png)

### Ajustes

- **Actualización.** Busca una versión nueva en GitHub. La búsqueda automática solo ocurre en la aplicación instalada.
- **Escala de la interfaz.** Cambia el tamaño del entorno. El control se queda fijo al arrastrarlo, para que la ventana no se mueva.
- **Zona horaria.** Las fechas de la cola, el mercado y el monedero pueden verse en hora EVE o en la hora local. El reloj de la barra sigue en hora EVE.
- **Mercado de referencia.** Estación con la que Industry compara el coste y el beneficio, y con la que Valoración pone precio a una lista. Por defecto, Jita 4-4.
- **Killboard.** Vista Normal o Estadísticas, periodo Todos, 30 días, Este mes o Este año, y entidad Personaje, Corporación o Alianza con las que se abre Killmails.
- **Estructuras de fabricación.** Resumen de las estaciones y citadelas con bono de materiales. **Editar** abre una ventana para añadir, copiar o quitar cada sitio.
- **Información para IA.** Copia al portapapeles un texto con habilidades, inventario, monedero o planetary de los personajes elegidos.

![Ajustes de actualización, escala y zona horaria](docs/images/ajustes.png)

## Desarrollo

### Requisitos

- [Node.js](https://nodejs.org/) 22.12 o superior y npm
- Una cuenta de EVE Online

### Acceso a EVE

capsuleerOS incluye la aplicación pública `92b64cefb22d45809e751b4abf2cd6ee`. No hace falta crear otra ni pegar un Client ID. No hay Client Secret: el inicio de sesión usa PKCE.

El acceso pedido es de lectura:

- `esi-skills.read_skills.v1`
- `esi-skills.read_skillqueue.v1`
- `esi-wallet.read_character_wallet.v1`
- `esi-assets.read_assets.v1`
- `esi-characters.read_blueprints.v1`
- `esi-location.read_location.v1`
- `esi-location.read_ship_type.v1`
- `esi-clones.read_clones.v1`
- `esi-clones.read_implants.v1`
- `esi-universe.read_structures.v1`
- `esi-markets.read_character_orders.v1`
- `esi-markets.structure_markets.v1`
- `esi-planets.manage_planets.v1`

Ese último scope es el que publica CCP para leer colonias. capsuleerOS solo consulta.

La callback registrada es `http://127.0.0.1:47821/callback`. capsuleerOS abre el navegador y escucha la respuesta en ese puerto. Si está ocupado, ciérralo y vuelve a conectar el personaje.

### Instalación

```bash
git clone https://github.com/tutanra/capsuleerOS.git
cd capsuleerOS
npm install
```

### Ejecución

```bash
npm run dev
```

En la aplicación, pulsa **Añadir personaje** y conecta la cuenta de EVE. El navegador suelto no puede completar el acceso: hay que usar la ventana de Electron.

### Scripts

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Arranca Electron con recarga de desarrollo |
| `npm run build` | Compila main, preload y renderer en `out/` |
| `npm run preview` | Abre la compilación de `out/` |
| `npm run typecheck` | Comprueba los tipos con TypeScript |
| `npm run dist:win` | Genera el instalador de Windows (NSIS) en `release/`, sin subirlo |
| `npm run dist:linux` | Genera un AppImage en `release/`, sin subirlo |
| `npm run dist:mac` | Genera un zip de macOS en `release/`, sin subirlo |

### Publicar una versión

Nada se publica solo. Un push a `main` no crea instaladores. La versión sale cuando se crea una etiqueta `vX.Y.Z` y se sube. El número de `package.json` no decide la release: lo decide la etiqueta.

La última publicada es `v0.4.0`. La siguiente tiene que ser mayor, por ejemplo `v0.4.1` si es un arreglo o `v0.5.0` si es un cambio más amplio.

1. Deja el código que quieres publicar ya commiteado y subido a `main`.

   ```bash
   git push origin main
   ```

2. Crea la etiqueta sobre ese commit y súbela. Sustituye el número por el que hayas elegido.

   ```bash
   git tag v0.4.0
   git push origin v0.4.0
   ```

Eso es todo lo que hay que hacer a mano. GitHub Actions, en [`.github/workflows/release.yml`](.github/workflows/release.yml), compila en Windows y en Linux, genera el instalador NSIS y el AppImage, y los deja en la release de esa etiqueta. El progreso se ve en https://github.com/tutanra/capsuleerOS/actions. Cuando el flujo termina en verde, la release está visible y marcada como última.

No reutilices una etiqueta ya publicada. Si el flujo falla, corrige el código, súbelo a `main` y usa un número nuevo.

`npm run dist:win` y `npm run dist:linux` solo dejan los archivos en la carpeta local `release/`. No los envían a GitHub.

La aplicación instalada mira esa release al arrancar y cada cuatro horas. Si hay una versión más nueva, la descarga y pide reiniciar. En Windows tiene que haberse instalado con el setup, no con un ejecutable suelto. En Linux hay que abrir el propio AppImage: un binario extraído no puede sustituirse solo. `npm run dev` no busca actualizaciones.

Para regenerar el catálogo de objetos del mercado desde la ESI:

```bash
node scripts/build-market-types.mjs
```

El script recorre categorías, grupos y nombres publicados y reescribe `src/shared/market-types.json`.

### Datos locales

Los tokens de refresco se guardan en `capsuleeros.json`, dentro de la carpeta de datos de usuario de Electron. En Windows esa ruta es:

```
%APPDATA%\capsuleeros\capsuleeros.json
```

Ese archivo no forma parte del repositorio. No lo copies al proyecto ni lo subas a ningún sitio.

### Estructura

```
src/main       Proceso principal: ventana, SSO, ESI y almacén local
src/preload    Puente IPC expuesto como window.os
src/renderer   Interfaz React
src/shared     Scopes, callback, recetas de planetary y catálogo de tipos
scripts        Regeneración del catálogo de mercado
```

### Stack

Electron, electron-vite, React 19 y TypeScript. El identificador de la aplicación empaquetada es `app.capsuleeros.desktop`.
