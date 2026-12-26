#!/usr/bin/env python3
"""Enrich data/chinese-skills-vsro.json and generate data/chinese-passives-buffs-vsro.json
directly from ESTEL_VSRO188 dbo._RefSkill.jsonl.

No fabricated or interpolated skill values: every value comes from Service=1 rows in
ESTEL_VSRO188 dbo._RefSkill.jsonl.
"""
import json
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
ESTEL_REFSKILL = Path(r"C:\SilkroadStudio\03_Assets\MasterData\SHARD\ESTEL_VSRO188\v0.1.0\capture_a\tables\dbo._RefSkill.jsonl")
VSRO_SKILLS_PATH = REPO_ROOT / "data" / "chinese-skills-vsro.json"
PASSIVES_OUT_PATH = REPO_ROOT / "data" / "chinese-passives-buffs-vsro.json"

TAG_ATT = 6386804      # 'att'
TAG_DA = 25697         # 'da'
TAG_CR = 25458         # 'cr'
TAG_MC = 28003         # 'mc'
TAG_HPI = 6844521      # 'hpi'
TAG_MPI = 7172201      # 'mpi'
TAG_DRU = 6582901      # 'dru'
TAG_DGMP = 1684499824  # 'dgmp'
TAG_BR = 25202         # 'br'
TAG_HR = 26738         # 'hr'
TAG_ER = 25970         # 'er'
TAG_DEFP = 1684366960  # 'defp'


def parse_params(row):
    params = {}
    n = len(row)
    for i in range(66, n):
        v = int(row[i])
        if v == TAG_ATT and i + 5 < n:
            params["att"] = {
                "flags": int(row[i + 1]),
                "primary": int(row[i + 2]),
                "min": int(row[i + 3]),
                "max": int(row[i + 4]),
                "secondary": int(row[i + 5]),
            }
        elif v == TAG_DA and i + 1 < n:
            params["da"] = int(row[i + 1])
        elif v == TAG_CR and i + 2 < n:
            params["cr"] = (int(row[i + 1]), int(row[i + 2]))
        elif v == TAG_MC and i + 2 < n:
            params["mc"] = (int(row[i + 1]), int(row[i + 2]))
        elif v == TAG_HPI and i + 1 < n:
            params["hpi"] = int(row[i + 1])
        elif v == TAG_MPI and i + 1 < n:
            params["mpi"] = int(row[i + 1])
        elif v == TAG_DRU and i + 2 < n:
            params["dru"] = (int(row[i + 1]), int(row[i + 2]))
        elif v == TAG_DGMP and i + 1 < n:
            params["dgmp"] = int(row[i + 1])
        elif v == TAG_BR and i + 2 < n:
            params["br"] = (int(row[i + 1]), int(row[i + 2]))
        elif v == TAG_HR and i + 1 < n:
            params["hr"] = int(row[i + 1])
        elif v == TAG_ER and i + 1 < n:
            params["er"] = int(row[i + 1])
        elif v == TAG_DEFP and i + 1 < n:
            params["defp"] = int(row[i + 1])
    return params


def order_chain_rows(rows, estel_by_id):
    """Order rows sharing the same skillLevel by Basic_ChainCode link order (1S -> 2S -> ...)."""
    if len(rows) <= 1:
        return rows
    by_id = {int(r[0]): r for r in rows}
    next_map = {}
    targets = set()
    for r in rows:
        sid = int(r[0])
        er = estel_by_id[sid]
        nxt = int(er[9])
        if nxt in by_id and nxt != sid:
            next_map[sid] = nxt
            targets.add(nxt)

    heads = sorted(sid for sid in by_id if sid not in targets)
    ordered = []
    visited = set()
    for head in heads:
        cur = head
        while cur in by_id and cur not in visited:
            visited.add(cur)
            ordered.append(by_id[cur])
            cur = next_map.get(cur)
    for sid in sorted(by_id):
        if sid not in visited:
            visited.add(sid)
            ordered.append(by_id[sid])
    return ordered


