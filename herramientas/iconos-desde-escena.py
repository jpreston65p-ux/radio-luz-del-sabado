# Crea los iconos de la app y las imágenes de respaldo a partir de fotos de la escena 3D.
# Uso: python3 herramientas/iconos-desde-escena.py <carpeta-con-capturas>
# Las capturas se sacan abriendo www/prueba-escena.html?captura=ancho|alto|icono en este PC.
import sys, os, glob
from PIL import Image, ImageDraw

src = sys.argv[1]
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
NOCHE = (26, 17, 29)

def save_jpg(name, out):
    Image.open(os.path.join(src, name)).convert("RGB").save(out, quality=80, optimize=True, progressive=True)

save_jpg("ancho-dusk.png", os.path.join(root, "www/img/atardecer-ancho.jpg"))
save_jpg("alto-dusk.png", os.path.join(root, "www/img/atardecer-alto.jpg"))

art = Image.open(os.path.join(src, "icono-dusk.png")).convert("RGB").crop((120, 150, 994, 1024))

def icon(size, shape="rounded"):
    im = art.resize((size, size), Image.LANCZOS).convert("RGBA")
    if shape == "square":
        return im
    m = Image.new("L", (size * 4, size * 4), 0); d = ImageDraw.Draw(m)
    if shape == "round": d.ellipse([0, 0, size * 4 - 1, size * 4 - 1], fill=255)
    else: d.rounded_rectangle([0, 0, size * 4 - 1, size * 4 - 1], radius=int(size * 4 * 0.22), fill=255)
    im.putalpha(m.resize((size, size), Image.LANCZOS))
    return im

w = os.path.join(root, "www/icons")
icon(192).save(f"{w}/icon-192.png"); icon(512).save(f"{w}/icon-512.png")
icon(512, "square").save(f"{w}/icon-maskable-512.png")
icon(1024, "square").save(os.path.join(root, "assets/icon-1024.png"))
res = os.path.join(root, "android-res")
for name, px in {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}.items():
    p = os.path.join(res, f"mipmap-{name}")
    icon(px).save(f"{p}/ic_launcher.png"); icon(px, "round").save(f"{p}/ic_launcher_round.png")
    icon(int(px * 2.25), "square").save(f"{p}/ic_launcher_foreground.png")
open(os.path.join(res, "values", "ic_launcher_background.xml"), "w").write(
    '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#1A111D</color>\n</resources>\n')
big = icon(1024)
for f in glob.glob(os.path.join(res, "drawable*", "splash.png")):
    W, H = Image.open(f).size
    img = Image.new("RGB", (W, H), NOCHE); s = int(min(W, H) * 0.42)
    ic = big.resize((s, s), Image.LANCZOS); img.paste(ic, ((W - s) // 2, (H - s) // 2), ic); img.save(f)
print("listo")
