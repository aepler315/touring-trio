#!/usr/bin/env python3
"""Bake the Pend Oreille panorama and west-bank geography. See docs/touring-trio-pend-oreille.md."""

import argparse
from hashlib import sha256
import json
from math import cos, radians
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter1d, map_coordinates
from scipy.signal import find_peaks
from shapely.geometry import LineString, shape
from shapely.ops import substring, transform


DEM_URL = ('https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1/TIFF/historical/'
           'n49w118/USGS_1_n49w118_20240918.tif')
HYDRO_URL = 'https://hydro.nationalmap.gov/arcgis/rest/services'
DEM_HASH = '3361ba02af8e1da99840660d83f06ce1529dcef079a18323a18e1f5ef3d742bd'
MOUTH_IDS = {
    '163953326': '163953326',  # Calispell
    '163951896': '163951896',  # Tacoma
    '{21D57F25-555F-481B-9CC8-B6B2C1FA4D6B}': '141465887',  # Ruby, older NHDPlus HR segment
    '163906697': '163906697',  # Big Muddy
    '163913610': '163913610',  # Cedar
}
RESERVOIR_ID = '141467468'
START_LAT, END_LAT = 48.320, 48.767
OBSERVER = (-117.18695, 48.57140)
EARTH_RADIUS_M = 6_371_008.8
DEGREE_M = EARTH_RADIUS_M * radians(1)
METRES_PER_LON_DEGREE = DEGREE_M * cos(radians(OBSERVER[1]))
ROUTE_SAMPLES = 701
CONTEXT_SAMPLES = 150


def feature_query(layer, **params):
    return f'{HYDRO_URL}/{layer}/query?{urlencode(params)}'


def id_filter(ids):
    return f'permanent_identifier IN ({", ".join(repr(value) for value in ids)})'


def source_inputs(cache):
    # Pin the retired hydrography service's response bytes so a service edit cannot silently alter this route.
    sources = {
        'dem-pinned.tif': (DEM_URL, DEM_HASH),
        'river-pinned.geojson': (
            feature_query('nhd/MapServer/9', f='geojson', where=f"permanent_identifier = '{RESERVOIR_ID}'",
                          outFields='permanent_identifier', outSR=4326),
            '848e24e26359da7b3df8068d24721026946fcb12b69a35c23040b14afec28541',
        ),
        'mouths-pinned.geojson': (
            feature_query('nhd/MapServer/6', f='geojson', where=id_filter(MOUTH_IDS),
                          outFields='gnis_name,permanent_identifier', outSR=4326),
            '67904f28b2865d3a10a5907e2d7774df8f2ac28258f482b8c505720444e85da3',
        ),
        'nhdplus.json': (
            feature_query('NHDPlus_HR/MapServer/3', f='json', returnGeometry='false',
                          outFields='permanent_identifier,gnis_name,totdasqkm,divdasqkm,streamorde,ftype',
                          where=id_filter(MOUTH_IDS)),
            'e6b6a6edcb07cf8ef033bfbc77a1192c32601cbac420ce01569f895b0b100a6e',
        ),
        'ruby-plus.geojson': (
            feature_query('NHDPlus_HR/MapServer/3', f='geojson',
                          outFields='permanent_identifier,gnis_name,totdasqkm,divdasqkm,streamorde,ftype',
                          geometryType='esriGeometryEnvelope', geometry='-117.35,48.553,-117.34,48.558',
                          inSR=4326, outSR=4326, where="gnis_name = 'Ruby Creek'"),
            '68983e30d74ef98b5d18f8a136a6c07878b12f019d4e1e44ab6ecb37e6db246c',
        ),
    }
    for name, (url, checksum) in sources.items():
        path = cache / name
        if path.exists():
            contents = path.read_bytes()
        else:
            print(f'Downloading {name}', flush=True)
            with urlopen(url, timeout=120) as response:
                contents = response.read()
        if sha256(contents).hexdigest() != checksum:
            raise ValueError(f'{name} differs from the pinned source')
        if not path.exists():
            path.write_bytes(contents)


def local_metres(lon, lat, _height=None):
    return ((np.asarray(lon) - OBSERVER[0]) * METRES_PER_LON_DEGREE,
            (np.asarray(lat) - OBSERVER[1]) * DEGREE_M)


