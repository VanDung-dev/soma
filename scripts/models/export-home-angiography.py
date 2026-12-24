import sys
from PIL import Image

projection, destination = sys.argv[1:]
image = Image.open(projection).convert("L")
image = image.point(lambda value: max(0, min(255, round((value - 19) * 255 / 236))))
image.save(destination)
