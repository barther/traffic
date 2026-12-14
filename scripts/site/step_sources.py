"""data/site/sources.json: every download the committed data was built from, with hashes, dates and terms.

Also fetches the small metadata documents that the accuracy and licence statements are quoted from, so that
they too are hashed and reproducible.
"""

from __future__ import annotations

import json

import step_lidar
import step_naip
import step_osm
from site_fetch import sha256_file

TNM_META = "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/metadata/"
LIDAR_DOCS = {
    step_lidar.PRIMARY: {
        "project-report.pdf": TNM_META + "GA_Central_2019_B19/GA_Central_6_2019/reports/19064_Project%20Report_Block2.pdf",
        "summary-report.pdf": TNM_META + "GA_Central_2019_B19/GA_Central_6_2019/reports/USGS_GA_Central_6_2018_Summary_Report.pdf",
        "classified-point-cloud.xml": TNM_META + "GA_Central_2019_B19/GA_Central_6_2019/reports/vendor_provided_xml/GA_Central_6_2018_ClassifiedPointCloud.xml",
    },
    step_lidar.SECONDARY: {
        "project-report.pdf": TNM_META + "GA_Statewide_2018_B18_DRRA/GA_Statewide_B2_2018/reports/18066_Project%20Report_Blk02.pdf",
        "summary-report.pdf": TNM_META + "GA_Statewide_2018_B18_DRRA/GA_Statewide_B2_2018/reports/USGS_GA_Statewide_B2_2018_Summary_Report.pdf",
        "classified-point-cloud.xml": TNM_META + "GA_Statewide_2018_B18_DRRA/GA_Statewide_B2_2018/reports/vendor_provided_xml/18066_B2_ClassifiedPointCloud.xml",
    },
}
TNM_QUERY = ("https://tnmaccess.nationalmap.gov/api/v1/products?bbox=-84.6645,33.7912,-84.6573,33.7972"
             "&datasets=Lidar%20Point%20Cloud%20(LPC)&outputFormat=JSON")
NAIP_2019_FGDC = "https://naipeuwest.blob.core.windows.net/naip/v002/ga/2019/ga_fgdc_2019/33084/m_3308411_se_16_060_20190911.txt"
USGS_TERMS = (
    "U.S. Geological Survey 3D Elevation Program data: U.S. public domain. The vendor metadata states 'Access Constraints: No restrictions apply to "
    "this data' and 'Use Constraints: None ... Acknowledgment of owner would be appreciated for products derived from these data.' "
    "Suggested credit: U.S. Geological Survey, 3D Elevation Program."
)


def _file(cache, rel):
    e = cache.entry(rel)
    return {"cachePath": rel, "url": e["url"], "sha256": e["sha256"], "bytes": e["bytes"], "retrieved": e["retrieved"]} | (
        {"note": e["note"]} if e.get("note") else {})


def _retrieved(files):
    days = sorted({f["retrieved"][:10] for f in files})
    return days[0] if len(days) == 1 else f"{days[0]} to {days[-1]}"


