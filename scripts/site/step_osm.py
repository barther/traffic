"""OpenStreetMap extract for the extent (ODbL 1.0).

One request to the OSM editing API's map call for the bounding box of the extent (plus a margin so that
ways are not cut at the edge); the XML is cached and hashed. Ways are converted node by node to the local
frame (OSM longitude/latitude is WGS84; no datum shift is applied) and written whole, not clipped.
"""

from __future__ import annotations

import hashlib
import json
import re
import xml.etree.ElementTree as ET

import numpy as np

from site_frame import EXTENT, FRAME_ID, ORIGIN_LAT, ORIGIN_LON, PROJ4, local_to_lonlat, lonlat_to_local

API = "https://api.openstreetmap.org/api/0.6/map"
MARGIN = 60.0
ATTRIBUTION = "© OpenStreetMap contributors"
LICENCE = (
    "Open Data Commons Open Database License (ODbL) 1.0, https://www.openstreetmap.org/copyright . Attribution "
    "'© OpenStreetMap contributors' must be kept wherever this data or anything derived from it is shown. Share-alike: a "
    "database derived from this extract (including this file, which is a derivative database) may only be distributed under "
    "the ODbL; works produced from it (images, a rendered scene) need the attribution but not the same licence."
)
ROAD_TAGS = ("name", "ref", "highway", "lanes", "lanes:forward", "lanes:backward", "turn:lanes", "turn:lanes:forward",
             "turn:lanes:backward", "oneway", "maxspeed", "surface", "width", "bridge", "tunnel", "layer", "service",
             "sidewalk", "cycleway", "lit", "junction", "access", "destination", "old_ref", "tiger:name_base", "tiger:reviewed")


def _bbox():
    x0, y0, x1, y1 = EXTENT
    xs = np.array([x0 - MARGIN, x1 + MARGIN, x0 - MARGIN, x1 + MARGIN])
    ys = np.array([y0 - MARGIN, y0 - MARGIN, y1 + MARGIN, y1 + MARGIN])
    lon, lat = local_to_lonlat(xs, ys)
    return round(float(lon.min()), 6), round(float(lat.min()), 6), round(float(lon.max()), 6), round(float(lat.max()), 6)


def _line(way, nodes):
    pts = [nodes[n] for n in way["nodes"] if n in nodes]
    return [[round(p[0], 2), round(p[1], 2)] for p in pts]


def _touches_extent(line, pad=0.0):
    x0, y0, x1, y1 = EXTENT
    return any(x0 - pad <= x <= x1 + pad and y0 - pad <= y <= y1 + pad for x, y in line)


