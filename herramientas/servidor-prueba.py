#!/usr/bin/env python3
"""
Servidor de radio DE PRUEBA (compatible con Icecast) para tu propio PC.

Sirve para comprobar todo sin cuenta en Zeno.fm:
    Mixxx  --transmite-->  este servidor (localhost:8000/radio)  -->  la página web

Uso:
    python3 herramientas/servidor-prueba.py

Datos para Mixxx (ya vienen configurados en el perfil "Prueba en mi PC"):
    Tipo: Icecast 2 | Servidor: localhost | Puerto: 8000 | Montaje: /radio
    Usuario: source | Contraseña: cualquiera (este servidor no la comprueba)

Solo escucha en este PC (127.0.0.1): nadie de fuera puede conectarse.
Para la radio real usa Zeno.fm; este servidor es solo para probar.
"""
import json
import mimetypes
import os
import queue
import socket
import threading
import time
from urllib.parse import urlparse, parse_qs

HOST = "127.0.0.1"
PORT = 8000
MOUNT = "/radio"
BURST = 64 * 1024  # audio que recibe al instante quien se conecta, para que empiece rápido
# Carpeta de la página web: si existe, se puede abrir en http://localhost:8000/
WEB_DIR = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "www"))
if not os.path.isdir(WEB_DIR):
    WEB_DIR = None

lock = threading.Lock()
state = {
    "source": None,          # socket del emisor (Mixxx)
    "content_type": "audio/mpeg",
    "name": "Radio de prueba",
    "title": "",
    "bytes": 0,
    "since": None,
}
listeners = set()            # colas de los oyentes
burst = bytearray()


def log(msg):
    print(time.strftime("%H:%M:%S"), msg, flush=True)


def read_headers(conn):
    data = b""
    while b"\r\n\r\n" not in data:
        chunk = conn.recv(4096)
        if not chunk:
            return None, None, None, b""
        data += chunk
        if len(data) > 65536:
            return None, None, None, b""
    head, rest = data.split(b"\r\n\r\n", 1)
    lines = head.decode("utf-8", "replace").split("\r\n")
    parts = lines[0].split(" ")
    method, path = parts[0].upper(), (parts[1] if len(parts) > 1 else "/")
    headers = {}
    for line in lines[1:]:
        if ":" in line:
            k, v = line.split(":", 1)
            headers[k.strip().lower()] = v.strip()
    return method, path, headers, rest


def send(conn, text):
    conn.sendall(text.encode("latin-1"))


def close_listener(q):
    """Avisa a un oyente de que termine (vaciando su cola si hace falta)."""
    try:
        while True:
            q.get_nowait()
    except queue.Empty:
        pass
    q.put_nowait(None)


def broadcast(data):
    global burst
    with lock:
        state["bytes"] += len(data)
        burst += data
        if len(burst) > BURST:
            del burst[: len(burst) - BURST]
        dead = []
        for q in listeners:
            try:
                q.put_nowait(data)
            except queue.Full:
                dead.append(q)  # oyente demasiado lento: lo soltamos
        for q in dead:
            listeners.discard(q)
            close_listener(q)


def source_stream(conn, headers, rest):
    """Lee el audio que envía Mixxx (admite cuerpo normal o 'chunked')."""
    chunked = "chunked" in headers.get("transfer-encoding", "").lower()
    buf = bytearray(rest)

    def recv_more():
        d = conn.recv(16384)
        if not d:
            raise ConnectionError
        buf.extend(d)

    while True:
        if not chunked:
            if buf:
                broadcast(bytes(buf))
                buf.clear()
            recv_more()
            continue
        while b"\r\n" not in buf:
            recv_more()
        line, _, remainder = bytes(buf).partition(b"\r\n")
        size = int(line.split(b";")[0].strip() or b"0", 16)
        buf[:] = remainder
        if size == 0:
            return
        while len(buf) < size + 2:
            recv_more()
        broadcast(bytes(buf[:size]))
        del buf[: size + 2]


def handle_source(conn, headers, rest):
    with lock:
        if state["source"] is not None:
            send(conn, "HTTP/1.0 403 Forbidden\r\n\r\nYa hay alguien transmitiendo")
            return
        state["source"] = conn
        state["content_type"] = headers.get("content-type", "audio/mpeg")
        state["name"] = headers.get("ice-name", state["name"])
        state["since"] = time.time()
        state["bytes"] = 0
        burst.clear()
    # Igual que Icecast: primero "100 Continue" (si lo piden) y después "200 OK"
    if headers.get("expect", "").lower() == "100-continue":
        send(conn, "HTTP/1.1 100 Continue\r\n\r\n")
    send(conn, "HTTP/1.0 200 OK\r\n\r\n")
    log(f"EN EL AIRE: el emisor se conectó ({state['content_type']})")
    log("  cabeceras: " + ", ".join(f"{k}={v}" for k, v in headers.items() if k != "authorization"))
    try:
        source_stream(conn, headers, rest)
    except (ConnectionError, OSError):
        pass
    finally:
        with lock:
            state["source"] = None
            state["title"] = ""
            for q in list(listeners):
                close_listener(q)
            listeners.clear()
        log("FUERA DEL AIRE: el emisor se desconectó")


