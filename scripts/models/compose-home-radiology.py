from pathlib import Path

from PIL import Image, ImageDraw

home = Path("apps/web/public/home")
angiography = Image.open(home / "angiography.png").convert("RGB")
heart = Image.open(home / "radiology.png").convert("RGBA")

scale = 3
canvas = Image.new("RGBA", (640 * scale, 640 * scale))
scan_size = 345 * scale
frame = Image.new("RGBA", (scan_size + 6 * scale, scan_size + 6 * scale))
ImageDraw.Draw(frame).rounded_rectangle(
    (0, 0, frame.width - 1, frame.height - 1),
    radius=16 * scale, fill=(8, 9, 10, 255), outline=(83, 88, 90, 255),
    width=2 * scale,
)
scan = angiography.resize((scan_size, scan_size), Image.Resampling.LANCZOS).convert("RGBA")
mask = Image.new("L", scan.size)
ImageDraw.Draw(mask).rounded_rectangle(
    (0, 0, scan_size - 1, scan_size - 1), radius=13 * scale, fill=255,
)
frame.paste(scan, (3 * scale, 3 * scale), mask)
canvas.alpha_composite(frame, (92 * scale, 112 * scale))

heart = heart.crop(heart.getchannel("A").getbbox())
heart_scale = scan_size / heart.width
heart = heart.resize(
    (round(heart.width * heart_scale), round(heart.height * heart_scale)),
    Image.Resampling.LANCZOS,
)
scan_x = (92 + 3) * scale
scan_y = (112 + 3) * scale
canvas.alpha_composite(heart, (
    scan_x + scan_size // 2,
    scan_y + scan_size // 2,
))
art = canvas.crop(canvas.getchannel("A").getbbox())
fit = 590 * scale / max(art.size)
art = art.resize((round(art.width * fit), round(art.height * fit)), Image.Resampling.LANCZOS)
cover = Image.new("RGBA", (640 * scale, 640 * scale))
cover.alpha_composite(art, ((cover.width - art.width) // 2, (cover.height - art.height) // 2))
cover.resize((640, 640), Image.Resampling.LANCZOS).save(home / "radiology-cover.png")
