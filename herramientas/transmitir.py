#!/usr/bin/env python3
"""
Abre Mixxx y ACTIVA LA TRANSMISIÓN EN VIVO automáticamente.

Qué hace, en orden:
  1. Si el perfil de transmisión activo es la prueba local (localhost),
     arranca el servidor de prueba (que también sirve la página en http://localhost:8000/).
     Si es Caster.fm, comprueba que el servidor de Caster esté encendido ("Start Server")
     y que la contraseña de transmisión esté puesta en Mixxx.
  2. Abre Mixxx (si no estaba abierto).
  3. Espera a que Mixxx cargue y pulsa "Opciones → Activar transmisión en vivo".
  4. Comprueba que la señal sale y avisa con una notificación.

Mixxx apaga la transmisión cada vez que se cierra; por eso este lanzador la vuelve a encender.
Funciona con Mixxx en español (busca los menús por su nombre).
"""
import os
import re
import subprocess
import sys
import time
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
MIXXX_DIR = os.path.expanduser("~/.var/app/org.mixxx.Mixxx/.mixxx")
CFG = os.path.join(MIXXX_DIR, "mixxx.cfg")
PROFILES = os.path.join(MIXXX_DIR, "broadcast_profiles")
SERVER = os.path.join(HERE, "servidor-prueba.py")
LOG = os.path.expanduser("~/.cache/radio-servidor-prueba.log")
MENU_BROADCAST = "Activar transmisión en vivo"
PAGINA_OFICIAL = "https://jpreston65p-ux.github.io/radio-luz-del-sabado/"
PANEL_CASTER = "https://cloud.caster.fm/"


def notify(msg, error=False):
    print(msg, flush=True)
    try:
        subprocess.run(["notify-send", "-a", "Radio", "-i",
                        "dialog-error" if error else "audio-x-generic", "Radio", msg],
                       check=False, timeout=5)
    except (OSError, subprocess.SubprocessError):
        pass


# ---------- perfiles de Mixxx ----------
def enabled_profiles():
    """Perfiles activos de Mixxx: [{host, port, mount, has_password}]."""
    out = []
    if not os.path.isdir(PROFILES):
        return out
    for name in os.listdir(PROFILES):
        if not name.endswith(".bcp.xml"):
            continue
        with open(os.path.join(PROFILES, name), encoding="utf-8") as f:
            xml = f.read()
        if not re.search(r"<Enabled>1</Enabled>", xml):
            continue

        def tag(t):
            m = re.search(rf"<{t}>(.*?)</{t}>", xml, re.S)
            return (m.group(1) if m else "").strip()
        out.append({
            "host": tag("Host").lower(),
            "port": tag("Port"),
            "mount": tag("Mountpoint"),
            # Con el llavero del sistema activado, la contraseña no queda en el archivo
            "has_password": bool(tag("Password")) or tag("SecureCredentialsStorage") == "1",
        })
    return out


def uses_local_server():
    return any(p["host"] in ("localhost", "127.0.0.1") for p in enabled_profiles())


def caster_profile():
    for p in enabled_profiles():
        if p["host"].endswith("caster.fm"):
            return p
    return None


def caster_stats(p):
    """Estado público del servidor de Caster.fm, o None si está apagado."""
    import json
    # Se prueba varias veces: algunas redes cortan conexiones sueltas
    for intento in range(6):
        proto = "https" if intento % 2 == 0 else "http"
        url = f"{proto}://{p['host']}:{p['port']}/admin/publicstats.json"
        try:
            with urllib.request.urlopen(url, timeout=8) as r:
                return json.load(r)
        except (OSError, ValueError):
            time.sleep(1)
    return None


def caster_on_air(p):
    st = caster_stats(p)
    text = json_text(st)
    return st is not None and f'"{p["mount"]}"' in text


def json_text(obj):
    import json
    return json.dumps(obj) if obj is not None else ""


def open_url(url):
    subprocess.Popen(["xdg-open", url], start_new_session=True,
                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)


# ---------- servidor de prueba ----------
def server_status():
    try:
        with urllib.request.urlopen("http://127.0.0.1:8000/estado", timeout=1) as r:
            import json
            return json.load(r)
    except (OSError, ValueError):
        return None


def start_server():
    os.makedirs(os.path.dirname(LOG), exist_ok=True)
    with open(LOG, "ab") as log:
        subprocess.Popen([sys.executable, "-u", SERVER], stdout=log, stderr=log,
                         stdin=subprocess.DEVNULL, start_new_session=True)
    for _ in range(20):
        if server_status() is not None:
            return True
        time.sleep(0.25)
    return False


# ---------- Mixxx ----------
def mixxx_running():
    return subprocess.run(["pgrep", "-x", "mixxx.bin"], capture_output=True).returncode == 0


def reset_broadcast_flag():
    """Deja 'enabled 0' guardado: así el clic del lanzador siempre enciende de verdad."""
    if not os.path.isfile(CFG):
        return
    with open(CFG, encoding="utf-8") as f:
        text = f.read()
    new = re.sub(r"(\[Shoutcast\][^\[]*?\nenabled )1", r"\g<1>0", text)
    if new != text:
        with open(CFG, "w", encoding="utf-8") as f:
            f.write(new)


def launch_mixxx():
    subprocess.Popen(["flatpak", "run", "org.mixxx.Mixxx"], stdout=subprocess.DEVNULL,
                     stderr=subprocess.DEVNULL, stdin=subprocess.DEVNULL, start_new_session=True)