def lon_lat(x, y):
    return OBSERVER[0] + x / METRES_PER_LON_DEGREE, OBSERVER[1] + y / DEGREE_M


def load_json(path):
    return json.loads(path.read_text(encoding='utf-8'))


class Elevation:
    def __init__(self, path):
        with Image.open(path) as image:
            self.heights = np.array(image, dtype=np.float64)
            self.dx, self.dy, _ = image.tag_v2[33550]
            _, _, _, self.west, self.north, _ = image.tag_v2[33922]
        self.heights[self.heights < -1000] = np.nan

    def sample(self, x, y):
        longitude, latitude = lon_lat(x, y)
        row = (self.north - latitude) / self.dy - 0.5
        col = (longitude - self.west) / self.dx - 0.5
        return map_coordinates(self.heights, [row, col], order=1, mode='constant', cval=np.nan)


def west_bank(reservoir):
    ring = LineString(reservoir.exterior)
    marks = []
    for latitude in (START_LAT, END_LAT):
        _, y = local_metres(OBSERVER[0], latitude)
        intersections = ring.intersection(LineString([(-70_000, y), (20_000, y)]))
        marks.append(ring.project(min(intersections.geoms, key=lambda point: point.x)))

    # The ring may wrap at its vertex of origin. Compare both complete arcs.
    start, end = sorted(marks)
    direct = substring(ring, start, end)
    split = [*substring(ring, end, ring.length).coords, *substring(ring, 0, start).coords[1:]]
    wrapped = LineString(split)
    bank = min((direct, wrapped), key=lambda arc: arc.length)
    if bank.coords[0][1] > bank.coords[-1][1]:
        bank = bank.reverse()
    return bank


def creek_mouths(cache, reservoir, bank):
    source = load_json(cache / 'nhdplus.json')['features']
    ruby = load_json(cache / 'ruby-plus.geojson')['features']
    drainage = {row['permanent_identifier']: row['totdasqkm']
                for row in [*(item['attributes'] for item in source), *(item['properties'] for item in ruby)]}
    creeks = []
    for item in load_json(cache / 'mouths-pinned.geojson')['features']:
        attrs = item['properties']
        line = transform(local_metres, shape(item['geometry']))
        # Use the geographic intersection first so the original NHD vertices coincide exactly.
        shore = shape(item['geometry']).intersection(reservoir.boundary)
        if shore.geom_type != 'Point' or shore.is_empty:
            raise ValueError(f'Unmatched shoreline for {attrs["gnis_name"]}')
        longitude, latitude = shore.coords[0]
        mouth = transform(local_metres, shore)
        if bank.distance(mouth) > 2 or line.distance(mouth) > 2:
            raise ValueError(f'{attrs["gnis_name"]} is outside the west-bank route')
        area = drainage[MOUTH_IDS[attrs['permanent_identifier']]]
        # Castro–Jackson Western Cordillera drainage-area model, with US customary units converted here.
        width = 0.3048 * 9.40 * (area / 2.58998811) ** 0.42
        creeks.append(dict(name=attrs['gnis_name'], position=round(bank.project(mouth) / bank.length, 5),
                           widthM=round(width, 1), lonLat=[round(longitude, 6), round(latitude, 6)]))
    return sorted(creeks, key=lambda creek: creek['position'])


def bank_samples(bank):
    return np.array([bank.interpolate(fraction, normalized=True).coords[0]
                     for fraction in np.linspace(0, 1, ROUTE_SAMPLES)]).T


def bank_spurs(elevation, bank, x, y):
    # Relief persists across three transects landward; river-bottom and reservoir coves do not set the crest.
    heights = np.array([elevation.sample(x - offset, y) for offset in (700, 1200, 1700)])
    spacing = bank.length / (ROUTE_SAMPLES - 1)
    profile = gaussian_filter1d(heights.mean(axis=0), sigma=260 / spacing)
    peaks, props = find_peaks(profile, prominence=55, distance=2600 / spacing, width=350 / spacing)
    spurs = []
    for index, peak in enumerate(peaks):
        spurs.append(dict(position=round(float(peak) / (ROUTE_SAMPLES - 1), 5),
                          widthM=round(float(props['widths'][index]) * spacing),
                          reliefM=round(float(props['prominences'][index]))))
    return spurs


