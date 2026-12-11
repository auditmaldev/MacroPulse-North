#!/usr/bin/env python3
"""
MacroPulse North ETL Pipeline (Zero External Dependencies)
Fetches official Canadian macroeconomic data from:
  1. Bank of Canada Valet API (https://www.bankofcanada.ca/valet/)
  2. Statistics Canada Web Data Service (https://www150.statcan.gc.ca/t1/wds/rest/)

Merges live observations cleanly into public/data/canadian_macro.json while
preserving existing curated fallback fields if any upstream endpoint is
temporarily unavailable.
"""

from __future__ import annotations

import email.utils
import json
import math
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
DATA_PATH = ROOT / "public" / "data" / "canadian_macro.json"

BOC_VALET_BASE = "https://www.bankofcanada.ca/valet/observations"
STATCAN_WDS_URL = "https://www150.statcan.gc.ca/t1/wds/rest/getDataFromVectorsAndLatestNPeriods"
BOC_RSS_URL = "https://www.bankofcanada.ca/content_type/press-releases/feed/"
STATCAN_ATOM_URL = "https://www150.statcan.gc.ca/n1/rss/dai-quo/0-eng.atom"
ALLOWED_HOSTS = {"www.bankofcanada.ca", "www150.statcan.gc.ca"}
MAX_RESPONSE_BYTES = 5 * 1024 * 1024  # 5 MB cap
DATE_RE = re.compile(r"^\d{4}-\d{2}(?:-\d{2})?$")

# Verified Statistics Canada WDS Vector IDs
STATCAN_VECTORS = {
    "cpi_all_items": 41690973,       # Table 18-10-0004-01: Canada All-items CPI (2002=100)
    "unemployment_rate": 2062815,    # Table 14-10-0287-01: Canada Unemployment rate, SA (%)
    "employment_total": 2062811,     # Table 14-10-0287-01: Canada Employment, SA (thousands)
    "housing_starts_saar": 52300157, # Table 34-10-0158-01: CMHC Housing starts, Canada SAAR
    "real_gdp_level": 62305752,      # Table 36-10-0104-01: Expenditure GDP, chained 2017 $, SAAR
    "unemp_on": 2063949,             # Table 14-10-0287-01: Ontario unemployment rate, SA (%)
    "unemp_qc": 2063760,             # Table 14-10-0287-01: Quebec unemployment rate, SA (%)
    "unemp_bc": 2064705,             # Table 14-10-0287-01: British Columbia unemployment rate, SA (%)
    "unemp_ab": 2064516,             # Table 14-10-0287-01: Alberta unemployment rate, SA (%)
    "unemp_ns": 2063193,             # Table 14-10-0287-01: Nova Scotia unemployment rate, SA (%)
    "cpi_on": 41691919,              # Table 18-10-0004-01: Ontario All-items CPI
    "cpi_qc": 41691783,              # Table 18-10-0004-01: Quebec All-items CPI
    "cpi_bc": 41692462,              # Table 18-10-0004-01: British Columbia All-items CPI
    "cpi_ab": 41692327,              # Table 18-10-0004-01: Alberta All-items CPI
    "cpi_ns": 41691513,              # Table 18-10-0004-01: Nova Scotia All-items CPI
}

# Verified Bank of Canada Valet Series
BOC_SERIES = {
    "policy_rate": "V39079",             # Target for the overnight rate (%)
    "usdcad": "FXUSDCAD",                # USD/CAD daily average exchange rate
    "tbill_3m": "V39065",                # 3-month Treasury bill yield (%)
    "tbill_6m": "V39066",                # 6-month Treasury bill yield (%)
    "tbill_1y": "V39067",                # 1-year Treasury bill yield (%)
    "goc_2y": "BD.CDN.2YR.DQ.YLD",       # GoC 2-year benchmark bond yield (%)
    "goc_3y": "BD.CDN.3YR.DQ.YLD",       # GoC 3-year benchmark bond yield (%)
    "goc_5y": "BD.CDN.5YR.DQ.YLD",       # GoC 5-year benchmark bond yield (%)
    "goc_7y": "BD.CDN.7YR.DQ.YLD",       # GoC 7-year benchmark bond yield (%)
    "goc_10y": "BD.CDN.10YR.DQ.YLD",     # GoC 10-year benchmark bond yield (%)
    "goc_30y": "BD.CDN.LONG.DQ.YLD",     # GoC long-term benchmark bond yield (%)
    "goc_rrb": "BD.CDN.RRB.DQ.YLD",      # GoC long-term Real Return Bond yield (%)
    "cpi_trim": "CPI_TRIM",              # BoC CPI-trim YoY (%)
    "cpi_median": "CPI_MEDIAN",          # BoC CPI-median YoY (%)
}