# ---------- accesibilidad (para pulsar los menús de Mixxx) ----------
import gi  # noqa: E402
gi.require_version("Atspi", "2.0")
from gi.repository import Atspi  # noqa: E402


def mixxx_apps():
    desk = Atspi.get_desktop(0)
    for i in range(desk.get_child_count()):
        app = desk.get_child_at_index(i)
        try:
            if app and "mixxx" in (app.get_name() or "").lower():
                yield app
        except Exception:
            continue


def find_all(role, name=None, contains=None, maxdepth=12):
    out = []

    def walk(o, d):
        if d > maxdepth:
            return
        try:
            r, n = o.get_role_name(), o.get_name() or ""
        except Exception:
            return
        if r == role and (name is None or n == name) and (contains is None or contains in n):
            out.append(o)
            return
        for i in range(o.get_child_count()):
            walk(o.get_child_at_index(i), d + 1)

    for app in mixxx_apps():
        walk(app, 0)
    return out


def press(obj):
    act = obj.get_action_iface()
    names = [act.get_action_name(i) for i in range(act.get_n_actions())]
    act.do_action(names.index("Press") if "Press" in names else 0)


def is_checked(obj):
    return obj.get_state_set().contains(Atspi.StateType.CHECKED)


def dismiss_startup_dialogs():
    """Responde la pregunta de la barra de menú (Mostrar siempre) si aparece."""
    for alert in find_all("alert", contains="barra de men"):
        for cb in find_all("check box", "Pregúntame de nuevo"):
            if is_checked(cb):
                act = cb.get_action_iface()
                act.do_action(0)
        for b in find_all("push button", "Mostrar siempre"):
            press(b)
            return True
    return False


def dismiss_old_errors():
    """Cierra avisos de error de un intento anterior, para no confundirlos con uno nuevo."""
    for alert in find_all("alert", contains="Error"):
        for b in find_all("push button", "Aceptar"):
            try:
                press(b)
            except Exception:
                pass
        break


def connection_errors():
    msgs = []
    for alert in find_all("alert", contains="Error"):
        for lbl in find_all("label"):
            n = lbl.get_name() or ""
            if "Error con la fuente" in n or "No se puede conectar" in n:
                msgs.append(n.replace("\n", " "))
        break
    return msgs


def main():
    local = uses_local_server()
    caster = caster_profile()
    if local and server_status() is None:
        if not start_server():
            notify("No se pudo arrancar el servidor de prueba (puerto 8000).", error=True)
            return 1
    if caster:
        if not caster["has_password"]:
            notify("Falta la contraseña de Caster.fm en Mixxx: Opciones → Preferencias → "
                   "Transmisión en vivo → «Caster.fm (internet)» → Contraseña. "
                   "Luego vuelve a abrir «Transmitir radio».", error=True)
            if not mixxx_running():
                launch_mixxx()
            return 1
        if caster_stats(caster) is None:
            # Puede estar apagado o ser un corte de red: se intenta igual y Mixxx dirá si falla
            print("Aviso: no se pudo comprobar el servidor de Caster.fm; se intenta igualmente.", flush=True)

    if not mixxx_running():
        reset_broadcast_flag()
        launch_mixxx()

    item = None
    deadline = time.time() + 120
    while time.time() < deadline:
        dismiss_startup_dialogs()
        items = find_all("menu item", MENU_BROADCAST)
        if items:
            item = items[0]
            break
        time.sleep(1)
    if item is None:
        notify("Mixxx no terminó de abrir a tiempo. Activa la transmisión con Ctrl+L.", error=True)
        return 1
    time.sleep(2)  # que termine de cargar el motor de audio
    dismiss_startup_dialogs()
    dismiss_old_errors()

    if is_checked(item):          # marcado pero quizá sin conectar: apagar y volver a encender
        press(item)
        time.sleep(1.5)
    press(item)

    # Comprobar resultado
    for _ in range(15):
        time.sleep(1)
        errs = connection_errors()
        if errs:
            if caster:
                notify("Mixxx no pudo conectar con Caster.fm. Comprueba en el panel de Caster.fm "
                       "que el servidor esté «Online» (botón «Start Server») y la contraseña en Mixxx. "
                       "Detalle: " + errs[0], error=True)
                open_url(PANEL_CASTER)
            else:
                notify("Mixxx no pudo transmitir: " + errs[0], error=True)
            return 1
        if local:
            st = server_status()
            if st and st.get("al_aire"):
                notify("¡Al aire! Abre la radio en http://localhost:8000/ y pon música en Mixxx.")
                if "--abrir-pagina" in sys.argv:
                    subprocess.Popen(["xdg-open", "http://localhost:8000/"], start_new_session=True,
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
                return 0
        elif caster:
            if caster_on_air(caster) or (_ >= 8 and is_checked(item)):
                notify("¡Al aire en internet! Pon música en Mixxx. Tu radio: " + PAGINA_OFICIAL)
                if "--abrir-pagina" in sys.argv:
                    open_url(PAGINA_OFICIAL)
                return 0
        elif is_checked(item):
            if _ >= 5:
                notify("¡Al aire! Mixxx está transmitiendo a tu radio.")
                return 0
    if local:
        notify("Mixxx no llegó a conectar con el servidor de prueba. Prueba Ctrl+L en Mixxx.", error=True)
        return 1
    if caster:
        notify("Mixxx no llegó a conectar con Caster.fm. Revisa la contraseña en Mixxx "
               "(Preferencias → Transmisión en vivo) y que el servidor esté encendido.", error=True)
        return 1
    notify("Transmisión activada en Mixxx.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
