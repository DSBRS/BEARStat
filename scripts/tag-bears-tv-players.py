#!/usr/bin/env python3
"""Tag every BEARS TV archive row in data/bears-tv/{YYYY}.json with Doosan Bears players.

Dictionary source = the BEARStat PLAYER ARCHIVE built into index.html
(`jersey_number_data` + `career_catalog_data` Doosan players + `data/bears-entry.json`),
so opponent-team players never enter the dictionary.

Matching rules:
  * 3+ character names: plain substring match on NFC-normalised text, with explicit
    guards for known substring collisions (하이라이트/라이트, 플레이어/레이어, ...).
  * 2 character names: only with an unambiguous boundary (`#이름` or `이름 선수/투수/타자/포수`).
  * Tags that the channel puts on nearly every video (default channel tags, >=300 videos,
    e.g. `이승엽` since 2024) are ignored so they never tag 2,000 videos at once.
  * Known same-name collisions with opponent players / celebrities whose every Doosan
    appearance is outside the 2015+ archive era are excluded from the dictionary.

The raw YouTube snippet cache (video_meta.jsonl with id/title/description/tags) is kept
outside the repo. Usage:
  python3 scripts/tag-bears-tv-players.py --meta /path/video_meta.jsonl [--dry-run] [--stats stats.json]
"""
import argparse
import collections
import json
import os
import re
import sys
import unicodedata

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_REPO = os.path.abspath(os.path.join(HERE, ".."))

MAX_PLAYERS = 8  # chips shown on a card; data keeps every matched player for search
DEFAULT_TAG_MIN_VIDEOS = 300

# Doosan-archive people whose name collides with an opponent player / celebrity and
# whose own Doosan playing career lies before the 2015~ archive (so every hit was wrong).
EXCLUDED_NAMES = {
    "윤석민",   # KIA/NC/넥센 투수 윤석민 (두산 윤석민 타자는 2004~2013)
    "박종훈",   # SK/SSG 투수 박종훈 (두산 박종훈은 1983~1989)
    "장원영",   # 아이즈원/IVE 장원영 (두산 장원영은 2000~2002)
    "강산",     # 스포츠동아 기자 강산 (두산 강산은 2022~2023, 단 2자)
    "김광현",   # SK/SSG 투수 김광현 (두산 김광현은 1994~1997)
    "김광수",   # KIA 투수 김광수 (OB 김광수는 1982~1992)
    "이재학",   # NC 투수 이재학 (두산 이재학은 2010 한 해)
    "구자욱",   # 삼성 구자욱 (두산 등번호 107 기록은 2016 한 해)
    "정대현",   # 롯데/KT 투수 정대현 (두산 정대현은 2010~2014)
}

# Substring-collision guards applied to 3+ character names.
SUBSTRING_GUARDS = {
    "라이트": r"(?<!하이)라이트",     # 하이라이트
    "레이어": r"(?<!플)레이어",       # 플레이어
    "공유선": r"공유선(?!배)",        # 중대공유선배
    "리오스": r"(?<!올)리오스",       # 올리오스 (Orioles)
}

# Channel nicknames that point at a Doosan player without his full name. Applied only to
# videos from `since` onward: `순이` = 박준순 (2025 신인). Guards skip 인순이(가수),
# 콩순이(캐릭터), 럽순이(2016) and 순이익.
NICKNAME_RULES = [
    ("박준순", "2025-01-01", re.compile(r"(?<!인)(?<!콩)(?<!럽)순이(?!익)")),
]

# 2026 KBO All-Star Game: every main 올스타 video carries the six Doosan all-stars.
# (주니어 올스타·퓨처스 올스타 use their own exact MANUAL_OVERRIDES lists.)
ALLSTAR_2026_DEFAULT = ["양의지", "정수빈", "박찬호", "이영하", "곽빈", "박준순"]

# 2026 곰들의 모임 두파민 매치(2026-11-28) 출전 엔트리 — index.html CLUB_MATCH_RECORDS의
# 양 팀 라인업·스페셜 엔트리·실제 등판 투수 36명. 두파민 제목 영상에 모두 붙인다.
DOOPAMINE_MATCH_2026_ROSTER = [
    "김대한", "오재일", "곽빈", "김정우", "최민석", "이영하", "유희관", "이용찬", "이병헌", "김동주", "최준호",
    "박찬호", "민병헌", "서준오", "최주형", "김택연", "더스틴 니퍼트", "윤태호", "박정수", "김영현", "이현승", "김한중",
    "박성재", "전다민", "강승호", "박지훈", "홍성호", "김민석", "오명진", "이유찬", "안재석", "양의지", "김재호", "양석환",
    "류승민", "조수행",
]

