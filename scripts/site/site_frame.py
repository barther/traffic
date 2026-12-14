"""The site local frame "sweetwater-site/1" and the grids laid over it.

x = east metres, y = north metres from the origin, measured on the WGS84 ellipsoid by an azimuthal
equidistant projection about the origin. There is no rotation and no map-projection scale: one unit
is one metre on the ground at the origin (the scale error of the projection at the 453 m corner of
the extent is below one part per million). z = NAVD88 metres as delivered by the lidar.

Longitude/latitude are taken as delivered by each source (NAD83-family for USGS lidar and NAIP,
WGS84 for OpenStreetMap). No datum shift is applied between them; the realisations differ by about
1 m in the conterminous US, which is a stated limitation of every cross-source comparison here.
"""

from __future__ import annotations

import numpy as np
import pyproj

FRAME_ID = "sweetwater-site/1"
ORIGIN_LON = -84.66090
ORIGIN_LAT = 33.79420
PROJ4 = "+proj=aeqd +lat_0=33.7942 +lon_0=-84.6609 +datum=WGS84 +units=m"

# Full site extent and the two inner windows, metres in the local frame.
EXTENT = (-320.0, -320.0, 320.0, 320.0)  # xmin, ymin, xmax, ymax
CORE = (-160.0, -160.0, 160.0, 160.0)  # fine terrain grid
PAVEMENT_CORE = (-200.0, -200.0, 200.0, 200.0)  # pavement classification

_LOCAL = pyproj.CRS.from_proj4(PROJ4)
_GEODETIC = pyproj.CRS.from_proj4("+proj=longlat +datum=WGS84 +no_defs")
_TO_LOCAL = pyproj.Transformer.from_crs(_GEODETIC, _LOCAL, always_xy=True)
_TO_GEODETIC = pyproj.Transformer.from_crs(_LOCAL, _GEODETIC, always_xy=True)
# Spherical Web Mercator inverse, exactly as EPSG:3857 defines it (no datum operation).
_MERC = pyproj.Proj("+proj=merc +a=6378137 +b=6378137 +lat_ts=0 +lon_0=0 +x_0=0 +y_0=0 +k=1 +units=m +no_defs")


def lonlat_to_local(lon, lat):
    """Geodetic degrees -> local metres (east, north)."""
    x, y = _TO_LOCAL.transform(np.asarray(lon, dtype=np.float64), np.asarray(lat, dtype=np.float64))
    return x, y


def local_to_lonlat(x, y):
    """Local metres -> geodetic degrees (lon, lat)."""
    lon, lat = _TO_GEODETIC.transform(np.asarray(x, dtype=np.float64), np.asarray(y, dtype=np.float64))
    return lon, lat


def webmercator_to_lonlat(mx, my):
    lon, lat = _MERC(np.asarray(mx, dtype=np.float64), np.asarray(my, dtype=np.float64), inverse=True)
    return lon, lat


def lonlat_to_webmercator(lon, lat):
    mx, my = _MERC(np.asarray(lon, dtype=np.float64), np.asarray(lat, dtype=np.float64))
    return mx, my


def webmercator_to_local(mx, my):
    lon, lat = webmercator_to_lonlat(mx, my)
    return lonlat_to_local(lon, lat)


def projected_to_local(crs, px, py):
    """Any projected CRS -> its own geodetic lon/lat (no datum shift) -> local metres."""
    crs = pyproj.CRS.from_user_input(crs)
    to_geo = pyproj.Transformer.from_crs(crs, crs.geodetic_crs, always_xy=True)
    lon, lat = to_geo.transform(np.asarray(px, dtype=np.float64), np.asarray(py, dtype=np.float64))
    return lonlat_to_local(lon, lat)


def local_to_projected(crs, x, y):
    crs = pyproj.CRS.from_user_input(crs)
    from_geo = pyproj.Transformer.from_crs(crs.geodetic_crs, crs, always_xy=True)
    lon, lat = local_to_lonlat(x, y)
    return from_geo.transform(lon, lat)


class Grid:
    """A north-up raster over a rectangle of the local frame.

    Row 0 is the NORTH edge, column 0 the WEST edge; cell (row, col) covers
    x in [xmin + col*cell, xmin + (col+1)*cell), y in (ymax - (row+1)*cell, ymax - row*cell].
    Values are for the cell centre.
    """

    def __init__(self, bounds, cell):
        self.xmin, self.ymin, self.xmax, self.ymax = (float(v) for v in bounds)
        self.cell = float(cell)
        self.ncols = int(round((self.xmax - self.xmin) / self.cell))
        self.nrows = int(round((self.ymax - self.ymin) / self.cell))

    @property
    def shape(self):
        return (self.nrows, self.ncols)

    def index(self, x, y):
        """Row/col of points and a mask of those inside the grid."""
        col = np.floor((np.asarray(x) - self.xmin) / self.cell).astype(np.int64)
        row = np.floor((self.ymax - np.asarray(y)) / self.cell).astype(np.int64)
        inside = (col >= 0) & (col < self.ncols) & (row >= 0) & (row < self.nrows)
        return row, col, inside

    def centres(self):
        xs = self.xmin + (np.arange(self.ncols) + 0.5) * self.cell
        ys = self.ymax - (np.arange(self.nrows) + 0.5) * self.cell
        return xs, ys

    def world_file(self):
        """ESRI world file lines (pixel-centre convention) in local metres."""
        return "\n".join(
            f"{v:.6f}"
            for v in (self.cell, 0.0, 0.0, -self.cell, self.xmin + self.cell / 2, self.ymax - self.cell / 2)
        ) + "\n"

    def describe(self):
        return {
            "xmin": self.xmin,
            "ymin": self.ymin,
            "xmax": self.xmax,
            "ymax": self.ymax,
            "cellSize": self.cell,
            "ncols": self.ncols,
            "nrows": self.nrows,
            "rowOrder": "row 0 is the north edge (y = ymax); rows run north to south",
            "colOrder": "column 0 is the west edge (x = xmin); columns run west to east",
            "cellCentre": "x = xmin + (col + 0.5) * cellSize, y = ymax - (row + 0.5) * cellSize",
        }