def run(cache, log):
    # Metadata documents (hashed like everything else).
    for name, docs in LIDAR_DOCS.items():
        for fname, url in docs.items():
            cache.fetch(f"lidar/{name}/metadata/{fname}", url)
    try:  # a catalogue lookup that documents tile and project names; the service is often slow, and nothing depends on it
        cache.fetch("lidar/tnm-lpc-products.json", TNM_QUERY, retries=2, timeout=60)
    except Exception as err:  # noqa: BLE001
        log(f"sources: The National Map catalogue query failed ({str(err)[:80]}); its record is left out")
    rel = "naip/m_3308411_se_16_060_20190911_fgdc.txt"
    if not cache.have(rel):
        token = cache.session.get(step_naip.SAS, timeout=60).json()["token"]
        r = cache.session.get(f"{NAIP_2019_FGDC}?{token}", timeout=120)
        r.raise_for_status()
        (cache.downloads / rel).write_bytes(r.content)
        cache.record(rel, NAIP_2019_FGDC, note="read with a short-lived anonymous SAS token from the Planetary Computer; the token is not stored")

    records = []
    for name, role, registry in (
        (step_lidar.PRIMARY, "terrain, buildings, vegetation, railroad centreline, pavement classes, the registration reference", "usgs-lidar-ga-central-2018"),
        (step_lidar.SECONDARY, "independent cross-check in the registration study only (covers the north-west third of the extent)", None),
    ):
        st = step_lidar.load_stats(cache, name)
        files = [_file(cache, f"lidar/{name}/ept.json")] + [_file(cache, f) for f in st["hierarchyFiles"]] + [_file(cache, f) for f in st["nodeFiles"]]
        files += [_file(cache, f"lidar/{name}/metadata/{f}") for f in LIDAR_DOCS[name]]
        primary = name == step_lidar.PRIMARY
        records.append({
            "id": "usgs-3dep-lidar-" + name.lower().replace("_", "-"),
            "registryId": registry,
            "registryNote": None if registry else "no entry in data/reference/sources.json; cited by this record id only",
            "title": f"USGS 3DEP lidar point cloud, Entwine Point Tile resource {name}",
            "collection": name,
            "project": "GA_Central_2019_B19, work unit GA_Central_6_2019 (the EPT and the reports use the name GA_Central_6_2018)" if primary
                       else "GA_Statewide_2018_B18_DRRA, work unit GA_Statewide_B2_2018",
            "url": st["eptRoot"] + "ept.json",
            "publisher": "U.S. Geological Survey (public bucket usgs-lidar-public, AWS Open Data)",
            "licence": USGS_TERMS,
            "immutable": True,
            "acquired": st["acquisitionDatesUtc"],
            "acquiredBasis": "GPS time of the returns inside the extent; project collection window "
                             + ("2020-01-08 to 2020-01-29" if primary else "2019-01-28 to 2019-04-24") + " (vendor metadata)",
            "retrieved": _retrieved(files),
            "nativeCrs": "EPSG:3857 in the EPT (source tiles: NAD83(2011) Albers, EPSG:6350); heights NAVD88 (GEOID12B) metres",
            "sensor": "Teledyne Optech Galaxy Prime, 1064 nm, nominal 2000 m above ground, USGS quality level 2",
            "pointsInExtent": st["pointsInExtent"],
            "densityAllReturnsPerM2": st["densityAllReturnsPerM2"],
            "densityGroundPerM2": st["densityGroundPerM2"],
            "nominalPulseSpacingM": st["nominalPulseSpacingM"],
            "classHistogram": st["classHistogram"],
            "flightLines": st["flightLines"],
            "coverageOfExtent": st["coverage"],
            "statedAccuracy": {
                "vertical": ("project report: non-vegetated RMSEz 0.0785 m (0.154 m at 95 %), 27 check points; vegetated 0.218 m at the 95th percentile, 23 points" if primary
                             else "project report: non-vegetated RMSEz 0.0501 m (0.0981 m at 95 %), 40 check points; vegetated 0.0970 m at the 95th percentile, 27 points"),
                "horizontal": "not tested; the metadata field is blank. Sensor specification 1/10,000 of flying height (0.20 m at 2000 m). Swath-to-swath calibration residual stated as 2 cm or less",
            },
            "usedFor": role,
            "files": files,
        })

    naip = json.loads((cache.work / "naip_records.json").read_text())
    files = [_file(cache, "naip/stac-search.json")] + [_file(cache, f"naip/{r['itemId']}_site-window.tif") for r in naip["used"]]
    files.append(_file(cache, rel))
    records.append({
        "id": "usda-naip-m-3308411-se",
        "registryId": "usda-naip",
        "title": "USDA NAIP orthoimagery, quarter quad Austell SE (m_3308411_se), 2019, 2021, 2023 and 2025",
        "collection": "naip (Microsoft Planetary Computer STAC), assets under https://naipeuwest.blob.core.windows.net/naip/v002/ga/",
        "url": "https://planetarycomputer.microsoft.com/api/stac/v1/collections/naip",
        "publisher": "USDA Farm Service Agency (producer); hosted as cloud-optimised GeoTIFF by Microsoft Planetary Computer",
        "licence": step_naip.PUBLIC_DOMAIN + " The 2019 FGDC metadata adds: 'Use_Constraints: None. The USDA-FPAC-BC Aerial Photography Field office asks to be credited in derived products.'",
        "immutable": False,
        "immutableNote": "the image pixels are fixed (windowPixelSha256 is checked); the window files are re-encoded locally, so their own hash depends on the GDAL build",
        "acquired": {str(r["year"]): r["acquired"] for r in naip["used"]},
        "retrieved": _retrieved(files),
        "items": naip["used"],
        "catalogue": naip["available"],
        "statedAccuracy": step_naip.ACCURACY,
        "usedFor": "ortho.jpg (2025, 0.3 m); NDVI and brightness votes in the pavement classes (2025); the registration study (all four years)",
        "files": files,
    })

    osm = step_osm.load(cache)
    records.append({
        "id": "openstreetmap-extract",
        "registryId": "openstreetmap",
        "title": "OpenStreetMap, map call of the editing API for the site bounding box",
        "url": osm["request"]["url"],
        "publisher": "OpenStreetMap contributors / OpenStreetMap Foundation",
        "licence": step_osm.LICENCE,
        "attribution": step_osm.ATTRIBUTION,
        "immutable": False,
        "immutableNote": "a live database: a later download may differ. The file hash changes on every download (the response names the server "
                         "process); contentSha256 changes only with the map data",
        "contentSha256": osm["request"]["contentSha256"],
        "acquired": f"database state at retrieval; newest edit in the extract {osm['newestEdit']}",
        "retrieved": osm["request"]["retrieved"][:10],
        "statedAccuracy": "none; volunteer tracing",
        "usedFor": "osm.json; names and matches in buildings.json; the street/lot split in pavement.json; search corridors and a comparison source in the registration study",
        "files": [_file(cache, "osm/map.osm.xml")],
    })
    if cache.have("lidar/tnm-lpc-products.json"):
      records.append({
        "id": "usgs-tnm-lpc-products",
        "registryId": "usgs-lidar-ga-central-2018",
        "title": "The National Map API: lidar point cloud products over the site (tile names, project names, publication dates)",
        "url": TNM_QUERY,
        "publisher": "U.S. Geological Survey",
        "licence": "U.S. public domain",
        "immutable": False,
        "acquired": "catalogue state at retrieval",
        "retrieved": cache.entry("lidar/tnm-lpc-products.json")["retrieved"][:10],
        "usedFor": "identifying the two lidar projects and their metadata; no geometry",
        "files": [_file(cache, "lidar/tnm-lpc-products.json")],
      })

    outputs = {}
    for folder, base in ((cache.data_dir, "data/site"), (cache.public_dir, "public/site")):
        for path in sorted(folder.iterdir()):
            if path.is_file() and path.name not in ("sources.json", "README.md") and not _foreign(path):
                outputs[f"{base}/{path.name}"] = {"bytes": path.stat().st_size, "sha256": sha256_file(path)}
    doc = {
        "frame": "sweetwater-site/1",
        "sources": ["usgs-lidar-ga-central-2018", "usda-naip", "openstreetmap"],
        "credits": "Lidar: U.S. Geological Survey 3D Elevation Program (public domain) · Imagery: NAIP, USDA Farm Service Agency (public domain) · "
                   "Map data © OpenStreetMap contributors (ODbL)",
        "notUsed": {
            "usgs-3dep-dem": "no USGS DEM product was used; the terrain is gridded here from the point cloud",
            "gdot-public-gis": "no GDOT GIS layer was used",
            "google": "no Google imagery or anything derived from it was read or used",
        },
        "pipeline": "python3 scripts/site/build_site_data.py --cache DIR (see scripts/site/README.md); cachePath is relative to DIR/downloads",
        "records": records,
        "outputs": outputs,
    }
    (cache.data_dir / "sources.json").write_text(json.dumps(doc, indent=1, ensure_ascii=False) + "\n")
    total = sum(v["bytes"] for v in outputs.values()) + (cache.data_dir / "sources.json").stat().st_size
    log(f"sources: {len(records)} records, {sum(len(r['files']) for r in records)} files; committed outputs {total / 1e6:.2f} MB")


def _foreign(path):
    """Files in data/site that this pipeline does not write (other contributors' files) are left out of the output list."""
    return path.name not in OWN_OUTPUTS


OWN_OUTPUTS = {
    "terrain.json", "ortho.json", "osm.json", "buildings.json", "vegetation.json", "railroad.json", "registration.json", "pavement.json",
    "terrain-1m.bin", "terrain-1m-mask.bin", "terrain-core-50cm.bin", "terrain-core-50cm-mask.bin", "ortho.jpg",
}