STAFF_ROLES = ("코치", "감독")

# Hand-curated player chips for videos whose title/description/tags don't name the players
# (e.g. shorts, awards or 체조 clips that only show them), or where the channel's hashtags
# list the right players in a different order. Used verbatim instead of the automatic
# matches, so a re-run keeps the exact list and order.
MANUAL_OVERRIDES = {
    "niTdBx0nMdc": ["김택연", "이병헌"],
    "enTAGgw8lGU": ["이병헌", "김택연", "이영하", "최민석", "최승용", "윤태호"],
    "ElCf2xbG1Io": ["이병헌", "김택연", "이영하", "최민석", "최승용", "윤태호"],
    "p1sgiLtWygw": ["이병헌", "김택연", "이영하", "최민석", "최승용", "윤태호"],
    "MyV4yIj2nVk": ["이영하", "김택연", "이병헌"],
    "7IkbFFBj2jI": ["김택연", "윤태호", "이병헌", "최민석", "이영하", "최승용"],
    "w9qMNqRvcVY": ["김동주", "김영현", "류승민"],
    "mJtrCkapGSY": ["김동주", "김영현", "류승민"],
    "umEpAX0ZCs8": ["이병헌", "김택연"],
    "15iVW8uVQZo": ["류승민", "서준오", "김동주", "김정우", "윤태호", "김민석", "박찬호", "박치국", "전다민", "최승용", "이영하", "윤준호", "오명진", "김택연", "정수빈", "조수행", "박신지", "양석환", "김영현", "강승호", "임종성", "김대한", "이병헌", "박지훈"],
    "Nlb1TeoqzXw": ["김지우", "설재민"],
    "AdCw7EFYpbk": ["이영하", "이하민", "이한나", "박찬호", "박새얀", "박이얀", "양의지", "양소윤", "양소율", "정수빈", "정은우", "박하솜"],
    "a-mBomxCTHo": ["박민준", "최주형", "심건보", "김주오", "김재호", "정수빈"],
    "Wb_FNlbAkBo": ["호세 수아레즈"],
    "d_4_OyekjDw": ["곽빈"],
    "UqwwdWU4WXY": ["김대한", "전다민"],
    "lSa4ku_h7Aw": ["임종성"],
    "Am_smTHK2H0": ["김동준"],
    "0WTuUro9ruc": ["박준순", "이병헌", "김동주", "김영현", "김주오", "김대한", "최종인", "김택연", "김정우", "강태완", "곽빈", "김민석", "윤준호", "김인태"],
}


def nfc(text):
    return unicodedata.normalize("NFC", text or "")


def norm_name(name):
    return nfc(name).strip()


def template_json(html, template_id):
    m = re.search(r'<template id="%s">(.*?)</template>' % re.escape(template_id), html, re.S)
    if not m:
        raise SystemExit("template not found in index.html: " + template_id)
    return json.loads(m.group(1))


