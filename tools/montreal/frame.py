"""The world frame of the Montréal map, the same numbers as SHEETS.montreal in src/shared/sheets.ts: metres, x along Sainte-Catherine towards the east, z towards the river."""
import math
import numpy as np
from pyproj import Transformer

LAT0, LON0, BEARING = 45.5017, -73.5690, -57.0
MIN_X, MAX_X, MIN_Z, MAX_Z = -1600, 2080, -1720, 1160
_D = math.pi / 180
M_LAT = 111132.92 - 559.82 * math.cos(2 * LAT0 * _D) + 1.175 * math.cos(4 * LAT0 * _D)
M_LON = 111412.84 * math.cos(LAT0 * _D) - 93.5 * math.cos(3 * LAT0 * _D)
_S, _C = math.sin(BEARING * _D), math.cos(BEARING * _D)
_ll = Transformer.from_crs(32188, 4326, always_xy=True)

def world(lon, lat):
    e, n = (np.asarray(lon) - LON0) * M_LON, (np.asarray(lat) - LAT0) * M_LAT
    return e * _C - n * _S, -(e * _S + n * _C)
def from_mtm(x, y):
    """City survey metres (EPSG:32188) to world x, z."""
    return world(*_ll.transform(x, y))
