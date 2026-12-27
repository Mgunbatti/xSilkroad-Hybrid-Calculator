# Hybrid adapter formula

`engine.js` is unchanged. `hybrid-engine.js` maps user inputs to the existing core and returns independent `normal`, `physicalSkill`, `nuke`, `normalImbue`, and `physicalSkillImbue` ranges. Unconfigured results are null, never sample equipment values.

## AP and mastery mapping

The UI records separate learned weapon, imbue-element and nuke-element mastery levels, each an integer in [0, character level]. M = 1 + masteryLevel/100. They are not character level or tooltip SkillRate. Normal weapon choices affect only normal and normal+imbue outputs.

Physical displayed AP already includes physical mastery. Active physical skill endpoints are therefore `displayedPhysicalAP + PhysicalSkillAP * physicalM`. Normal attacks add no physical skill AP. Magical inputs are the base before the selected elemental mastery: imbue/nuke use core raw mode, `clamp(MagicalAP + SkillAP, 0, 999999) * elementalM`. This preserves the raw endpoint cap and float stages. If a server displays magical AP already including that element's mastery, those values must not be entered as the pre-element base.

Tooltip AP retains the existing estimate `round(weaponAP + stat * reinforcementPercent/100)`; exact hidden item rounding and mastery ownership of tooltip-derived AP remain unverified. Displayed AP mode makes recorded in-game AP usable without reverse-engineering weapon values. It cannot extrapolate AP to alternate stat distributions, so only the selected build is calculated in that mode.

## Default historical attack mapping

The user's historical equations motivate input mapping, not replacement of binary arithmetic:

```
Physical endpoint = displayedPhysicalAP + PhysicalSkillAP * physicalM
Magical endpoint  = (MagicalAP + ImbueAP) * imbueElementM
Physical SkillRate = normal descriptor OR active physical skill's own rate
Imbue SkillRate    = that same attacking rate
Nuke SkillRate     = nuke's own rate
```

The imbue's standalone 100% tooltip is not substituted for the attacking SkillRate and is not multiplied into it. In this mode its descriptor-rate field is hidden. Nuke has no imbue contribution. Physical skills and nukes never acquire the 60/117/84 normal descriptor.

For every channel, the unchanged core performs absorption as `V / (1 + absorption/100)`, then subtracts defense, clamps to zero, applies the descriptor rate and bonuses, physical-only critical flag, level bonus, balance, and final multipliers, preserving float32 stage stores. It truncates each channel before summation and promotes only a zero final landed total to one. Thus critical is conceptually `2*Phys+Mag`, but doubling the already-truncated physical result can differ by one.

The forum's 1.28 is its example level multiplier, not a universal constant. The recovered core uses `1 + clamp(float32(levelDifference * 0.029999999329447746), 0, 0.30000001192092896)` for a higher-level attacker. Lv52 vs Lv1 consequently uses approximately 1.30. The forum's 3.50 is that physical skill's actual rate; Heuksal normal is 1.17. No fitted level or damage constants are introduced.

## Explicit recovered secondary mode

[DAMAGE_FORMULA.md §6.2](DAMAGE_FORMULA.md#62-secondary-skill-contribution) is a different caller path. Do not infer `+0x10` from primary `+0x04`. This advanced mode requires the normal and, if enabled, physical skill **secondary descriptor percentages**. The imbue uses its own main descriptor rate (100% for the supplied Poison Fire Force example). Each secondary core truncates first, then the primary secondary percentage scales the integer sum:

```
secondaryMastery = primaryMastery
if primaryMastery > 90:
    secondaryMastery = secondaryMasteryLevel > 90 ? secondaryMasteryLevel : 90
secondary = magicalCore(imbue, secondaryMastery)
added = trunc(lowDWORD(secondary * primarySecondaryPercent) / 100)
total = physicalCore + added
```

## vSRO 1.188 Parity Updates (2026-12-26)

Verified directly against `SR_GameServer.exe` vSRO 1.188 (`FUN_0040e450`, `FUN_0040e830`, `FUN_0058e5f0`, `FUN_004e4d90`, `FUN_004ebe30`), OpenVSRO (`Formulae.cpp`, `GObjPC.cpp`, `GParamKeeper.cpp`, `GItemEquip.cpp`, `GObjChar.cpp`), and `ESTEL_VSRO188` `dbo._RefSkill` / `dbo._RefMagicOpt`:

1. **Weapon Tooltip Mode Physical Mastery:** In `tooltip` mode, `weaponAP + STR * reinforce/100` is raw `P(A,13/14)` before weapon mastery (`GObjPC.cpp:8178`, `Formulae.cpp:252`). `hybrid-engine.js` now passes raw tooltip physical AP to `engine.js` in `raw` mode with `masteries.physical`, applying `(1 + physicalMastery/100)` to both Normal Attack and Physical Skill weapon AP, and reflects the same mastery scaling in the C-screen AP estimate. `displayed` mode continues never double-mastering C-screen AP.
2. **Multi-Hit / Chain Skills (`Basic_ChainCode` & `mc`):** `data/chinese-skills-vsro.json` orders chain steps (`1S..6S`) by `Basic_ChainCode` and appends `downAttackPercent`, `critFlat`, `critPercent`, and `multiShot` (`mc`). `skill-catalog.js` deduplicates learned levels per group and expands all chain + multi-shot hits; `hybrid-engine.js` evaluates each hit independently and sums the full combo total (including Bicheon normal attack `mc=2/2` = 2×60%).
3. **vSRO 1.188 Secondary Imbue Default:** `imbue.mode` defaults to `'secondary'` (`FUN_0058e5f0`: `secondaryMastery(primary, imbue)` uses primary mastery for ≤90, scales truncated secondary magical core by primary `+0x10`). Legacy `'attack'` mode remains selectable.
4. **5% Low-Damage Floor (`LowDamageFloor`):** `engine.js` implements `FUN_0040e450` (`LowDamageFloat`) and `FUN_0040e830` (`LowDamageInt`): when post-balance damage is below `0.05f * V`, damage is replaced by `1 + (V*10/100 - 1) * r` (float for physical, int for magical) before attacker/target final multipliers.
5. **HP/MP, Devil Spirit (`hpna`/`mpna`), Level-Down & Snow Shield EHP:** Earned stat points and base STR/INT use `maxLevelReached` (`FUN_004e4d90`); `1.02^(level-1)` uses current `level`; Devil Spirit `hpna`/`mpna` scales Param 52/53 (STR/INT base HP/MP only) and never multiplies flat `extraHP`/`cheolsamHP`; `GetMaxHP`/`GetMaxMP` truncates float32; Snow Shield EHP is `trunc(min(HP / (1 - a), HP + MP / 1.5))`, because each point of absorbed damage costs 1.5 MP.
6. **Passives, Buffs, Berserk, Down Attack, Crit/Block & Expected Average:** `data/chinese-passives-buffs-vsro.json` supplies verified `ESTEL_VSRO188` tiers for Cheolsam HP, Force MP, Fire Passive, Flame Body, Piercing Force, Snow Shield, and Pacheon AR. `engine.js` adds Berserk/Hwan (`h = P(189) + 2`, doubled on physical crit), `downAttackScale` (`da` on primary and imbue), truncated `criticalChance` / `blockChance`, and deterministic 40-bin quadrature `expected()` average damage.