def load_dictionary(repo):
    html = open(os.path.join(repo, "index.html"), encoding="utf-8").read()
    jersey = template_json(html, "jersey_number_data")
    catalog = template_json(html, "career_catalog_data")
    entry_path = os.path.join(repo, "data", "bears-entry.json")
    entry = json.load(open(entry_path, encoding="utf-8"))["players"] if os.path.exists(entry_path) else []

    jersey_rows = collections.defaultdict(list)
    for row in jersey["records"]:
        jersey_rows[norm_name(row["name"])].append(row)

    catalog_doosan = collections.defaultdict(list)
    for p in catalog["players"]:
        teams = p.get("teams") or []
        is_doosan = bool(
            p.get("bearsSeasons")
            or p.get("bearsMembershipRanges")
            or p.get("listed")
            or "두산" in teams
            or "OB" in teams
            or "두산" in str(p.get("clubCareer") or "")
        )
        if is_doosan:
            catalog_doosan[norm_name(p["name"])].append(p)

    # People who never played for Doosan and only wore a coaching number (70~99) or a staff role.
    staff_only = set()
    for name, rows in jersey_rows.items():
        if name in catalog_doosan:
            continue

        def is_staff(row):
            if row.get("role") in STAFF_ROLES:
                return True
            num = str(row.get("number") or "")
            return num.isdigit() and 70 <= int(num) <= 99

        if all(is_staff(r) for r in rows):
            staff_only.add(name)

    players = {}
    for name in jersey_rows:
        if name in staff_only or name in EXCLUDED_NAMES:
            continue
        players[name] = {"names": {name}, "source": "jersey"}

    flat = lambda s: s.replace(" ", "")

    def archive_key(name, aliases):
        """Entry key for a catalogue name: merge into the archive name it points at."""
        if name in players:
            return name
        hits = [a for a in aliases if a in players]
        if not hits:
            return None
        same = [a for a in hits if flat(name) in flat(a) or flat(a) in flat(name)]
        return sorted(same or hits, key=lambda a: (len(a), a))[0]

    for name, rows in catalog_doosan.items():
        if name in staff_only or name in EXCLUDED_NAMES:
            continue
        aliases = [norm_name(a) for p in rows for a in (p.get("aliases") or [])]
        aliases = [a for a in aliases if a and a not in EXCLUDED_NAMES]
        key = archive_key(name, aliases)
        if key is None:
            key = name
            players[key] = {"names": {name}, "source": "catalog"}
        players[key]["names"].add(name)
        for alias in aliases:
            # a spelling that is another archive player's key belongs to that player
            if alias in jersey_rows and alias != key:
                continue
            players[key]["names"].add(alias)
    for p in entry:
        name = norm_name(p["n"])
        if name in staff_only or name in EXCLUDED_NAMES:
            continue
        key = archive_key(name, [])
        if key is None:
            same = [k for k, info in players.items() if name in info["names"] or flat(name) in flat(k)]
            key = sorted(same, key=lambda k: (len(k), k))[0] if same else None
        if key is None:
            key = name
            players[key] = {"names": {name}, "source": "entry"}
        players[key]["names"].add(name)
    # 개명 전 이름(등번호 아카이브) — 예: 김태영 ← 김상현
    for current, former in (jersey.get("formerNames") or {}).items():
        current = norm_name(current)
        former = norm_name(former)
        if current in players and former and former not in EXCLUDED_NAMES:
            players[current]["names"].add(former)

    # An alias that is itself another player's canonical name belongs to that player.
    canonical = set(players)
    for name, info in players.items():
        info["names"] = {sp for sp in info["names"] if sp == name or sp not in canonical}
        info["profile"] = jersey_profile_name(name, info["names"], jersey_rows)
    return players, staff_only


def jersey_profile_name(name, spellings, jersey_rows):
    """PLAYER ARCHIVE name used as `#/numbers?player=<name>` key.

    Foreign players are matched by their short catalogue name (e.g. 니퍼트) while the
    number archive stores the full uniform name (더스틴 니퍼트), so pick the archive name
    from the player's aliases.
    """
    if name in jersey_rows:
        return name
    candidates = sorted(sp for sp in spellings if sp in jersey_rows)
    if not candidates:
        return name
    flat = lambda s: s.replace(" ", "")
    preferred = [c for c in candidates if flat(name) in flat(c)]
    pool = preferred or candidates
    return sorted(pool, key=lambda c: (len(c), c))[0]


def compile_rules(players):
    owner = {}
    for name, info in players.items():
        for sp in sorted(info["names"], key=len, reverse=True):
            if len(sp) < 2 or sp in owner:
                continue
            owner[sp] = name
    rules = []
    for sp, name in owner.items():
        if len(sp) >= 3:
            pattern = SUBSTRING_GUARDS.get(sp, re.escape(sp))
        else:
            esc = re.escape(sp)
            pattern = r"(?:#%s(?![가-힣]))|(?:(?<![가-힣])%s(?=\s?(?:선수|투수|타자|포수)))" % (esc, esc)
        rules.append((sp, name, re.compile(pattern)))
    # longest spellings first so '더스틴 니퍼트' wins a position over '니퍼트'
    rules.sort(key=lambda r: (-len(r[0]), r[0]))
    return rules


def default_channel_tags(meta_rows, min_videos):
    counts = collections.Counter()
    for row in meta_rows:
        for tag in {nfc(t) for t in (row.get("tags") or [])}:
            if tag:
                counts[tag] += 1
    return {tag for tag, count in counts.items() if count >= min_videos}


