# FNF Chromatic Studio

## Ejecutar (sin Internet)
- Windows: doble clic en `INICIAR-Windows.bat` (necesita Node.js o Python)
- Linux/macOS: `./iniciar.sh`
- Abrir http://localhost:8080 (Chrome, Edge o Firefox actual)
- "Instalar app" (Chrome/Edge) la deja como PWA
- No funciona abriendo `index.html` con doble clic: los módulos y workers necesitan servidor

## Versión web
- Subir la carpeta completa a cualquier hosting estático con HTTPS (GitHub Pages, Netlify…)
- Al actualizar, cambiar `VERSION` en `sw.js`

## Uso
1. Elegir 5, 6 o 7 muestras e importarlas
2. Nota inicial, octava y Range (= número exacto de notas)
3. Generar → `chromatic.wav`, ZIP de notas o DWP
4. Slicex: arrastrar `chromatic.wav` al plugin
5. DirectWave: abrir el `.dwp` (un solo archivo, con el audio dentro)

## Método de generación
- Sequential: muestras en orden, en ciclo
- Shuffle: se mezcla una vez y se repite
- Random: una muestra al azar por nota
- Pitched: tono plano a la nota de cada semitono con TD-PSOLA (misma técnica que usa Praat en los generadores de escritorio; implementación propia en JavaScript, el sonido no es idéntico bit a bit)
- Fixed Note Length = 0 conserva la duración de la muestra; Gap = silencio entre notas
- Notación: C4 = do central (FL Studio lo llama C5)

## Voz UTAU
- En el generador, "Voz" → "Estilo UTAU": alarga la vocal a la duración fija, añade subida inicial, vibrato y control "gender"
- Motor WORLD (vocoder de M. Morise, licencia BSD, en `vendor/world.wasm`; se recompila con `wasm/build.sh`) o PSOLA
- Imita el efecto de afinación de UTAU; no es el programa UTAU ni usa sus voicebanks

## Estado de validación
| Qué | Estado |
|---|---|
| Range exacto, órdenes, afinado sí/no, 5/6/7 muestras | Probado automáticamente |
| Afinación C2–C6 | Probada con voces sintéticas |
| WAV con `cue ` + `LIST/adtl` | Releídos por la propia app |
| Flujo completo sin red en Chromium | Probado |
| **Carga en Slicex** | **No probada** (requiere FL Studio) |
| **Carga en DirectWave** | **No probada** (requiere FL Studio); solo estructura verificada |
| DWP v37 idéntico en estructura a uno guardado por DirectWave | Probado byte a byte |

## Límites
- Notas muy por encima del tono original (≈8 veces o más) quedan muy débiles; la app avisa
- Usar muestras cortas, de un solo tono y sin ruido
- `.fnfcs` es un ZIP con `project.json` y los audios

## Pruebas
- `node tests/core.test.mjs`
- `node tests/browser.test.cjs` (requiere Playwright)

## Licencias
- JSZip (MIT/GPL), en `vendor/`
- `js/core/dwp.js` y `dwp-templates.js`: LGPL-3.0, derivados de ConvertWithMoss (Jürgen Moßgraber), https://github.com/git-moss/ConvertWithMoss

## Publicar en Oracle Cloud (Ubuntu)
1. Consola de Oracle: VCN → Security List → Ingress: TCP 80 y 443 desde 0.0.0.0/0
2. `scp -i tu_llave.key FNF-Chromatic-Studio.zip ubuntu@IP:~`
3. `ssh -i tu_llave.key ubuntu@IP`
4. `sudo apt-get update && sudo apt-get install -y unzip && unzip -o FNF-Chromatic-Studio.zip`
5. `sudo bash fnf-chromatic-studio/instalar-oracle.sh`

## Pestaña Voz
Canta `vocal:nota` (ej. `a:F4 e:G4`) con aire, intensidad, tensión, vibrato, transiciones y curva de tono. Muestras en `voz/` (Kokoro, Apache 2.0).