YIELD_CURVE_ORDER = [
    ("3M", "tbill_3m"),
    ("6M", "tbill_6m"),
    ("1Y", "tbill_1y"),
    ("2Y", "goc_2y"),
    ("3Y", "goc_3y"),
    ("5Y", "goc_5y"),
    ("7Y", "goc_7y"),
    ("10Y", "goc_10y"),
    ("30Y", "goc_30y"),
]


def _validate_url(url: str) -> None:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != "https" or parsed.hostname not in ALLOWED_HOSTS:
        raise ValueError(f"Blocked disallowed URL: {url}")


def http_get_json(url: str, timeout: int = 15) -> dict[str, Any] | None:
    _validate_url(url)
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "MacroPulseNorth-ETL/1.2 (+https://github.com)"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read(MAX_RESPONSE_BYTES + 1)
            if len(raw) > MAX_RESPONSE_BYTES:
                print(f"[warn] Response exceeded size cap for {url}", file=sys.stderr)
                return None
            return json.loads(raw.decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, ValueError) as exc:
        print(f"[warn] GET failed for {url}: {exc}", file=sys.stderr)
        return None


def http_post_json(url: str, payload: Any, timeout: int = 20) -> Any | None:
    _validate_url(url)
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Content-Type": "application/json",
            "User-Agent": "MacroPulseNorth-ETL/1.2 (+https://github.com)",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read(MAX_RESPONSE_BYTES + 1)
            if len(raw) > MAX_RESPONSE_BYTES:
                print(f"[warn] Response exceeded size cap for {url}", file=sys.stderr)
                return None
            return json.loads(raw.decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, ValueError) as exc:
        print(f"[warn] POST failed for {url}: {exc}", file=sys.stderr)
        return None


def fetch_boc_series(series_name: str, recent: int | None = 36, start_date: str | None = None) -> list[dict[str, Any]]:
    if start_date:
        url = f"{BOC_VALET_BASE}/{series_name}/json?start_date={start_date}"
    else:
        url = f"{BOC_VALET_BASE}/{series_name}/json?recent={recent or 36}"
    data = http_get_json(url)
    if not data or "observations" not in data:
        return []
    points = []
    for obs in data["observations"]:
        d = obs.get("d")
        val_obj = obs.get(series_name)
        if not isinstance(d, str) or not DATE_RE.match(d) or not isinstance(val_obj, dict):
            continue
        raw_v = val_obj.get("v")
        if raw_v in (None, ""):
            continue
        try:
            v = float(raw_v)
            if math.isfinite(v):
                points.append({"date": d, "value": round(v, 4)})
        except (ValueError, TypeError):
            continue
    points.sort(key=lambda x: x["date"])
    return points


