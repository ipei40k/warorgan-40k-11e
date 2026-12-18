# Dataset de 40k 11ª para War Organ, con datos de IRONBUILT

Convierte automáticamente los datos de [the IRONBUILT community dataset](https://github.com/IRONBUILT-LLC/ironbuilt-data)
al formato de [War Organ](https://warorgan.com), con las facciones, colores, categorías y aliados que tenía antes la app.

**Proyecto de fans no oficial**, sin relación ni respaldo de Games Workshop, IRONBUILT, BSData ni War Organ.
Lee [NOTICE.md](NOTICE.md).

## Usarlo en War Organ

- **Por URL:** en *Data Sets → Add data source*, pega este enlace, que siempre lleva al último ZIP:

  ```text
  https://github.com/ipei40k/warorgan-40k-11e/releases/latest/download/WarOrgan-40k-11th.zip
  ```

- **A mano:** descarga el ZIP y usa *Import from file*, sin descomprimirlo.

## Cómo se actualiza

Cada 30 minutos, [una GitHub Action](.github/workflows/dataset.yml) mira el manifest de IRONBUILT:

1. Si no ha cambiado nada, termina ahí.
2. Si hay datos nuevos, los descarga, comprueba su sha256, los convierte y los valida.
3. Si todo es correcto, publica una release nueva. Puede haber varias en un mismo día.
4. Si hay errores de validación, faltan facciones, se pierde más del 20 % de las unidades o IRONBUILT cambia
   de licencia, **no publica nada** y la ejecución queda en rojo. La última versión buena sigue disponible.

Se conservan las últimas 30 releases. La versión es `1.3.AAMMDDHHm.0` (fecha y hora UTC, con `m` = decenas de
minuto), así que siempre sube. GitHub puede retrasar las ejecuciones programadas cuando tiene mucha carga.

GitHub se salta muchos de los horarios programados, así que cada ejecución lanza la siguiente a los 30 minutos (la espera la
pone el entorno `espera`) y el horario queda de respaldo. Para pararlo: *Actions → Dataset de War Organ → ··· → Disable workflow*.

Para lanzarlo a mano: pestaña *Actions → Dataset de War Organ → Run workflow*.

Descargas de cada versión: [ipei40k.github.io/warorgan-40k-11e](https://ipei40k.github.io/warorgan-40k-11e/) (página `docs/index.html`, lee el contador de GitHub).

## Costes extra

El equipo de pago sale de IRONBUILT. Unos pocos costes que sus datos no traen (por ejemplo, el *Banner of Macragge*)
siguen el Munitorum Field Manual oficial v1.7 y están en `OFFICIAL_COSTS`, dentro de `src/converter.js`. Solo se usan
mientras IRONBUILT no tenga un coste propio, y hay que revisarlos a mano cuando cambien los puntos oficiales.

## Compatibilidad con tus listas

El dataset se llama `40k 11e Community`, como recomienda la [guía de datasets de War Organ](https://github.com/zenchovey/WarOrgan.Data).
Cada lista queda ligada al dataset con el que se creó: las listas hechas con otro dataset (por ejemplo, el antiguo
oficial `Warhammer 40k 11th`) no aparecen con este. Con un dataset propio, War Organ no ofrece *Import from copied text*;
sí *Import from share code*.

## Importar listas de la app oficial

[ipei40k.github.io/warorgan-40k-11e/importar.html](https://ipei40k.github.io/warorgan-40k-11e/importar.html) convierte el
texto que exporta la app oficial de Warhammer 40,000 en un archivo de lista de War Organ (`.worg`) para este dataset. La
conversión se hace en el navegador (`docs/importador.js`); el texto no sale del dispositivo. Los datos los lee de la rama
`datos`, que la Action rehace con cada versión porque las descargas de las releases no se pueden leer desde una web.

War Organ recoge el archivo al abrirse si está en la carpeta de listas del dataset, y lo sincroniza:

- PC: `%APPDATA%\WarOrgan\Lists\40k 11e Community\`
- iPhone: `War Organ/.config/WarOrgan/Lists/40k 11e Community/`. Archivos no muestra la carpeta `.config`, así que se
  usan dos atajos. *Importar a War Organ* abre la página con el texto copiado (va tras el `#` de la dirección, que no
  llega al servidor) y la página lo convierte sola. El botón *Guardar en War Organ* ejecuta el atajo del mismo nombre
  (`shortcuts://run-shortcut`), que guarda la lista en esa carpeta y abre War Organ.

War Organ guarda en cada lista solo los nombres de unidades, miniaturas y equipo; los puntos los calcula con los datos
instalados. Por eso el conversor mantiene estables los nombres de unidades y equipo entre versiones, reutiliza los de los
datos antiguos (`Units` en `data/warorgan-style.json`) y une en una sola línea las variantes de equipo de una misma
miniatura, con el tamaño mínimo real de la escuadra.

## Aliados que dependen del destacamento

Con *Deathwatch Support* (códex de Space Marines), cualquier capítulo puede llevar una unidad Kill Team y un personaje de
Deathwatch. En el dataset, los 11 ejércitos de Marines tienen el aliado *Deathwatch* con sus 7 unidades Kill Team, que
solo aparece con ese destacamento. El Watch Master y Artemis ya llegan con los aliados *Agents of the Imperium*.
War Organ no puede limitar cuántas se llevan: el límite de una de cada queda en manos del jugador.

Los demás destacamentos de IRONBUILT que permiten unidades de otra facción ya estaban cubiertos: Shadow Legion,
Iconoclast Fiefdom, Questor Forgepact, Final Day y Brood Brother Auxilia.
## Ficheros

| Ruta | Contenido |
| --- | --- |
| `src/converter.js` | Conversión, validación y creación del ZIP |
| `src/build.js` | Proceso automático (Node 22, sin dependencias) |
| `src/pagina.html` | Plantilla de la versión para navegador |
| `docs/importar.html`, `docs/importador.js` | Página para importar listas de la app oficial |
| `data/warorgan-style.json` | Facciones, colores, aliados y nombres de los datos antiguos de War Organ |
| `state/last-build.json` | Última versión publicada (lo escribe la Action) |
| `upstream/` | Licencia, aviso y créditos de IRONBUILT, sin modificar |

## Licencias

- **Código:** [MIT](LICENSE).
- **Datos convertidos:** [CC BY-SA 4.0](LICENSE-DATA.md), solo en lo que respecta a la aportación de la comunidad
  de IRONBUILT.
- **Warhammer 40,000** y todo su contenido es propiedad de Games Workshop Limited y no está cubierto por ninguna
  de las dos. Detalles en [NOTICE.md](NOTICE.md).
