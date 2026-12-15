# Luz del Sábado: radio cristiana (versión alfa 0.2)

La radio de la Iglesia de Dios (Séptimo Día). Funciona en el navegador y como APK de Android, todo gratis con GitHub.

Así se conectan las piezas:

```
Tu PC (Mixxx)  ──transmite──►  Caster.fm (gratis)  ──►  la página web y la APK
tus himnos, prédicas,          reparte la señal          los oyentes pulsan PLAY
micrófono, lo que quieras      (hasta 400 a la vez)      y escuchan en vivo
```

## Qué hay en cada carpeta

| Archivo / carpeta | Para qué sirve |
|---|---|
| `www/js/config.js` | **El único archivo que necesitas editar:** nombre, dirección de la radio, programación, versículos y WhatsApp |
| `www/` | La página completa |
| `src/escena.js` | El paisaje 3D de la portada: un lago al atardecer con la capilla. Hecho con [three.js](https://github.com/mrdoob/three.js) |
| `android-res/` | El icono y la pantalla de inicio de la APK |
| `.github/workflows/` | Las "recetas" con las que GitHub publica la web y compila la APK |

---

## Paso 1: Tu emisora en Caster.fm (plan gratis)

La emisora está en **cloud.caster.fm** (plan Free: hasta 400 oyentes a la vez, 96 kbps).

- **Antes de transmitir**, en el panel de Caster.fm pulsa **«Start Server»** hasta que diga **Online**. En el plan gratis el servidor se apaga solo si nadie transmite.
- Datos para transmitir (ya puestos en Mixxx, perfil «Caster.fm (internet)»): servidor `morcast.caster.fm`, puerto `17844`, montaje `/ZqTUx`, usuario `source`. La **contraseña de transmisión** («Broadcast Password») la escribes tú en Mixxx.
- El plan gratis **no da dirección directa** para escuchar: la página usa el **reproductor oficial de Caster.fm**, configurado en `www/js/config.js` (`caster.publicToken` y `caster.channelId`, del panel **Widgets**).

## Paso 2: Transmitir desde tu PC con Mixxx (ya está instalado)

Mixxx ya está instalado en tu computador. Búscalo en el menú de aplicaciones como **Mixxx**.

**a) Tu música.** Mixxx puede leer la carpeta **Música** de tu usuario. Copia ahí tus himnos, prédicas y alabanzas (MP3, WAV, FLAC, etc.) y aparecerán en la biblioteca de Mixxx.

**b) Conectar con Caster.fm.**
1. Abre **Opciones → Preferencias → Transmisión en vivo** (en inglés: *Live Broadcasting*).
2. Elige la conexión **«Caster.fm (internet)»** (ya creada) y escribe tu contraseña:
   - Tipo: **Icecast 2**
   - Servidor, puerto, montaje y usuario: ya puestos
   - Formato: **MP3**, 64 kbps. Así se escucha sin cortes aunque el oyente tenga internet malo. Con buena señal en todos lados puedes subirlo a 96 kbps (el máximo del plan gratis).
3. Acepta y activa **Opciones → Activar transmisión en vivo** (atajo `Ctrl+L`). El icono de transmisión se pone verde cuando estás al aire.

**c) Qué transmitir.**
- **Canciones seguidas, sin tocar nada:** en la biblioteca entra en **Auto DJ**, arrastra tus canciones y pulsa **Activar Auto DJ**. Las pone una tras otra.
- **Hablar en vivo (oración, prédica, saludos):** en **Preferencias → Hardware de sonido → Entrada**, elige tu micrófono como **Micrófono 1** y actívalo con el botón *Mic* de la pantalla principal.
- **Mezclar como DJ:** carga canciones en las bandejas y usa el control de mezcla.