def resample_monthly_eom(points: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Collapse daily Bank of Canada series to end-of-month observations (YYYY-MM) for 10Y spans."""
    by_month: dict[str, float] = {}
    for p in points:
        ym = p["date"][:7]
        by_month[ym] = p["value"]
    return [{"date": ym, "value": by_month[ym]} for ym in sorted(by_month.keys())]


def fetch_statcan_vectors(latest_n: int = 132) -> dict[str, list[dict[str, Any]]]:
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


def compute_mom_diff(points: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Compute month-over-month net change (e.g., thousands of jobs)."""
    out = []
    for i in range(1, len(points)):
        diff = points[i]["value"] - points[i - 1]["value"]
        out.append({"date": points[i]["date"], "value": round(diff, 1)})
    return out


def compute_quarterly_annualized(points: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Convert quarterly chained-dollar GDP levels into q/q annualized % growth."""
    out = []
    for i in range(1, len(points)):
        prev = points[i - 1]["value"]
        curr = points[i]["value"]
        if prev <= 0:
            continue
        ann = (((curr / prev) ** 4) - 1.0) * 100.0
        d = points[i]["date"]
        q_label = d
        if len(d) >= 7 and d[4] == "-":
            month = int(d[5:7])
            q_num = (month - 1) // 3 + 1
            q_label = f"{d[:4]}-Q{q_num}"
        out.append({"date": q_label, "value": round(ann, 1)})
    return out


def http_get_text(url: str, timeout: int = 15) -> str | None:
    _validate_url(url)
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "MacroPulseNorth-ETL/1.2 (+https://github.com)"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read(MAX_RESPONSE_BYTES + 1)
            if len(raw) > MAX_RESPONSE_BYTES:
                print(f"[warn] Feed exceeded size cap for {url}", file=sys.stderr)
                return None
            return raw.decode("utf-8", errors="replace")
    except (urllib.error.URLError, TimeoutError, ValueError) as exc:
        print(f"[warn] Feed GET failed for {url}: {exc}", file=sys.stderr)
        return None


def _clean_summary(raw: str, max_len: int = 185) -> str:
    text = re.sub(r"<[^>]+>", " ", raw or "")
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) <= max_len:
        return text
    return text[: max_len - 1].rsplit(" ", 1)[0] + "…"


def _format_feed_date(raw: str) -> str:
    if not raw:
        return datetime.now(timezone.utc).strftime("%b %d, %Y").replace(" 0", " ")
    try:
        dt = email.utils.parsedate_to_datetime(raw)
        return dt.strftime("%b %d, %Y").replace(" 0", " ")
    except (TypeError, ValueError):
        pass
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})", raw.strip())
    if m:
        try:
            dt = datetime(int(m.group(1)), int(m.group(2)), int(m.group(3)))
            return dt.strftime("%b %d, %Y").replace(" 0", " ")
        except ValueError:
            pass
    return raw.strip()[:20]


def _classify_news_item(title: str, default_cat: str) -> tuple[str, str, str]:
    t = title.lower()
    if any(k in t for k in ("consumer price", "inflation", "cpi")):
        return "Inflation", "inflation", "warn"
    if any(k in t for k in ("labour force", "employment", "unemployment", "payroll", "job vacanc")):
        return "Labour", "labour", "pos"
    if any(k in t for k in ("housing", "building permit", "residential", "cmhc")):
        return "Housing", "housing", "neutral"
    if any(k in t for k in ("gross domestic product", "gdp", "retail trade", "manufacturing")):
        return "GDP", "gdp", "pos"
    if any(k in t for k in ("overnight rate", "policy rate", "bank of canada", "monetary policy", "interest rate")):
        return "BoC", "markets", "neg"
    sec_map = {"BoC": "markets", "GDP": "gdp", "Labour": "labour", "Inflation": "inflation", "Housing": "housing"}
    return default_cat, sec_map.get(default_cat, "gdp"), "neutral"


def _is_allowed_link(link: str) -> bool:
    if not link:
        return False
    parsed = urllib.parse.urlparse(link.strip())
    return parsed.scheme == "https" and parsed.hostname in ALLOWED_HOSTS


def fetch_official_newsreel(max_per_feed: int = 4) -> list[dict[str, Any]]:
    """Fetch recent press releases from Bank of Canada RSS and StatCan The Daily Atom."""
    items: list[dict[str, Any]] = []

    boc_xml = http_get_text(BOC_RSS_URL)
    if boc_xml:
        try:
            root = ET.fromstring(boc_xml)
            count = 0
            for item in root.findall(".//item"):
                if count >= max_per_feed:
                    break
                title = (item.findtext("title") or "").strip()
                link = (item.findtext("link") or "").strip()
                desc = (item.findtext("description") or "").strip()
                pub = (item.findtext("pubDate") or "").strip()
                if not title or not _is_allowed_link(link):
                    continue
                cat, sec, tone = _classify_news_item(title, "BoC")
                items.append({
                    "date": _format_feed_date(pub),
                    "source": "Bank of Canada",
                    "category": cat,
                    "tone": tone,
                    "section": sec,
                    "headline": title,
                    "summary": _clean_summary(desc) or "Official Bank of Canada press release.",
                    "url": link,
                })
                count += 1
        except ET.ParseError as exc:
            print(f"[warn] Could not parse BoC RSS: {exc}", file=sys.stderr)

    sc_xml = http_get_text(STATCAN_ATOM_URL)
    if sc_xml:
        try:
            root = ET.fromstring(sc_xml)
            ns = {"atom": "http://www.w3.org/2005/Atom"}
            entries = root.findall("atom:entry", ns) or root.findall(".//entry")
            count = 0
            for entry in entries:
                if count >= max_per_feed:
                    break
                title = (entry.findtext("atom:title", default="", namespaces=ns) or entry.findtext("title") or "").strip()
                summary = (entry.findtext("atom:summary", default="", namespaces=ns) or entry.findtext("summary") or "").strip()
                updated = (entry.findtext("atom:updated", default="", namespaces=ns) or entry.findtext("updated") or "").strip()
                link_el = entry.find("atom:link[@rel='alternate']", ns) or entry.find("atom:link", ns) or entry.find("link")
                link = (link_el.get("href", "") if link_el is not None else "").strip()
                if not title or not _is_allowed_link(link):
                    continue
                cat, sec, tone = _classify_news_item(title, "GDP")
                items.append({
                    "date": _format_feed_date(updated),
                    "source": "StatCan The Daily",
                    "category": cat,
                    "tone": tone,
                    "section": sec,
                    "headline": title,
                    "summary": _clean_summary(summary) or "Official Statistics Canada release from The Daily.",
                    "url": link,
                })
                count += 1
        except ET.ParseError as exc:
            print(f"[warn] Could not parse StatCan Atom feed: {exc}", file=sys.stderr)

    return items


def main() -> int:
    if not DATA_PATH.exists():
        print(f"[error] Missing base snapshot at {DATA_PATH}", file=sys.stderr)
        return 1

    snapshot = json.loads(DATA_PATH.read_text(encoding="utf-8"))
    updated_sources: list[str] = []

    # 1. Fetch Bank of Canada Valet series (10-year monthly history + latest daily)
    boc_live: dict[str, list[dict[str, Any]]] = {}
    long_history_keys = {"policy_rate", "usdcad", "goc_10y", "goc_2y", "goc_30y", "goc_rrb", "cpi_trim", "cpi_median"}
    for key, code in BOC_SERIES.items():
        if key in long_history_keys:
            pts = fetch_boc_series(code, start_date="2017-01-01")
        else:
            pts = fetch_boc_series(code, recent=45)
        if pts:
            boc_live[key] = pts

    if boc_live:
        updated_sources.append("Bank of Canada Valet API")
        if "policy_rate" in boc_live:
            latest = boc_live["policy_rate"][-1]
            snapshot["series"]["policy_rate"]["points"] = resample_monthly_eom(boc_live["policy_rate"])[-120:]
            snapshot["kpis"]["policy_rate"]["value"] = f"{latest['value']:.2f}%"
            snapshot["kpis"]["policy_rate"]["asOf"] = latest["date"]
        if "usdcad" in boc_live:
            latest = boc_live["usdcad"][-1]
            snapshot["series"]["usdcad"]["points"] = resample_monthly_eom(boc_live["usdcad"])[-120:]
            snapshot["kpis"]["usdcad"]["value"] = f"{latest['value']:.4f}"
            snapshot["kpis"]["usdcad"]["asOf"] = latest["date"]
        if "goc_10y" in boc_live:
            latest = boc_live["goc_10y"][-1]
            snapshot["series"]["goc_10y"]["points"] = resample_monthly_eom(boc_live["goc_10y"])[-120:]
            snapshot["kpis"]["goc_10y"]["value"] = f"{latest['value']:.2f}%"
            snapshot["kpis"]["goc_10y"]["asOf"] = latest["date"]
        if "goc_10y" in boc_live and "goc_2y" in boc_live:
            y2_by_date = {p["date"]: p["value"] for p in boc_live["goc_2y"]}
            spread_pts = []
            for p in boc_live["goc_10y"]:
                if p["date"] in y2_by_date:
                    spread_pts.append({"date": p["date"], "value": round((p["value"] - y2_by_date[p["date"]]) * 100)})
            if spread_pts:
                snapshot["series"]["spread_10y2y"]["points"] = resample_monthly_eom(spread_pts)[-120:]
                latest_bp = spread_pts[-1]["value"]
                snapshot["kpis"]["spread_10y2y"]["value"] = f"{latest_bp:+d} bp"
                snapshot["kpis"]["spread_10y2y"]["asOf"] = spread_pts[-1]["date"]
        if "goc_30y" in boc_live and "goc_rrb" in boc_live and "breakeven_10y" in snapshot["series"]:
            rrb_by_date = {p["date"]: p["value"] for p in boc_live["goc_rrb"]}
            be_pts = []
            for p in boc_live["goc_30y"]:
                if p["date"] in rrb_by_date:
                    be_pts.append({"date": p["date"], "value": round(p["value"] - rrb_by_date[p["date"]], 2)})
            if be_pts:
                snapshot["series"]["breakeven_10y"]["points"] = resample_monthly_eom(be_pts)[-120:]
                snapshot["kpis"]["breakeven_10y"]["value"] = f"{be_pts[-1]['value']:.2f}%"
                snapshot["kpis"]["breakeven_10y"]["asOf"] = be_pts[-1]["date"]
        if "cpi_trim" in boc_live:
            latest = boc_live["cpi_trim"][-1]
            snapshot["series"]["cpi_trim"]["points"] = boc_live["cpi_trim"][-120:]
            snapshot["kpis"]["cpi_trim"]["value"] = f"{latest['value']:.1f}%"
            snapshot["kpis"]["cpi_trim"]["asOf"] = latest["date"]
        if "cpi_median" in boc_live:
            latest = boc_live["cpi_median"][-1]
            snapshot["series"]["cpi_median"]["points"] = boc_live["cpi_median"][-120:]
            snapshot["kpis"]["cpi_median"]["value"] = f"{latest['value']:.1f}%"
            snapshot["kpis"]["cpi_median"]["asOf"] = latest["date"]

        # Update full 9-tenor GoC Yield Curve (latest & ~1 month ago)
        if all(key in boc_live for _, key in YIELD_CURVE_ORDER):
            yc_latest = [round(boc_live[key][-1]["value"], 2) for _, key in YIELD_CURVE_ORDER]
            yc_month_ago = [
                round(boc_live[key][-22]["value"] if len(boc_live[key]) >= 22 else boc_live[key][0]["value"], 2)
                for _, key in YIELD_CURVE_ORDER
            ]
            snapshot["yieldCurve"]["tenors"] = [label for label, _ in YIELD_CURVE_ORDER]
            snapshot["yieldCurve"]["latest"] = yc_latest
            snapshot["yieldCurve"]["monthAgo"] = yc_month_ago

    # 2. Fetch Statistics Canada WDS vectors (10+ years lookback)
    sc_live = fetch_statcan_vectors(latest_n=132)
    if sc_live:
        updated_sources.append("Statistics Canada WDS")
        if "unemployment_rate" in sc_live:
            pts = sc_live["unemployment_rate"]
            snapshot["series"]["unemployment_rate"]["points"] = pts[-120:]
            snapshot["kpis"]["unemployment_rate"]["value"] = f"{pts[-1]['value']:.1f}%"
            snapshot["kpis"]["unemployment_rate"]["asOf"] = pts[-1]["date"]
        if "employment_total" in sc_live:
            emp_chg = compute_mom_diff(sc_live["employment_total"])
            if emp_chg:
                snapshot["series"]["employment_change"]["points"] = emp_chg[-120:]
                latest_emp = emp_chg[-1]
                snapshot["kpis"]["employment_change"]["value"] = f"{latest_emp['value']:+.1f}k"
                snapshot["kpis"]["employment_change"]["asOf"] = latest_emp["date"]
                if len(emp_chg) >= 3:
                    avg3 = sum(p["value"] for p in emp_chg[-3:]) / 3.0
                    snapshot["kpis"]["employment_change"]["delta"] = f"3-mo avg {avg3:+.0f}k"
        if "cpi_all_items" in sc_live:
            yoy = compute_yoy(sc_live["cpi_all_items"])
            if yoy:
                snapshot["series"]["cpi_headline"]["points"] = yoy[-120:]
                snapshot["kpis"]["cpi_headline"]["value"] = f"{yoy[-1]['value']:.1f}%"
                snapshot["kpis"]["cpi_headline"]["asOf"] = yoy[-1]["date"]
        if "housing_starts_saar" in sc_live:
            pts = sc_live["housing_starts_saar"]
            snapshot["series"]["housing_starts"]["points"] = pts[-120:]
            snapshot["kpis"]["housing_starts"]["value"] = f"{pts[-1]['value']:.1f}k"
            snapshot["kpis"]["housing_starts"]["asOf"] = pts[-1]["date"]
        if "real_gdp_level" in sc_live:
            gdp_ann = compute_quarterly_annualized(sc_live["real_gdp_level"])
            if gdp_ann:
                snapshot["series"]["real_gdp"]["points"] = gdp_ann[-40:]
                latest_gdp = gdp_ann[-1]
                snapshot["kpis"]["real_gdp"]["value"] = f"{latest_gdp['value']:.1f}%"
                snapshot["kpis"]["real_gdp"]["asOf"] = latest_gdp["date"]
                if len(gdp_ann) >= 2:
                    delta_pp = latest_gdp["value"] - gdp_ann[-2]["value"]
                    snapshot["kpis"]["real_gdp"]["delta"] = f"{delta_pp:+.1f} pp"

        # Update provincial unemployment & CPI YoY in the Provincial table (feeds Canada Map)
        prov_unemp_map = {
            "Ontario": "unemp_on",
            "Quebec": "unemp_qc",
            "British Columbia": "unemp_bc",
            "Alberta & Prairies": "unemp_ab",
            "Atlantic Canada": "unemp_ns",
        }
        prov_cpi_map = {
            "Ontario": "cpi_on",
            "Quebec": "cpi_qc",
            "British Columbia": "cpi_bc",
            "Alberta & Prairies": "cpi_ab",
            "Atlantic Canada": "cpi_ns",
        }
        for row in snapshot.get("tables", {}).get("provinces", []):
            region = row.get("region")
            u_key = prov_unemp_map.get(region)
            if u_key and u_key in sc_live and sc_live[u_key]:
                row["unemployment"] = f"{sc_live[u_key][-1]['value']:.1f}%"
            c_key = prov_cpi_map.get(region)
            if c_key and c_key in sc_live and sc_live[c_key]:
                c_yoy = compute_yoy(sc_live[c_key])
                if c_yoy:
                    row["cpiYoy"] = f"{c_yoy[-1]['value']:.1f}%"

    # 3. Sync official Bank of Canada & StatCan The Daily RSS/Atom feeds into newsreel
    live_news = fetch_official_newsreel()
    if live_news:
        existing = snapshot.get("newsreel", [])
        seen_urls = {str(it.get("url", "")).strip() for it in existing}
        merged = []
        for item in live_news:
            if item["url"] not in seen_urls:
                merged.append(item)
                seen_urls.add(item["url"])
        if merged:
            snapshot["newsreel"] = (merged + existing)[:12]
            updated_sources.append("BoC & StatCan RSS Feeds")

    if updated_sources:
        now = datetime.now(timezone.utc)
        snapshot["meta"]["lastUpdated"] = now.strftime("%Y-%m-%dT%H:%M:%SZ")
        snapshot["meta"]["asOfLabel"] = now.strftime("%b %d, %Y").replace(" 0", " ")
        snapshot["meta"]["liveSyncSources"] = updated_sources
        snapshot["meta"]["sourcesVerified"] = {"boc": bool(boc_live), "statcan": bool(sc_live)}
        DATA_PATH.write_text(json.dumps(snapshot, indent=2) + "\n", encoding="utf-8")
        print(f"[ok] Updated {DATA_PATH} from {', '.join(updated_sources)}")
    else:
        print("[info] No upstream updates fetched; keeping existing snapshot intact.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