def handle_listener(conn):
    with lock:
        if state["source"] is None:
            send(conn, "HTTP/1.0 404 Not Found\r\nContent-Type: text/plain\r\n"
                       "Access-Control-Allow-Origin: *\r\n\r\nNo hay nadie transmitiendo ahora")
            return
        q = queue.Queue(maxsize=512)
        if burst:
            q.put_nowait(bytes(burst))
        listeners.add(q)
        ctype = state["content_type"]
        name = state["name"]
        total = len(listeners)
    send(conn, "HTTP/1.0 200 OK\r\n"
               f"Content-Type: {ctype}\r\n"
               f"icy-name: {name}\r\n"
               "Cache-Control: no-cache, no-store\r\n"
               "Access-Control-Allow-Origin: *\r\n"
               "Connection: close\r\n\r\n")
    log(f"Oyente conectado (total: {total})")
    try:
        while True:
            data = q.get()
            if data is None:
                break
            conn.sendall(data)
    except OSError:
        pass
    finally:
        with lock:
            listeners.discard(q)
        log("Oyente desconectado")


def serve_file(conn, path):
    rel = path.lstrip("/") or "index.html"
    full = os.path.normpath(os.path.join(WEB_DIR, rel))
    if not full.startswith(WEB_DIR + os.sep) or not os.path.isfile(full):
        send(conn, "HTTP/1.0 404 Not Found\r\nContent-Type: text/plain\r\n\r\nNo encontrado")
        return
    ctype = mimetypes.guess_type(full)[0] or "application/octet-stream"
    if full.endswith(".webmanifest"):
        ctype = "application/manifest+json"
    with open(full, "rb") as f:
        body = f.read()
    send(conn, f"HTTP/1.0 200 OK\r\nContent-Type: {ctype}\r\nContent-Length: {len(body)}\r\n"
               "Cache-Control: no-cache\r\n\r\n")
    conn.sendall(body)


def handle(conn, addr):
    try:
        conn.settimeout(None)
        method, path, headers, rest = read_headers(conn)
        if not method:
            return
        url = urlparse(path)
        if method in ("SOURCE", "PUT") and url.path == MOUNT:
            handle_source(conn, headers, rest)
        elif method == "GET" and url.path == MOUNT:
            handle_listener(conn)
        elif method == "GET" and url.path == "/admin/metadata":
            song = parse_qs(url.query).get("song", [""])[0]
            with lock:
                state["title"] = song
            if song:
                log(f"Sonando: {song}")
            send(conn, "HTTP/1.0 200 OK\r\nContent-Type: text/xml\r\n\r\n"
                       "<?xml version=\"1.0\"?><iceresponse><message>Metadata update successful</message>"
                       "<return>1</return></iceresponse>")
        elif method == "GET" and url.path == "/estado":
            with lock:
                body = json.dumps({
                    "al_aire": state["source"] is not None,
                    "oyentes": len(listeners),
                    "sonando": state["title"],
                    "kb_recibidos": state["bytes"] // 1024,
                    "segundos_al_aire": int(time.time() - state["since"]) if state["source"] else 0,
                }, ensure_ascii=False)
            send(conn, "HTTP/1.0 200 OK\r\nContent-Type: application/json; charset=utf-8\r\n"
                       "Access-Control-Allow-Origin: *\r\n\r\n")
            conn.sendall(body.encode("utf-8"))
        elif method == "GET" and WEB_DIR:
            serve_file(conn, url.path)
        else:
            send(conn, "HTTP/1.0 404 Not Found\r\n\r\n")
    except OSError:
        pass
    finally:
        try:
            conn.close()
        except OSError:
            pass


def main():
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind((HOST, PORT))
    srv.listen(32)
    log(f"Servidor de prueba listo. Señal: http://localhost:{PORT}{MOUNT}")
    if WEB_DIR:
        log(f"Página de la radio: http://localhost:{PORT}/")
    log("Esperando a que Mixxx empiece a transmitir… (Ctrl+C para cerrar)")
    try:
        while True:
            conn, addr = srv.accept()
            threading.Thread(target=handle, args=(conn, addr), daemon=True).start()
    except KeyboardInterrupt:
        log("Servidor cerrado")


if __name__ == "__main__":
    main()