def match_players(text, rules):
    """Return {canonical: [first_pos, mentions]} for every player matched in `text`."""
    hits = {}
    for sp, name, rx in rules:
        pos = None
        count = 0
        for m in rx.finditer(text):
            count += 1
            if pos is None:
                pos = m.start()
        if pos is None:
            continue
        prev = hits.get(name)
        if prev is None:
            hits[name] = [pos, count]
        else:
            prev[0] = min(prev[0], pos)
            prev[1] += count
    return hits


def nickname_hits(text, date):
    """Return {canonical: [first_pos, count]} for NICKNAME_RULES active on `date`."""
    hits = {}
    for name, since, rx in NICKNAME_RULES:
        if not date or date < since:
            continue
        pos = None
        count = 0
        for m in rx.finditer(text):
            count += 1
            if pos is None:
                pos = m.start()
        if count:
            hits[name] = [pos, count]
    return hits


def rank_players(title_text, full_text, rules, date=None):
    """Order matched players: title mentions first (title order), then most-mentioned,
    then first appearance in description/tags."""
    title_hits = match_players(title_text, rules)
    full_hits = match_players(full_text, rules)
    for src, dst in ((nickname_hits(title_text, date), title_hits), (nickname_hits(full_text, date), full_hits)):
        for name, (pos, count) in src.items():
            if name in dst:
                dst[name][0] = min(dst[name][0], pos)
                dst[name][1] += count
            else:
                dst[name] = [pos, count]
    names = set(title_hits) | set(full_hits)

    def key(name):
        if name in title_hits:
            return (0, title_hits[name][0], -full_hits[name][1], name)
        return (1, -full_hits[name][1], full_hits[name][0], name)

    return sorted(names, key=key), title_hits