def run(cache, log):
    bbox = _bbox()
    url = f"{API}?bbox={bbox[0]},{bbox[1]},{bbox[2]},{bbox[3]}"
    path = cache.fetch("osm/map.osm.xml", url)
    entry = cache.entry("osm/map.osm.xml")
    # The response header names the server process that answered, so the file hash changes on every download even when
    # the map data is the same. contentSha256 is the hash with that one attribute removed: it changes only with the data.
    content_sha = hashlib.sha256(re.sub(rb' generator="[^"]*"', b"", path.read_bytes(), count=1)).hexdigest()
    previous = cache.data_dir / "osm.json"
    if previous.exists():
        m = re.search(r'"contentSha256":"([0-9a-f]{64})"', previous.read_text())
        if m and m.group(1) != content_sha:
            log("osm: NOTE the map data differs from the extract the committed osm.json was built from; review the new outputs")
    root = ET.parse(path).getroot()

    nodes, node_tags, node_meta = {}, {}, {}
    for n in root.iter("node"):
        nid = int(n.get("id"))
        x, y = lonlat_to_local(float(n.get("lon")), float(n.get("lat")))
        nodes[nid] = (float(x), float(y))
        node_meta[nid] = {"version": int(n.get("version", 0)), "timestamp": n.get("timestamp")}
        tags = {t.get("k"): t.get("v") for t in n.findall("tag")}
        if tags:
            node_tags[nid] = tags
    ways = []
    for w in root.iter("way"):
        ways.append({
            "id": int(w.get("id")),
            "version": int(w.get("version", 0)),
            "timestamp": w.get("timestamp"),
            "nodes": [int(nd.get("ref")) for nd in w.findall("nd")],
            "tags": {t.get("k"): t.get("v") for t in w.findall("tag")},
        })
    ways.sort(key=lambda w: w["id"])

    roads, railways, buildings, other_ways = [], [], [], []
    for w in ways:
        line = _line(w, nodes)
        if len(line) < 2 or not _touches_extent(line):
            continue
        base = {"id": w["id"], "version": w["version"], "timestamp": w["timestamp"], "nodeIds": w["nodes"]}
        tags = w["tags"]
        if "highway" in tags:
            roads.append({
                "id": w["id"],
                "name": tags.get("name"),
                "highway": tags["highway"],
                "ref": tags.get("ref"),
                "lanes": tags.get("lanes"),
                "turnLanes": tags.get("turn:lanes"),
                "oneway": tags.get("oneway"),
                "maxspeed": tags.get("maxspeed"),
                "tags": tags,
                "line": line,
                "nodeIds": w["nodes"],
                "version": w["version"],
                "timestamp": w["timestamp"],
            })
        elif "railway" in tags:
            railways.append(base | {"name": tags.get("name"), "railway": tags["railway"], "tags": tags, "line": line})
        elif "building" in tags:
            ring = line[:-1] if line[0] == line[-1] else line
            area = 0.5 * sum(ring[i][0] * ring[(i + 1) % len(ring)][1] - ring[(i + 1) % len(ring)][0] * ring[i][1] for i in range(len(ring)))
            if area < 0:
                ring = ring[::-1]
            buildings.append(base | {"name": tags.get("name"), "building": tags["building"], "tags": tags,
                                     "footprint": ring, "areaM2": round(abs(area), 1)})
        elif tags:
            other_ways.append(base | {"tags": tags, "line": line})

    def node_features(test):
        out = []
        for nid in sorted(node_tags):
            tags = node_tags[nid]
            x, y = nodes[nid]
            if test(tags) and _touches_extent([(x, y)]):
                out.append({"id": nid, "x": round(x, 2), "y": round(y, 2), "tags": tags, **node_meta[nid]})
        return out

    signals = node_features(lambda t: t.get("highway") == "traffic_signals")
    crossings = node_features(lambda t: t.get("railway") in ("level_crossing", "crossing") or t.get("highway") == "crossing")
    other_nodes = node_features(lambda t: not (t.get("highway") in ("traffic_signals", "crossing") or t.get("railway") in ("level_crossing", "crossing")))

    stamps = [w["timestamp"] for w in ways] + [m["timestamp"] for m in node_meta.values()]
    doc = {
        "frame": FRAME_ID,
        "origin": {"lon": ORIGIN_LON, "lat": ORIGIN_LAT},
        "projection": PROJ4,
        "sources": ["openstreetmap"],
        "basis": "estimated",
        "condition": "existing",
        "attribution": ATTRIBUTION,
        "licence": LICENCE,
        "request": {"url": url, "bbox": {"west": bbox[0], "south": bbox[1], "east": bbox[2], "north": bbox[3]},
                    "retrieved": entry["retrieved"], "sha256": entry["sha256"], "contentSha256": content_sha, "bytes": entry["bytes"],
                    "hashNote": "sha256 is of the response as received; contentSha256 is of the response without its generator attribute "
                                "(the server process id), so it changes only when the map data changes"},
        "newestEdit": max(stamps),
        "coordinates": "local metres [x east, y north]; OSM WGS84 longitude/latitude converted with no datum shift, rounded to 0.01 m",
        "note": (
            "OpenStreetMap is traced by volunteers, mostly over aerial imagery of unstated registration; its geometry is a "
            "sketch of the network, not a survey. Ways are kept whole (not clipped to the extent). Tags are copied as mapped "
            "and are not verified here; lanes and turn:lanes in particular are whatever the last mapper entered."
        ),
        "counts": {"roads": len(roads), "railways": len(railways), "buildings": len(buildings), "trafficSignals": len(signals),
                   "crossings": len(crossings), "otherWays": len(other_ways), "otherTaggedNodes": len(other_nodes)},
        "roads": roads,
        "railways": railways,
        "buildings": buildings,
        "trafficSignals": signals,
        "crossings": crossings,
        "otherWays": other_ways,
        "otherNodes": other_nodes,
    }
    text = json.dumps(doc, separators=(",", ":"), ensure_ascii=False)
    # One feature per line keeps the file diffable without indenting every coordinate.
    for key in ('"roads":[', '"railways":[', '"buildings":[', '"trafficSignals":[', '"crossings":[', '"otherWays":[', '"otherNodes":['):
        text = text.replace("," + key, ",\n" + key)
    text = text.replace('},{"id":', '},\n{"id":')
    (cache.data_dir / "osm.json").write_text(text + "\n")
    (cache.work / "osm.json").write_text(json.dumps(doc))
    log(f"osm: {doc['counts']}, newest edit {doc['newestEdit']}")


def load(cache):
    return json.loads((cache.work / "osm.json").read_text())