def skyline_layers(elevation, x, y, bank_length):
    sample_spacing = bank_length / (ROUTE_SAMPLES - 1)
    angles = np.unwrap(np.arctan2(x, y))
    angles = gaussian_filter1d(angles, sigma=900 / sample_spacing)
    # Small bank folds do not make the view swing backward when the performers walk past them.
    angles = np.maximum.accumulate(angles)
    step = (angles[-1] - angles[0]) / (ROUTE_SAMPLES - 1)
    context = np.arange(1, CONTEXT_SAMPLES + 1) * step
    angles = np.concatenate((angles[0] - context[::-1], angles, angles[-1] + context))
    shore_distance = gaussian_filter1d(np.hypot(x, y), sigma=900 / sample_spacing)
    shore_distance = np.pad(shore_distance, CONTEXT_SAMPLES, mode='edge')

    # Each bearing starts at the far bank. The local range and the terrain behind it use disjoint depth intervals.
    distance = np.arange(5_000, 56_001, 40)[None, :]
    x = np.sin(angles[:, None]) * distance
    y = np.cos(angles[:, None]) * distance
    ground = elevation.sample(x, y)
    eye = float(elevation.sample(np.array([0.]), np.array([0.]))[0]) + 2
    arc = distance / EARTH_RADIUS_M
    vertical = (EARTH_RADIUS_M + ground) * np.cos(arc) - (EARTH_RADIUS_M + eye)
    horizontal = (EARTH_RADIUS_M + ground) * np.sin(arc)
    apparent = np.degrees(np.arctan2(vertical, horizontal))
    shore = shore_distance[:, None] - 125
    divide = shore + 11_000
    near = np.nanmax(np.where((distance >= shore) & (distance < divide), apparent, np.nan), axis=1)
    far = np.nanmax(np.where(distance >= divide, apparent, np.nan), axis=1)
    if not (np.isfinite(near).all() and np.isfinite(far).all()):
        raise ValueError('Missing DEM coverage in the panorama')
    return near, far, eye


def array_js(values):
    return (',\n'.join('    ' + ', '.join(f'{value:.3f}' for value in values[start:start + 14])
                      for start in range(0, len(values), 14)))


def write_module(path, bank, creeks, spurs, near, far, eye):
    route_fields = dict(id='pend-oreille-valley', caption='Pend Oreille River · Box Canyon Reservoir, Washington',
                        sourceChecksum=DEM_HASH, routeLengthM=round(bank.length),
                        observer=dict(lonLat=list(OBSERVER), elevationM=round(eye, 1)),
                        panStart01=CONTEXT_SAMPLES / (len(near) - 1),
                        panEnd01=1 - CONTEXT_SAMPLES / (len(near) - 1), creeks=creeks, spurs=spurs)
    # Format generated data as readable fixed-width JavaScript; the browser imports it with no source requests.
    fields = json.dumps(route_fields, indent=2, ensure_ascii=False).splitlines()[1:-1]
    fields[-1] += ','
    data = ('// Generated by tools/terrain/bake-pend-oreille.py. Terrain and hydrography by USGS.\n'
            'export const PEND_OREILLE_VALLEY = Object.freeze({\n' + '\n'.join(fields) + '\n'
            f'  nearSkyline: [\n{array_js(near)},\n  ],\n'
            f'  farSkyline: [\n{array_js(far)},\n  ],\n'
            '});\n')
    path.write_text(data, encoding='utf-8', newline='\n')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--cache', type=Path, default=Path('.terrain-cache/pend-oreille'))
    parser.add_argument('--out', type=Path, default=Path('src/world/terrain/pendOreilleValley.js'))
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    source_inputs(args.cache)
    elevation = Elevation(args.cache / 'dem-pinned.tif')
    reservoir = shape(load_json(args.cache / 'river-pinned.geojson')['features'][0]['geometry'])
    bank = west_bank(transform(local_metres, reservoir))
    x, y = bank_samples(bank)
    creeks = creek_mouths(args.cache, reservoir, bank)
    spurs = bank_spurs(elevation, bank, x, y)
    near, far, eye = skyline_layers(elevation, x, y, bank.length)
    write_module(args.out, bank, creeks, spurs, near, far, eye)


if __name__ == '__main__':
    main()
