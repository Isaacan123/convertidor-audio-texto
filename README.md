# VozClara · Convertidor de audio a texto

**Pruébalo:** https://isaacan123.github.io/convertidor-audio-texto/

Sube un audio y recibe el texto **bien redactado**: transcripción completa, resumen, puntos clave, temas y las cifras o fechas que se mencionaron. Todo funciona dentro del navegador, gratis y sin servidor.

## Qué hace

- **Sin descargar nada**: arrastra el audio a cualquier parte de la página (también desde otra pestaña o desde WhatsApp Web), pégalo con Ctrl+V / ⌘+V o pega el enlace directo de un archivo de audio (incluidos enlaces públicos de Google Drive).
- **YouTube, Facebook, TikTok e Instagram**: en la pestaña "YouTube y redes" pegas el enlace, se abre el video y VozClara graba el audio de esa pestaña mientras se reproduce; al terminar lo transcribe. Funciona en Chrome y Edge de computadora. (Estos sitios no permiten bajar su audio directamente desde otra página).
- **Transcribe** audios MP3, WAV, M4A, OGG, WEBM, FLAC y videos MP4 con [Whisper](https://github.com/openai/whisper), ejecutado en tu navegador con [Transformers.js](https://github.com/huggingface/transformers.js).
- **Redacta** el texto: quita muletillas ("eh", "mmm", "este,") y palabras repetidas, corrige mayúsculas y signos (incluidos ¿ y ¡) y lo ordena en párrafos.
- **Resume**: resumen, puntos clave, temas principales y una lista de cifras, fechas y datos.
- **Dictado en vivo**: pulsa el botón rojo, habla y ve el texto aparecer. Di "punto", "coma" o "nuevo párrafo" para puntuar. Al terminar se redacta y se descarga un archivo `.md` con resumen, puntos clave y texto completo. Si tu navegador no ofrece texto en vivo (por ejemplo Firefox), se graba y se transcribe con Whisper al terminar.
- **Traductor de audio**: elige en "Entregar el texto en" el idioma que necesitas (español, inglés, francés, portugués, italiano, alemán, chino, japonés, coreano, árabe o ruso) y recibes la transcripción, el resumen y el `.md` ya traducidos, con el texto original aparte. Usa el traductor integrado de Chrome/Edge cuando existe; si no, descarga un modelo abierto de traducción (Opus-MT) que corre en tu navegador. Con la clave de IA la traducción es más natural.
- **Marcas de tiempo**: toca cualquier tiempo para escuchar ese fragmento.
- **Exporta** a Markdown, texto plano y subtítulos `.srt`, o copia todo con un clic.
- **Privado**: los audios que subes nunca salen de tu equipo. El dictado en vivo usa el reconocimiento de voz del navegador (en Chrome y Edge lo procesa el servicio de voz del navegador).
- **Redacción con IA (opcional)**: si pegas una clave de la API de Claude, el texto se redacta como lo haría un editor profesional. La clave solo se guarda en tu navegador si marcas "Recordar".

## Publicarlo en GitHub Pages

1. Crea un repositorio nuevo en GitHub, por ejemplo `convertidor-audio-texto`.
2. Sube todos los archivos de esta carpeta (puedes arrastrarlos en **Add file → Upload files**).
3. Ve a **Settings → Pages**, en *Source* elige **Deploy from a branch**, rama `main` y carpeta `/ (root)`. Guarda.
4. En uno o dos minutos tu app estará en `https://TU-USUARIO.github.io/convertidor-audio-texto/`.

Desde la terminal:

```bash
git init
git add .
git commit -m "VozClara: convertidor de audio a texto"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/convertidor-audio-texto.git
git push -u origin main
```

## Probarlo en tu computadora

La app necesita servirse por `http://` (no basta con abrir el archivo con doble clic):

```bash
python3 -m http.server 8000
# abre http://localhost:8000
```

## Precisión y velocidad

| Opción | Descarga (una sola vez) | Ideal para |
|---|---|---|
| Rápida | ~40 MB | Notas de voz cortas |
| Equilibrada | ~80 MB | Uso general (recomendada) |
| Alta | ~250 MB | Reuniones, clases, entrevistas |

Si tu navegador tiene WebGPU (Chrome o Edge recientes), la transcripción usa la tarjeta gráfica y es mucho más rápida. Si no, usa el procesador.

## Estructura

```
index.html        Página principal
css/styles.css    Estilos (tema claro y oscuro)
js/app.js         Interfaz, redacción y exportación
js/worker.js      Transcripción con Whisper en segundo plano
```

## Licencia

MIT
