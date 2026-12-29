#!/usr/bin/env python3
"""Build the compact 2026 opponent boxscore archive used by 경기 상세.

Source: the public static archive `data/kbo_game_records-2026-*.json`, which
already stores both teams' KBO official boxscores (`kbo.hitters`,
`kbo.pitchers`). The file is kept separate from `events-2026-*.json` and
`manifest.json` so a later Supabase re-export cannot overwrite the 2026
opponent boxscores.
"""
from __future__ import annotations

import glob
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "opp-boxscores-2026.json"
GENERATED_AT = "2026-12-29"
BATTING_FIELDS = (
    "name", "atBats", "hits", "doubles", "triples", "homeRuns", "stolenBases",
    "runs", "rbi", "walks", "hitByPitch", "order", "position",
)
PITCHING_FIELDS = (
    "name", "innings", "era", "hits", "homeRuns", "strikeouts", "walks",
    "hitByPitch", "runs", "earnedRuns", "result", "starter", "pitches",
)


def compact(player: dict, fields: tuple[str, ...]) -> dict:
    return {key: player[key] for key in fields if key in player and player[key] is not None}


def is_final_kbo(body: dict) -> bool:
    if body.get("type") != "kbo" or body.get("status") != "final":
        return False
    stage = body.get("stage") or ""
    if stage not in ("", "와일드카드"):
        return False
    score = body.get("score") or {}
    return str(score.get("d", "")) != "" and str(score.get("v", "")) != ""


def main() -> int:
    files = sorted(glob.glob(str(ROOT / "data" / "kbo_game_records-2026-*.json")))
    if len(files) != 1:
        print(f"expected one 2026 kbo_game_records archive, found {len(files)}", file=sys.stderr)
        return 1
    rows = json.loads(pathlib.Path(files[0]).read_text(encoding="utf-8"))
    games: dict[str, dict] = {}
    skipped: list[str] = []
    for row in rows:
        body = row.get("body") or {}
        if body.get("type") != "kbo":
            continue
        if not is_final_kbo(body):
            skipped.append(row.get("game_id", ""))
            continue
        kbo = body.get("kbo") or {}
        hitters = [p for team in (kbo.get("hitters") or []) for p in team if isinstance(p, dict)]
        pitchers = [p for team in (kbo.get("pitchers") or []) for p in team if isinstance(p, dict)]
        opp_hitters = [p for p in hitters if p.get("teamId") and p.get("teamId") != "OB"]
        opp_pitchers = [p for p in pitchers if p.get("teamId") and p.get("teamId") != "OB"]
        if not opp_hitters or not opp_pitchers:
            skipped.append(row.get("game_id", ""))
            continue
        opp_team_ids = {p.get("teamId") for p in opp_hitters + opp_pitchers}
        if len(opp_team_ids) != 1:
            print(f"ambiguous opponent team ids for {row.get('game_id')}: {opp_team_ids}", file=sys.stderr)
            return 1
        games[row["game_id"]] = {
            "date": body.get("date"),
            "opp": body.get("opp"),
            "stage": body.get("stage") or "",
            "homeAway": body.get("homeAway") or "",
            "oppTeamId": next(iter(opp_team_ids)),
            "batting": [compact(p, BATTING_FIELDS) for p in opp_hitters],
            "pitching": [compact(p, PITCHING_FIELDS) for p in opp_pitchers],
        }
    payload = {
        "schemaVersion": 1,
        "season": 2026,
        "source": "KBO 공식 경기 기록 (BEARStat kbo_game_records 2026 아카이브)",
        "generatedAt": GENERATED_AT,
        "count": len(games),
        "games": dict(sorted(games.items(), key=lambda kv: (kv[1]["date"] or "", kv[0]))),
    }
    OUT.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)}: {len(games)} games, {OUT.stat().st_size} bytes (skipped {len(skipped)})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
