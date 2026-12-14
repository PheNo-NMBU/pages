"""Write the small test images in tests/fixtures. Needs Pillow, tifffile and numpy.

The picture is the same in every file: a colour ramp with a marked corner, 150 x 110 pixels,
placed at E 600000, N 6615110 with 0.5 m pixels in EPSG 25832.
Run: python dev/make-fixtures.py
"""
import os

import numpy as np
import tifffile
from PIL import Image

OUT = os.path.join(os.path.dirname(__file__), '..', 'tests', 'fixtures')
W, H = 150, 110
GEO = dict(scale=(0.5, 0.5, 0.0), tie=(0.0, 0.0, 0.0, 600000.0, 6615110.0, 0.0))


def picture():
    y, x = np.mgrid[0:H, 0:W]
    img = np.stack([(x * 255 // (W - 1)), (y * 255 // (H - 1)), ((x + y) % 256)], axis=-1).astype('uint8')
    img[0:10, 0:10] = (255, 0, 0)        # top-left marker
    img[H - 10:H, W - 10:W] = (0, 0, 255)  # bottom-right marker
    return img


def geokeys(epsg):
    # version 1.1.0, 3 keys: model type projected, raster pixel-is-area, projected CRS code
    return (1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, epsg)


def extratags(epsg=25832, nodata=None):
    tags = [(33550, 'd', 3, GEO['scale'], False), (33922, 'd', 6, GEO['tie'], False)]
    if epsg:
        tags.append((34735, 'H', 16, geokeys(epsg), False))
    if nodata is not None:
        tags.append((42113, 's', 0, str(nodata), False))
    return tags


def main():
    os.makedirs(OUT, exist_ok=True)
    img = picture()
    p = lambda n: os.path.join(OUT, n)
    tifffile.imwrite(p('strips-none.tif'), img, rowsperstrip=16, extratags=extratags(), photometric='rgb')
    tifffile.imwrite(p('tiles-deflate.tif'), img, tile=(64, 64), compression='zlib', extratags=extratags(), photometric='rgb')
    tifffile.imwrite(p('tiles-deflate-predictor.tif'), img, tile=(64, 64), compression='zlib', predictor=True, extratags=extratags(), photometric='rgb')
    tifffile.imwrite(p('bigtiff-tiles.tif'), img, tile=(64, 64), bigtiff=True, extratags=extratags(), photometric='rgb')
    tifffile.imwrite(p('big-endian.tif'), img, rowsperstrip=32, byteorder='>', extratags=extratags(), photometric='rgb')
    rgba = np.dstack([img, np.full((H, W), 255, 'uint8')])
    rgba[:, :20, 3] = 0   # transparent left edge
    tifffile.imwrite(p('rgba-tiles.tif'), rgba, tile=(64, 64), compression='zlib', extratags=extratags(), photometric='rgb', extrasamples=['unassalpha'])
    nd = img.copy()
    nd[40:60, 40:60] = 0
    tifffile.imwrite(p('nodata.tif'), nd, rowsperstrip=16, extratags=extratags(nodata=0), photometric='rgb')
    tifffile.imwrite(p('no-crs.tif'), img, rowsperstrip=16, extratags=extratags(epsg=None), photometric='rgb')
    tifffile.imwrite(p('no-position.tif'), img, rowsperstrip=16, photometric='rgb')
    tifffile.imwrite(p('grey.tif'), img[:, :, 0], rowsperstrip=16, extratags=extratags(), photometric='minisblack')
    tifffile.imwrite(p('sixteen-bit.tif'), img.astype('uint16') * 257, rowsperstrip=16, extratags=extratags(), photometric='rgb')
    tifffile.imwrite(p('one-strip.tif'), img, rowsperstrip=H, extratags=extratags(), photometric='rgb')
    # written by libtiff through Pillow: LZW, PackBits and JPEG as other programs write them
    pil = Image.fromarray(img)
    pil.save(p('strips-lzw.tif'), compression='tiff_lzw')
    pil.save(p('strips-packbits.tif'), compression='packbits')
    pil.save(p('strips-jpeg.tif'), compression='jpeg', quality=95)
    # the same through libtiff with position tags, so JPEG and LZW decoding can be checked on the map
    geo = {33550: GEO['scale'], 33922: GEO['tie'], 34735: geokeys(25832)}
    pil.save(p('geo-jpeg.tif'), compression='jpeg', quality=95, tiffinfo=geo)
    pil.save(p('geo-lzw.tif'), compression='tiff_lzw', tiffinfo=geo)
    tifffile.imwrite(p('wgs84-utm.tif'), img, tile=(64, 64), compression='zlib', extratags=extratags(epsg=32632), photometric='rgb')
    noisy = Image.fromarray(np.random.default_rng(1).integers(0, 256, (H, W, 3), dtype='uint8'))
    noisy.save(p('noise-lzw.tif'), compression='tiff_lzw')   # fills the LZW table: all code widths
    np.save(p('noise.npy'), np.asarray(noisy))
    # as GDAL writes a file with overviews: the picture, then two smaller copies of it in later directories
    with tifffile.TiffWriter(p('overviews.tif')) as tw:
        tw.write(img, tile=(64, 64), compression='zlib', extratags=extratags(), photometric='rgb')
        for step in (2, 4):
            tw.write(img[::step, ::step], tile=(64, 64), compression='zlib', photometric='rgb', subfiletype=1)
    for f in sorted(os.listdir(OUT)):
        print(f, os.path.getsize(os.path.join(OUT, f)))


if __name__ == '__main__':
    main()
