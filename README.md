# Dataset de 40k 11ª para War Organ, con datos de IRONBUILT

Convierte automáticamente los datos de [the IRONBUILT community dataset](https://github.com/IRONBUILT-LLC/ironbuilt-data)
al formato de [War Organ](https://warorgan.com), con las facciones, colores, categorías y aliados que tenía antes la app.

**Proyecto de fans no oficial**, sin relación ni respaldo de Games Workshop, IRONBUILT, BSData ni War Organ.
Lee [NOTICE.md](NOTICE.md).

## Usarlo en War Organ

- **Por URL:** en *Data Sets → Add data source*, pega este enlace, que siempre lleva al último ZIP:

  ```text
  https://github.com/ipei40k/warorgan-ironbuilt/releases/latest/download/WarOrgan-40k-11th-IRONBUILT.zip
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

Descargas de cada versión: [ipei40k.github.io/warorgan-ironbuilt](https://ipei40k.github.io/warorgan-ironbuilt/) (página `docs/index.html`, lee el contador de GitHub).

## Costes extra

El equipo de pago sale de IRONBUILT. Unos pocos costes que sus datos no traen (por ejemplo, el *Banner of Macragge*)
siguen el Munitorum Field Manual oficial v1.7 y están en `OFFICIAL_COSTS`, dentro de `src/converter.js`. Solo se usan
mientras IRONBUILT no tenga un coste propio, y hay que revisarlos a mano cuando cambien los puntos oficiales.

## Compatibilidad con tus listas

War Organ guarda en cada lista solo los nombres de unidades, miniaturas y equipo; los puntos los calcula con los datos
instalados. Por eso el conversor reutiliza los nombres de los datos antiguos (`Units` en `data/warorgan-style.json`) y
une en una sola línea las variantes de equipo de una misma miniatura, con el tamaño mínimo real de la escuadra.

### Importar una lista desde texto

*Import from copied text* busca cada nombre del texto en los datos. El conversor mantiene los nombres antiguos, que son
los de la app oficial y los de las listas guardadas, y añade los de IRONBUILT: en el equipo como etiqueta y en las
miniaturas como alternativa a 0.

Estos límites son de War Organ y no se pueden arreglar desde los datos. Hay que cambiar el texto antes de copiarlo:

| Texto de | Qué cambiar | Si no se cambia |
| --- | --- | --- |
| App oficial | Los círculos huecos `◦` por `•` | Las escuadras entran con el mínimo de miniaturas |
| App oficial en español | `(2.000 Points)` por `(2000 Points)` | El máximo queda en 0 puntos y falla el límite de agentes imperiales |
| App oficial | Quitar el equipo suelto de la unidad (`• 1x Tome-skull`) | Se añaden miniaturas de más |
| IRONBUILT | `Adeptus Astartes (Ultramarines)` por `Ultramarines` | La lista se crea como Space Marines |
| Tau | La facción debe ser `Tau Empire` | No se importa |
## Ficheros

| Ruta | Contenido |
| --- | --- |
| `src/converter.js` | Conversión, validación y creación del ZIP |
| `src/build.js` | Proceso automático (Node 22, sin dependencias) |
| `src/pagina.html` | Plantilla de la versión para navegador |
| `data/warorgan-style.json` | Facciones, colores, aliados y nombres de los datos antiguos de War Organ |
| `state/last-build.json` | Última versión publicada (lo escribe la Action) |
| `upstream/` | Licencia, aviso y créditos de IRONBUILT, sin modificar |

## Licencias

- **Código:** [MIT](LICENSE).
- **Datos convertidos:** [CC BY-SA 4.0](LICENSE-DATA.md), solo en lo que respecta a la aportación de la comunidad
  de IRONBUILT.
- **Warhammer 40,000** y todo su contenido es propiedad de Games Workshop Limited y no está cubierto por ninguna
  de las dos. Detalles en [NOTICE.md](NOTICE.md).
