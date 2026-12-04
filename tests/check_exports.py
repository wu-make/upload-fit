"""Independently render each browser's downloaded PDFs with Poppler and Pillow."""
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from PIL import Image, ImageStat


def render(pdf, page, dest):
    subprocess.run(["pdftoppm", "-png", "-singlefile", "-f", str(page),
                    "-l", str(page), "-scale-to", "300", str(pdf), str(dest)], check=True)
    with Image.open(dest.with_suffix(".png")) as image:
        return image.convert("RGB")


def main():
    results = Path("test-results")
    with TemporaryDirectory() as directory:
        dest = Path(directory) / "page"
        for kind in ("sorted", "mixed", "compressed"):
            files = list(results.glob("*/" + kind + ".pdf"))
            if len(files) != 3:
                raise AssertionError(f"Expected exports from all three browsers: {kind}, got {len(files)}")
            for pdf in files:
                first = render(pdf, 1, dest)
                if kind == "sorted":
                    for index, channel in ((1, 2), (2, 0)):
                        page = render(pdf, index, dest)
                        color = page.getpixel((page.width // 2, page.height // 2))
                        assert color[channel] > 245 and sum(color) - color[channel] < 10, (pdf, color)
                elif kind == "mixed":
                    text = subprocess.check_output(["pdftotext", "-f", "2", "-l", "2", str(pdf), "-"])
                    assert b"UploadFit order check" in text, pdf
                    second = render(pdf, 2, dest)
                    assert second.convert("L").getextrema()[0] < 180, pdf
                else:
                    assert pdf.stat().st_size < 80000, pdf
                    assert max(ImageStat.Stat(first).stddev) > 5, pdf
                print(kind, pdf.stat().st_size, "bytes OK")


if __name__ == "__main__":
    main()