**d) Comprobar.** Abre tu página en el móvil (https://jpreston65p-ux.github.io/radio-luz-del-sabado/), pulsa PLAY y escucha. Hay unos segundos de retraso; es normal.

> **Importante:** la radio suena **mientras tu PC esté encendido y transmitiendo**. Para que suene las 24 horas con el PC apagado hace falta un servicio con "AutoDJ" en la nube (normalmente de pago).
>
> **Derechos de autor:** la música propia, de la iglesia o con permiso no tiene problema. La música comercial descargada puede necesitar licencias para transmitirse en público.

## Paso 3: Poner tu radio en la página

Abre `www/js/config.js` y cambia:

```js
name: "Luz del Sábado",          // el nombre de tu radio
caster: { publicToken: "…", channelId: "…" },   // reproductor de Caster.fm (ya puesto)
whatsapp: "51987654321",         // tu número con código de país (opcional)
```

En el mismo archivo puedes editar la **programación**, los **versículos** y la **hora del sábado**. Si pones la latitud y la longitud de tu ciudad, la página calcula sola la puesta del sol de cada viernes y sábado.

Si algún día tienes una dirección directa `https://` (plan de pago u otro servidor), ponla en `stream` y la página usará su propio botón del sol en lugar del reproductor de Caster.fm.

## Paso 4: Subirlo a GitHub

1. Crea una cuenta en github.com y un repositorio **público** nuevo, por ejemplo `radio`.
2. Sube todo el contenido de esta carpeta, sin `node_modules/` ni `android/`; el `.gitignore` ya los excluye:

```bash
git init
git add .
git commit -m "Radio alfa 0.2"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/radio.git
git push -u origin main
```

3. **Web:** en el repositorio ve a **Settings → Pages → Source: GitHub Actions**. La página queda en `https://TU-USUARIO.github.io/radio/`.
4. **APK (desactivada por ahora):** no se compila sola. Cuando la quieras, ve a **Actions → Compilar APK → Run workflow**; la APK aparece en **Artifacts**. Para tener además un enlace público de descarga, actívala de nuevo en `.github/workflows/android.yml` y crea una etiqueta:

```bash
git tag v0.2.0
git push origin v0.2.0
```

   La APK queda en la pestaña **Releases**. Para instalarla, abre el archivo en el móvil y acepta "Instalar apps de origen desconocido".

## Poner la radio al aire con un clic

```bash
bash herramientas/instalar-lanzador.sh
```

Esto añade **«Transmitir radio»** al menú de aplicaciones. Al abrirlo:
- arranca el servidor de prueba, si Mixxx transmite a tu PC;
- abre Mixxx;
- activa la transmisión en vivo (Mixxx la apaga cada vez que se cierra);
- te avisa con una notificación cuando estás al aire.

Solo te queda poner música en Mixxx.

## Probar todo en tu PC, sin internet

Incluye un servidor de radio de prueba que funciona solo en tu computador:

1. Abre dos terminales en esta carpeta. En una, arranca la radio de prueba:

```bash
python3 herramientas/servidor-prueba.py
```

   En la otra, arranca la página:

```bash
python3 -m http.server 8765 -d www
```

2. En Mixxx, el perfil **"Prueba en mi PC"** ya está configurado (localhost, puerto 8000, montaje /radio). Pon una canción a sonar y activa **Opciones → Activar transmisión en vivo** (`Ctrl+L`).
3. Abre http://localhost:8765 y toca el sol. Oirás lo que suena en Mixxx con unos segundos de retraso.

Puedes ver si la señal llega en http://localhost:8000/estado.

## El diseño de la página

- **Portada:** un paisaje en 3D (lago, montañas, sol y una capilla). El cielo cambia con la hora: amanecer, tarde dorada, atardecer y noche con luna y estrellas. Cuando la radio está al aire, se encienden las ventanas de la capilla.
- **Letras:** Cormorant para los títulos y versículos, y Hanken Grotesk para el texto (las dos de Google Fonts, gratis y guardadas en `www/fonts`).
- **Iconos de las creencias:** de [Lucide](https://github.com/lucide-icons/lucide).
- **El botón dorado** va encima del botón PLAY de Caster.fm: el toque lo recibe el de Caster, y el nuestro solo cambia de dibujo (reproducir o pausa).

Si cambias `src/escena.js`, vuelve a empaquetarlo con:

```bash
npm run escena
```

## Limitaciones conocidas de esta alfa

- **La APK se firma con una firma fija** (desde la versión 0.8), guardada en los secretos del repositorio y en tu carpeta *Documentos → Firma app Luz del Sábado*. Las versiones nuevas se instalan encima, sin desinstalar. Guarda una copia de esa carpeta: si se pierde, habría que desinstalar una vez.
- **Audio en segundo plano:** está incluido, pero falta probarlo en un móvil real.
