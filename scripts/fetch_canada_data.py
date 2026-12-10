#!/usr/bin/env python3
"""
CanVitals ETL Pipeline (Zero External Dependencies)
Fetches official Canadian macroeconomic data from:
  1. Bank of Canada Valet API (https://www.bankofcanada.ca/valet/)
  2. Statistics Canada Web Data Service (https://www150.statcan.gc.ca/t1/wds/rest/)

Merges live observations cleanly into public/data/canadian_macro.json while
preserving existing curated fallback fields if any upstream endpoint is
temporarily unavailable.
"""

from __future__ import annotations

import json
import math
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DATA_PATH = ROOT / "public" / "data" / "canadian_macro.json"

BOC_VALET_BASE = "https://www.bankofcanada.ca/valet/observations"
STATCAN_WDS_URL = "https://www150.statcan.gc.ca/t1/wds/rest/getDataFromVectorsAndLatestNPeriods"

# Verified Statistics Canada WDS Vector IDs
STATCAN_VECTORS = {
    "cpi_all_items": 41690973,       # Table 18-10-0004-01: All-items CPI (2002=100)
    "unemployment_rate": 2062815,    # Table 14-10-0287-01: Unemployment rate, SA (%)
    "employment_total": 2062811,     # Table 14-10-0287-01: Employment, SA (thousands)
    "participation_rate": 2062816,   # Table 14-10-0287-01: Participation rate, SA (%)
    "housing_starts_saar": 52300157, # Table 34-10-0158-01: CMHC Housing starts, Canada SAAR
}

# Verified Bank of Canada Valet Series
BOC_SERIES = {
    "policy_rate": "V39079",             # Target for the overnight rate (%)
    "usdcad": "FXUSDCAD",                # USD/CAD daily average exchange rate
    "goc_2y": "BD.CDN.2YR.DQ.YLD",       # GoC 2-year benchmark bond yield (%)
    "goc_5y": "BD.CDN.5YR.DQ.YLD",       # GoC 5-year benchmark bond yield (%)
    "goc_10y": "BD.CDN.10YR.DQ.YLD",     # GoC 10-year benchmark bond yield (%)
    "goc_30y": "BD.CDN.LONG.DQ.YLD",     # GoC long-term benchmark bond yield (%)
    "cpi_trim": "CPI_TRIM",              # BoC CPI-trim YoY (%)
    "cpi_median": "CPI_MEDIAN",          # BoC CPI-median YoY (%)
    "cpi_common": "CPI_COMMON",          # BoC CPI-common YoY (%)
}


def http_get_json(url: str, timeout: int = 15) -> dict[str, Any] | None:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "CanVitals-ETL/1.0 (+https://github.com)"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        print(f"[warn] GET failed for {url}: {exc}", file=sys.stderr)
        return None


def http_post_json(url: str, payload: Any, timeout: int = 20) -> Any | None:
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Content-Type": "application/json",
            "User-Agent": "CanVitals-ETL/1.0 (+https://github.com)",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
        print(f"[warn] POST failed for {url}: {exc}", file=sys.stderr)
        return None


def fetch_boc_series(series_name: str, recent: int = 36) -> list[dict[str, Any]]:
    url = f"{BOC_VALET_BASE}/{series_name}/json?recent={recent}"
    data = http_get_json(url)
    if not data or "observations" not in data:
        return []
    points = []
    for obs in data["observations"]:
        d = obs.get("d")
        val_obj = obs.get(series_name)
        if not d or not isinstance(val_obj, dict):
            continue
        raw_v = val_obj.get("v")
        if raw_v in (None, ""):
            continue
        try:
            v = float(raw_v)
            if not math.isnan(v):
                points.append({"date": d, "value": round(v, 4)})
        except ValueError:
            continue
    points.sort(key=lambda x: x["date"])
    return points


def fetch_statcan_vectors(latest_n: int = 36) -> dict[str, list[dict[str, Any]]]:
    payload = [{"vectorId": vid, "latestN": latest_n} for vid in STATCAN_VECTORS.values()]
    res = http_post_json(STATCAN_WDS_URL, payload)
    if not isinstance(res, list):
        return {}
    vid_to_key = {v: k for k, v in STATCAN_VECTORS.items()}
    out: dict[str, list[dict[str, Any]]] = {}
    for item in res:
        if item.get("status") != "SUCCESS":
            continue
        obj = item.get("object", {})
        key = vid_to_key.get(obj.get("vectorId"))
        if not key:
            continue
        pts = []
        for dp in obj.get("vectorDataPoint", []):
            ref = dp.get("refPer")
            val = dp.get("value")
            if ref and val is not None:
                pts.append({"date": ref[:7] if len(ref) >= 7 else ref, "value": round(float(val), 4)})
        pts.sort(key=lambda x: x["date"])
        out[key] = pts
    return out