def main():
    if not ESTEL_REFSKILL.exists():
        raise FileNotFoundError(f"Missing ESTEL_VSRO188 _RefSkill: {ESTEL_REFSKILL}")

    estel_by_id = {}
    estel_ch_service1 = []
    with ESTEL_REFSKILL.open("r", encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line:
                continue
            row = json.loads(line)
            sid = int(row[1])
            estel_by_id[sid] = row
            if int(row[0]) == 1 and str(row[3]).startswith("SKILL_CH_"):
                estel_ch_service1.append(row)

    # 1. Enrich data/chinese-skills-vsro.json
    vsro = json.loads(VSRO_SKILLS_PATH.read_text(encoding="utf-8"))
    missing = 0
    mismatches = 0
    enriched_rows = 0
    da_count = 0
    cr_count = 0
    mc_count = 0

    for gname, g in vsro["groups"].items():
        by_level = {}
        for orig in g["levels"]:
            sid = int(orig[0])
            if sid not in estel_by_id:
                missing += 1
                raise RuntimeError(f"Skill ID {sid} ({gname}) missing in ESTEL_VSRO188")
            er = estel_by_id[sid]
            p = parse_params(er)
            att = p.get("att")
            if not att:
                raise RuntimeError(f"Skill ID {sid} ({gname}) has no att block in ESTEL_VSRO188")
            # Verify indices 0..7 match ESTEL_VSRO188 verbatim
            expected_head = [
                sid,
                int(er[7]),
                int(er[36]),
                att["flags"],
                att["primary"],
                att["min"],
                att["max"],
                att["secondary"],
            ]
            if list(orig[:8]) != expected_head:
                mismatches += 1
                raise RuntimeError(f"Mismatch on {gname} #{sid}: {orig[:8]} != {expected_head}")

            da = p.get("da", 0)
            cr_flat, cr_pct = p.get("cr", (0, 0))
            mc = p.get("mc")
            multi_shot = mc[1] if (mc and mc[0] == 2 and mc[1] > 1) else 1

            if da:
                da_count += 1
            if cr_flat or cr_pct:
                cr_count += 1
            if multi_shot > 1:
                mc_count += 1

            new_row = expected_head + [da, cr_flat, cr_pct, multi_shot]
            by_level.setdefault(expected_head[1], []).append(new_row)
            enriched_rows += 1

        new_levels = []
        for slv in sorted(by_level):
            new_levels.extend(order_chain_rows(by_level[slv], estel_by_id))
        g["levels"] = new_levels

    # Verify normal attacks from ESTEL_VSRO188 (IDs 2, 40, 70)
    normal_attacks = {}
    for key, sid in [("sword", 2), ("blade", 2), ("spear", 40), ("glaive", 40), ("bow", 70)]:
        er = estel_by_id[sid]
        p = parse_params(er)
        att = p["att"]
        mc = p.get("mc")
        ms = mc[1] if (mc and mc[0] == 2 and mc[1] > 1) else 1
        normal_attacks[key] = {
            "id": sid,
            "code": er[3],
            "rate": att["primary"],
            "secondaryPercent": att["secondary"],
            "multiShot": ms,
        }

    vsro["fields"] = [
        "id", "skillLevel", "requiredMasteryLevel", "flags",
        "primaryDamagePercent", "powerMin", "powerMax", "secondaryPercent",
        "downAttackPercent", "critFlat", "critPercent", "multiShot",
    ]
    vsro["normalAttacks"] = normal_attacks
    VSRO_SKILLS_PATH.write_text(json.dumps(vsro, separators=(",", ":")) + "\n", encoding="utf-8")

    # 2. Generate data/chinese-passives-buffs-vsro.json
    specs = {
        "cheolsamHP": ("SKILL_CH_SPEAR_PASSIVE_A", lambda p: p.get("hpi", 0)),
        "forceMP": ("SKILL_CH_WATER_PASSIVE_A", lambda p: p.get("mpi", 0)),
        "firePassivePhyPct": ("SKILL_CH_FIRE_PASSIVE_A", lambda p: p.get("dru", (0, 0))[0]),
        "fireBuffPhyPct": ("SKILL_CH_FIRE_GONGUP_", lambda p: p.get("dru", (0, 0))[0]),
        "lightningBuffMagPct": ("SKILL_CH_LIGHTNING_GWANTONG_", lambda p: p.get("dru", (0, 0))[1]),
        "coldSnowShieldPct": ("SKILL_CH_COLD_SHIELD_", lambda p: p.get("dgmp", 0)),
        "swordPassiveBlock": ("SKILL_CH_SWORD_PASSIVE_A", lambda p: p.get("br", (0, 0))[1]),
        "bowPassiveHitRate": ("SKILL_CH_BOW_PASSIVE_A", lambda p: p.get("hr", 0)),
        "lightningPassiveParry": ("SKILL_CH_LIGHTNING_PASSIVE_A", lambda p: p.get("er", 0)),
        "coldPassivePhyDef": ("SKILL_CH_COLD_PASSIVE_A", lambda p: p.get("defp", 0)),
    }

    passives = {}
    for key, (prefix, extractor) in specs.items():
        exact = not prefix.endswith("_")
        best_by_mastery = {}
        for er in estel_ch_service1:
            grp = str(er[5])
            if (grp == prefix) if exact else grp.startswith(prefix):
                p = parse_params(er)
                val = extractor(p)
                if val <= 0:
                    continue
                req_m = int(er[36])
                entry = [req_m, val, int(er[7]), int(er[1]), str(er[3])]
                prev = best_by_mastery.get(req_m)
                if prev is None or val > prev[1] or (val == prev[1] and entry[3] > prev[3]):
                    best_by_mastery[req_m] = entry
        # Keep monotonically non-decreasing envelope by requiredMasteryLevel
        rows = []
        best_so_far = 0
        for req_m in sorted(best_by_mastery):
            entry = best_by_mastery[req_m]
            if entry[1] > best_so_far:
                best_so_far = entry[1]
                rows.append(entry)
        passives[key] = rows

    # Sanity assertions against known ESTEL_VSRO188 reference values
    def lookup(key, m):
        eligible = [r for r in passives[key] if r[0] <= m]
        return eligible[-1][1] if eligible else 0

    assert lookup("cheolsamHP", 80) == 2079, f"cheolsamHP@80={lookup('cheolsamHP', 80)}"
    assert lookup("cheolsamHP", 100) == 3800, f"cheolsamHP@100={lookup('cheolsamHP', 100)}"
    assert lookup("cheolsamHP", 110) == 5065, f"cheolsamHP@110={lookup('cheolsamHP', 110)}"
    assert lookup("forceMP", 80) == 2079
    assert lookup("forceMP", 100) == 3800
    assert lookup("forceMP", 110) == 5065
    assert lookup("firePassivePhyPct", 80) == 8
    assert lookup("firePassivePhyPct", 100) == 10
    assert lookup("firePassivePhyPct", 110) == 11
    assert lookup("coldSnowShieldPct", 20) == 20
    assert lookup("coldSnowShieldPct", 80) == 50
    assert lookup("coldSnowShieldPct", 100) == 60
    assert lookup("swordPassiveBlock", 80) == 9
    assert lookup("swordPassiveBlock", 100) == 11
    assert lookup("bowPassiveHitRate", 80) == 31
    assert lookup("bowPassiveHitRate", 100) == 35
    assert lookup("lightningPassiveParry", 80) == 31
    assert lookup("lightningPassiveParry", 100) == 35
    assert lookup("coldPassivePhyDef", 80) == 81
    assert lookup("coldPassivePhyDef", 100) == 178
    assert normal_attacks["sword"]["multiShot"] == 2
    assert normal_attacks["spear"]["rate"] == 117
    assert normal_attacks["bow"]["rate"] == 84

    out = {
        "schemaVersion": 1,
        "source": "ESTEL_VSRO188 dbo._RefSkill (Service=1)",
        "fields": ["requiredMasteryLevel", "value", "skillLevel", "id", "code"],
        "passives": passives,
    }
    PASSIVES_OUT_PATH.write_text(json.dumps(out, indent=2) + "\n", encoding="utf-8")

    print(
        f"OK: enriched {enriched_rows} skill rows (missing={missing}, mismatches={mismatches}, "
        f"da={da_count}, cr={cr_count}, multiShot>1={mc_count})"
    )
    for k, rows in passives.items():
        print(f"  passive {k}: {len(rows)} tiers (M80={lookup(k,80)}, M100={lookup(k,100)}, M110={lookup(k,110)})")


if __name__ == "__main__":
    main()
