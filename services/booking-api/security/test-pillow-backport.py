"""Regression from upstream Pillow commit f1d7ae17507a9131ee5f7599dd045a6ef4d40e08."""
from io import BytesIO
from PIL import Image, ImageMath

minimum = Image.new("I", (1, 1), -(2**31))
negative_one = Image.new("I", (1, 1), -1)
division = ImageMath.lambda_eval(lambda args: args["M"] / args["N"], M=minimum, N=negative_one)
modulo = ImageMath.lambda_eval(lambda args: args["M"] % args["N"], M=minimum, N=negative_one)
if division.getpixel((0, 0)) != -(2**31):
    raise RuntimeError("Integer division regression failed")
if modulo.getpixel((0, 0)) != 0:
    raise RuntimeError("Integer modulo regression failed")
print("Pillow arithmetic regression passed")

# Verify the codecs used by native medical-file validation.
for format_name in ("JPEG", "PNG", "WEBP"):
    stream = BytesIO()
    Image.new("RGB", (2, 2), (10, 20, 30)).save(stream, format=format_name)
    stream.seek(0)
    with Image.open(stream) as image:
        image.verify()
    stream.seek(0)
    with Image.open(stream) as image:
        image.load()
        if image.format != format_name or image.size != (2, 2):
            raise RuntimeError("Image codec regression: " + format_name)
print("JPEG, PNG and WEBP regressions passed")
