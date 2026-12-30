#!/usr/bin/env python3
"""Build the compact opponent boxscore archives used by 경기 상세.

Sources are the public static archives that already store both teams' official
boxscores (`kbo.hitters`, `kbo.pitchers`):

  * `data/kbo_game_records-{2001..2026}-*.json` -> `data/opp-boxscores-{year}.json`
  * `data/futures_game_records-{2024,2025,2026}-*.json` -> `data/opp-boxscores-futures-{2024,2025,2026}.json`

One compact file per season keeps the page light: opening a 2015 game fetches
only `opp-boxscores-2015.json`. The files are kept separate from
`events-*.json`, `kbo_game_records-*.json` and `manifest.json` so a later
Supabase re-export cannot overwrite them.

Included games: finished regular-season and postseason games (KBO) / finished
Futures League games, where both opponent batting and pitching lines exist.
Exhibition games (시범경기), cancelled/unstarted games and games with a boxscore
without innings pitched are skipped. 2009 Woori Heroes rows keep an empty
`opp` in the source archive, so the opponent name falls back to '우리'.
"""
from __future__ import annotations

import glob
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
GENERATED_AT = "2026-12-29"
KBO_YEARS = range(2001, 2027)
FUTURES_YEARS = (2024, 2025, 2026)
KBO_STAGES = ("", "와일드카드", "준플레이오프", "플레이오프", "한국시리즈")
BATTING_FIELDS = (
    "name", "atBats", "hits", "doubles", "triples", "homeRuns", "stolenBases",
    "runs", "rbi", "walks", "hitByPitch", "order", "position",
)
PITCHING_FIELDS = (
    "name", "innings", "era", "hits", "homeRuns", "strikeouts", "walks",
    "hitByPitch", "runs", "earnedRuns", "result", "starter", "pitches",
)
# Source rows that omit `opp`: (league, teamId) -> display name.
OPP_NAME_FALLBACK = {("kbo", "WO"): "우리"}


def compact(player: dict, fields: tuple[str, ...]) -> dict:
    # Keep nulls present in the source (Futures pitchers' walks/HBP, a few
    # stolenBases) so the screen shows '—' exactly like the Doosan table.
    return {key: player[key] for key in fields if key in player}


def extract(row: dict, league: str, season: int) -> tuple[dict | None, str]:
    """Return (game entry, '') or (None, skip reason)."""
    body = row.get("body") or {}
    if body.get("type") != league:
        return None, "type"
    if body.get("status") != "final":
        return None, "status:" + str(body.get("status") or "")
    stage = body.get("stage") or ""
    if league == "kbo" and stage not in KBO_STAGES:
        return None, "stage:" + (stage or "")
    score = body.get("score") or {}
    if str(score.get("d", "")) == "" or str(score.get("v", "")) == "":
        return None, "score"
    kbo = body.get("kbo") or {}
    hitters = kbo.get("hitters")
    pitchers = kbo.get("pitchers")
    if not isinstance(hitters, list) or not isinstance(pitchers, list):
        return None, "boxscore"
    opp_hitters = [
        p for team in hitters for p in (team or [])
        if isinstance(p, dict) and p.get("teamId") and p.get("teamId") != "OB"
    ]
    opp_pitchers = [
        p for team in pitchers for p in (team or [])
        if isinstance(p, dict) and p.get("teamId") and p.get("teamId") != "OB"
    ]
    if not opp_hitters or not opp_pitchers:
        return None, "opponent-rows"
    opp_team_ids = {p.get("teamId") for p in opp_hitters + opp_pitchers}
    if len(opp_team_ids) != 1:
        raise SystemExit(f"ambiguous opponent team ids for {row.get('game_id')}: {opp_team_ids}")
    opp_team_id = next(iter(opp_team_ids))
    if not any(str(p.get("innings") or "").strip() for p in opp_pitchers):
        return None, "innings"
    opp_name = str(body.get("opp") or "").strip() or OPP_NAME_FALLBACK.get((league, opp_team_id), "")
    if not opp_name:
        return None, "opponent-name"
    if not body.get("date"):
        return None, "date"
    return {
        "date": body.get("date"),
        "opp": opp_name,
        "stage": stage,
        "homeAway": body.get("homeAway") or "",
        "oppTeamId": opp_team_id,
        "batting": [compact(p, BATTING_FIELDS) for p in opp_hitters],
        "pitching": [compact(p, PITCHING_FIELDS) for p in opp_pitchers],
    }, ""


def build_season(league: str, season: int) -> dict:
    if league == "futures":
        files = sorted(glob.glob(str(DATA / f"futures_game_records-{season}-*.json")))
        source = f"KBO 퓨처스리그 공식 경기 기록 (BEARStat futures_game_records {season} 아카이브)"
        out = DATA / f"opp-boxscores-futures-{season}.json"
    else:
        files = sorted(glob.glob(str(DATA / f"kbo_game_records-{season}-*.json")))
        source = f"KBO 공식 경기 기록 (BEARStat kbo_game_records {season} 아카이브)"
        out = DATA / f"opp-boxscores-{season}.json"
    if len(files) != 1:
        raise SystemExit(f"expected one {season} {league} archive, found {len(files)}")
    rows = json.loads(pathlib.Path(files[0]).read_text(encoding="utf-8"))
    games: dict[str, dict] = {}
    skipped: dict[str, int] = {}
    for row in rows:
        entry, reason = extract(row, league, season)
        if entry is None:
            skipped[reason] = skipped.get(reason, 0) + 1
            continue
        games[row["game_id"]] = entry
    payload = {
        "schemaVersion": 1,
        "season": season,
        "league": league,
        "source": source,
        "generatedAt": GENERATED_AT,
        "count": len(games),
        "games": dict(sorted(games.items(), key=lambda kv: (kv[1]["date"] or "", kv[0]))),
    }
    out.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    bat = sum(len(g["batting"]) for g in games.values())
    pit = sum(len(g["pitching"]) for g in games.values())
    return {
        "file": out.name, "season": season, "league": league, "games": len(games),
        "batters": bat, "pitchers": pit, "skipped": sum(skipped.values()),
        "skip_reasons": skipped, "bytes": out.stat().st_size,
    }


def main() -> int:
    totals = {"games": 0, "batters": 0, "pitchers": 0, "skipped": 0}
    for league, years in (("kbo", KBO_YEARS), ("futures", FUTURES_YEARS)):
        for year in years:
            r = build_season(league, year)
            for k in totals:
                totals[k] += r[k]
            reasons = ",".join(f"{k}={v}" for k, v in sorted(r["skip_reasons"].items()))
            print(f"{r['file']}: {r['games']} games, {r['batters']} batters, {r['pitchers']} pitchers, "
                  f"skipped {r['skipped']} ({reasons}), {r['bytes']} bytes")
    print(f"total: {totals['games']} games, {totals['batters']} batters, {totals['pitchers']} pitchers, "
          f"skipped {totals['skipped']}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