def compute_yoy(points: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Compute 12-month percent change from monthly index levels."""
    by_date = {p["date"]: p["value"] for p in points}
    out = []
    for p in points:
        d = p["date"]
        if len(d) < 7:
            continue
        year = int(d[:4]) - 1
        prev_key = f"{year}{d[4:]}"
        prev = by_date.get(prev_key)
        if prev and prev != 0:
            pct = ((p["value"] / prev) - 1.0) * 100.0
            out.append({"date": d, "value": round(pct, 2)})
    return out


def main() -> int:
    if not DATA_PATH.exists():
        print(f"[error] Missing base snapshot at {DATA_PATH}", file=sys.stderr)
        return 1

    snapshot = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    updated_sources: list[str] = []

    # 1. Fetch Bank of Canada Valet series
    boc_live: dict[str, list[dict[str, Any]]] = {}
    for key, code in BOC_SERIES.items():
        pts = fetch_boc_series(code, recent=60 if key in ("policy_rate", "usdcad", "goc_10y", "goc_2y") else 36)
        if pts:
            boc_live[key] = pts

    if boc_live:
        updated_sources.append("Bank of Canada Valet API")
        if "policy_rate" in boc_live:
            latest = boc_live["policy_rate"][-1]
            snapshot["series"]["policy_rate"]["points"] = boc_live["policy_rate"][-36:]
            snapshot["kpis"]["policy_rate"]["value"] = f"{latest['value']:.2f}%"
            snapshot["kpis"]["policy_rate"]["asOf"] = latest["date"]
        if "usdcad" in boc_live:
            latest = boc_live["usdcad"][-1]
            snapshot["series"]["usdcad"]["points"] = boc_live["usdcad"][-36:]
            snapshot["kpis"]["usdcad"]["value"] = f"{latest['value']:.4f}"
            snapshot["kpis"]["usdcad"]["asOf"] = latest["date"]
        if "goc_10y" in boc_live:
            latest = boc_live["goc_10y"][-1]
            snapshot["series"]["goc_10y"]["points"] = boc_live["goc_10y"][-36:]
            snapshot["kpis"]["goc_10y"]["value"] = f"{latest['value']:.2f}%"
            snapshot["kpis"]["goc_10y"]["asOf"] = latest["date"]
        if "goc_10y" in boc_live and "goc_2y" in boc_live:
            spread_bp = round((boc_live["goc_10y"][-1]["value"] - boc_live["goc_2y"][-1]["value"]) * 100)
            snapshot["kpis"]["spread_10y2y"]["value"] = f"{spread_bp:+d} bp"
            snapshot["kpis"]["spread_10y2y"]["asOf"] = boc_live["goc_10y"][-1]["date"]
        if "cpi_trim" in boc_live:
            latest = boc_live["cpi_trim"][-1]
            snapshot["series"]["cpi_trim"]["points"] = boc_live["cpi_trim"][-24:]
            snapshot["kpis"]["cpi_trim"]["value"] = f"{latest['value']:.1f}%"
            snapshot["kpis"]["cpi_trim"]["asOf"] = latest["date"]
        if "cpi_median" in boc_live:
            latest = boc_live["cpi_median"][-1]
            snapshot["series"]["cpi_median"]["points"] = boc_live["cpi_median"][-24:]
            snapshot["kpis"]["cpi_median"]["value"] = f"{latest['value']:.1f}%"
            snapshot["kpis"]["cpi_median"]["asOf"] = latest["date"]

    # 2. Fetch Statistics Canada WDS vectors
    sc_live = fetch_statcan_vectors(latest_n=36)
    if sc_live:
        updated_sources.append("Statistics Canada WDS")
        if "unemployment_rate" in sc_live:
            pts = sc_live["unemployment_rate"]
            snapshot["series"]["unemployment_rate"]["points"] = pts[-24:]
            snapshot["kpis"]["unemployment_rate"]["value"] = f"{pts[-1]['value']:.1f}%"
            snapshot["kpis"]["unemployment_rate"]["asOf"] = pts[-1]["date"]
        if "cpi_all_items" in sc_live:
            yoy = compute_yoy(sc_live["cpi_all_items"])
            if yoy:
                snapshot["series"]["cpi_headline"]["points"] = yoy[-24:]
                snapshot["kpis"]["cpi_headline"]["value"] = f"{yoy[-1]['value']:.1f}%"
                snapshot["kpis"]["cpi_headline"]["asOf"] = yoy[-1]["date"]
        if "housing_starts_saar" in sc_live:
            pts = sc_live["housing_starts_saar"]
            snapshot["series"]["housing_starts"]["points"] = pts[-24:]
            snapshot["kpis"]["housing_starts"]["value"] = f"{pts[-1]['value']:.1f}k"
            snapshot["kpis"]["housing_starts"]["asOf"] = pts[-1]["date"]

    if updated_sources:
        snapshot["meta"]["lastUpdated"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        snapshot["meta"]["liveSyncSources"] = updated_sources
        DATA_PATH.write_text(json.dumps(snapshot, indent=2) + "\n", encoding="utf-8")
        print(f"[ok] Updated {DATA_PATH} from {', '.join(updated_sources)}")
    else:
        print("[info] No upstream updates fetched; keeping existing snapshot intact.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