def build_text(title, meta, default_tags):
    title_n = nfc(title)
    desc_n = nfc((meta or {}).get("description") or "")
    tags_n = " ".join(nfc(t) for t in ((meta or {}).get("tags") or []) if nfc(t) not in default_tags)
    return title_n + "\n" + desc_n + "\n" + tags_n


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--repo", default=DEFAULT_REPO)
    ap.add_argument("--meta", required=True, help="video_meta.jsonl with id/title/description/tags")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--stats", default="")
    ap.add_argument("--no-write", action="store_true")
    args = ap.parse_args()

    repo = os.path.abspath(args.repo)
    data_dir = os.path.join(repo, "data", "bears-tv")
    players, staff_only = load_dictionary(repo)
    rules = compile_rules(players)
    meta_rows = [json.loads(line) for line in open(args.meta, encoding="utf-8") if line.strip()]
    meta = {r["id"]: r for r in meta_rows}
    default_tags = default_channel_tags(meta_rows, DEFAULT_TAG_MIN_VIDEOS)

    index_path = os.path.join(data_dir, "index.json")
    index = json.load(open(index_path, encoding="utf-8"))
    cat_names = list(index["categories"].keys())

    years = sorted(f[:-5] for f in os.listdir(data_dir) if f.endswith(".json") and f[:-5].isdigit())
    written = {}
    stats = {
        "total": 0, "titleOnly": 0, "all": 0, "newlyFound": 0,
        "titleByCat": collections.Counter(), "allByCat": collections.Counter(),
        "perPlayer": collections.Counter(), "perPlayerTitle": collections.Counter(),
        "newlyByPlayer": collections.Counter(), "capped": 0, "maxPlayers": 0,
        "taggedRows": 0, "distinctPlayers": 0,
    }
    newly_samples = []
    missing_meta = 0

    for year in years:
        path = os.path.join(data_dir, year + ".json")
        rows = json.load(open(path, encoding="utf-8"))
        out_rows = []
        for row in rows:
            base = list(row[:5])
            vid, title, cat = base[0], base[3], base[4]
            stats["total"] += 1
            m = meta.get(vid)
            if m is None:
                missing_meta += 1
            title_text = nfc(title)

            def profile(names):
                seen, out = set(), []
                for n in names:
                    p = players[n]["profile"] if n in players else n
                    if p not in seen:
                        seen.add(p)
                        out.append(p)
                return out

            ordered, title_found = rank_players(title_text, build_text(title, m, default_tags) if m else title_text, rules, base[1])
            title_hits = profile([n for n in ordered if n in title_found])
            all_hits = profile(ordered)
            manual_override = MANUAL_OVERRIDES.get(vid)
            if manual_override is not None:
                all_hits = profile(manual_override)
            if year == "2026" and "올스타" in nfc(title) and "주니어" not in nfc(title) and "퓨처스" not in nfc(title):
                all_hits = profile(all_hits + [n for n in ALLSTAR_2026_DEFAULT if n not in all_hits])
            if year == "2026" and "두파민" in nfc(title):
                all_hits = profile(all_hits + [n for n in DOOPAMINE_MATCH_2026_ROSTER if n not in all_hits])
            if title_hits:
                stats["titleOnly"] += 1
                stats["titleByCat"][cat] += 1
            for name in title_hits:
                stats["perPlayerTitle"][name] += 1
            if all_hits:
                stats["all"] += 1
                stats["allByCat"][cat] += 1
                stats["maxPlayers"] = max(stats["maxPlayers"], len(all_hits))
                if len(all_hits) > MAX_PLAYERS:
                    stats["capped"] += 1
                for name in all_hits:
                    stats["perPlayer"][name] += 1
                for name in all_hits:
                    if name not in title_hits:
                        stats["newlyByPlayer"][name] += 1
                if not title_hits:
                    stats["newlyFound"] += 1
                    if len(newly_samples) < 15:
                        newly_samples.append({
                            "id": vid, "date": base[1], "title": title, "cat": cat,
                            "players": all_hits[:MAX_PLAYERS],
                        })
                out_rows.append(base + [all_hits])
            else:
                out_rows.append(base)
        written[year] = out_rows

    # per-category table + markdown summary
    stats["distinctPlayers"] = len(stats["perPlayer"])
    print(f"players in dictionary: {len(players)} (staff-only skipped: {len(staff_only)}, excluded collisions: {len(EXCLUDED_NAMES)})")
    print(f"default channel tags ignored ({len(default_tags)}): {sorted(default_tags)}")
    print(f"total {stats['total']} | title-only {stats['titleOnly']} ({stats['titleOnly']/stats['total']*100:.1f}%) | "
          f"title+desc+tags {stats['all']} ({stats['all']/stats['total']*100:.1f}%) | newly found {stats['newlyFound']} | missing meta {missing_meta}")
    print("per category:")
    for c in cat_names:
        t, a = stats["titleByCat"][c], stats["allByCat"][c]
        total_c = sum(1 for y in years for r in json.load(open(os.path.join(data_dir, y + '.json'))) if r[4] == c) if args.dry_run else 0
        print(f"  {c:10s} title {t:5d} -> all {a:5d} (+{a-t})")
    print(f"max players on one video: {stats['maxPlayers']} | rows over {MAX_PLAYERS} chips: {stats['capped']} | distinct players matched: {stats['distinctPlayers']}")
    print("top 20 players:")
    for name, count in stats["perPlayer"].most_common(20):
        print(f"  {count:4d} (title {stats['perPlayerTitle'][name]:3d}, +{stats['newlyByPlayer'][name]:3d}) {name}")

    if args.stats:
        payload = {
            "total": stats["total"], "titleOnly": stats["titleOnly"], "all": stats["all"],
            "newlyFound": stats["newlyFound"], "titleByCat": dict(stats["titleByCat"]),
            "allByCat": dict(stats["allByCat"]),
            "perPlayer": stats["perPlayer"].most_common(),
            "perPlayerTitle": stats["perPlayerTitle"].most_common(),
            "newlyByPlayer": stats["newlyByPlayer"].most_common(),
            "capped": stats["capped"], "maxPlayers": stats["maxPlayers"],
            "distinctPlayers": stats["distinctPlayers"], "newlySamples": newly_samples,
            "defaultTags": sorted(default_tags), "dictionarySize": len(players),
        }
        json.dump(payload, open(args.stats, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

    if args.dry_run or args.no_write:
        return

    for year, rows in written.items():
        with open(os.path.join(data_dir, year + ".json"), "w", encoding="utf-8") as f:
            json.dump(rows, f, ensure_ascii=False, separators=(",", ":"))
            f.write("\n")

    index["playerTaggedCount"] = stats["all"]
    from datetime import datetime, timedelta, timezone
    index["updatedAt"] = datetime.now(timezone(timedelta(hours=9))).replace(microsecond=0).isoformat()
    with open(index_path, "w", encoding="utf-8") as f:
        json.dump(index, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    print("wrote", len(written), "year files; index.playerTaggedCount =", index["playerTaggedCount"], "updatedAt =", index["updatedAt"])


if __name__ == "__main__":
    main()
