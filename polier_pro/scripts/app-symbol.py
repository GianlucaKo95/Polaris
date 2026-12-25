# Erzeugt App-Symbole und Startbilder aus dem Zirkel mit Polarstern (siehe src/components/PolarisMarke.jsx).
# Aufruf aus polier_pro/: python3 scripts/app-symbol.py   (braucht: pip install cairosvg pillow)
import io, cairosvg
from PIL import Image, ImageDraw

DUNKEL, HELL, ORANGE_HELL, ORANGE = "#16181D", "#F5F5F2", "#F08A4B", "#C2410C"

def marke(k, cx, cy, linie, akzent):
    # Zirkel mit Polarstern als Griff (wie src/components/PolarisMarke.jsx); k = Pixel je Einheit, (cx, cy) = Kreismitte
    tx, ty = cx - 12 * k, cy - 12 * k
    return (f'<g transform="translate({tx} {ty}) scale({k})">'
            f'<path d="M15.2 3.9 A8.75 8.75 0 1 1 8.8 3.9" fill="none" stroke="{linie}" stroke-width="1.5"/>'
            f'<polygon points="12.00,-0.50 12.50,2.90 14.34,3.40 12.50,3.90 12.00,7.30 11.50,3.90 9.66,3.40 11.50,2.90" fill="{akzent}"/>'
            f'<path d="M12 6.4 V8.6" stroke="{akzent}" stroke-width="1.4"/><circle cx="12" cy="9.6" r="1.35" fill="{akzent}"/>'
            f'<path d="M11.4 10.8 L7.3 17.3 M12.6 10.8 L16.7 17.3" fill="none" stroke="{akzent}" stroke-width="1.7"/>'
            f'<path d="M7.3 17.3 L6.4 18.75" stroke="{linie}" stroke-width="1"/><polygon points="16.15,17.05 17.45,17.75 17.6,18.85" fill="{linie}"/></g>')

def png(svg, w, h):
    return Image.open(io.BytesIO(cairosvg.svg2png(bytestring=svg.encode(), output_width=w, output_height=h))).convert("RGBA")

def symbol(n=1024):
    s = f'<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect width="1024" height="1024" fill="{DUNKEL}"/>{marke(30, 512, 540, HELL, ORANGE_HELL)}</svg>'
    return png(s, n, n)

def vordergrund(n):  # adaptives Android-Symbol: Marke im sicheren Bereich, Hintergrund transparent
    s = f'<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080">{marke(19, 540, 560, HELL, ORANGE_HELL)}</svg>'
    return png(s, n, n)

def startbild(w, h):
    k = min(w, h) / 1024 * 16
    s = f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}"><rect width="{w}" height="{h}" fill="{HELL}"/>{marke(k, w / 2, h / 2, DUNKEL, ORANGE)}</svg>'
    return png(s, w, h).convert("RGB")

def rund(img):
    m = Image.new("L", img.size, 0); ImageDraw.Draw(m).ellipse((0, 0) + img.size, fill=255)
    out = Image.new("RGBA", img.size, (0, 0, 0, 0)); out.paste(img, (0, 0), m); return out

if __name__ == "__main__":
    import glob, os
    gross = symbol(1024)
    gross.convert("RGB").save("ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png")
    for n in (72, 96, 128, 144, 152, 192, 384, 512):
        gross.resize((n, n), Image.LANCZOS).save(f"public/icons/icon-{n}.png")
    for f in glob.glob("android/app/src/main/res/mipmap-*/ic_launcher.png"):
        n = Image.open(f).size[0]; gross.resize((n, n), Image.LANCZOS).save(f)
        rund(gross.resize((n, n), Image.LANCZOS)).save(f.replace("ic_launcher.png", "ic_launcher_round.png"))
        v = f.replace("ic_launcher.png", "ic_launcher_foreground.png"); m = Image.open(v).size[0]
        vordergrund(m).save(v)
    for f in glob.glob("android/app/src/main/res/drawable*/splash.png") + glob.glob("ios/App/App/Assets.xcassets/Splash.imageset/*.png"):
        w, h = Image.open(f).size; startbild(w, h).save(f)
    print("fertig")
