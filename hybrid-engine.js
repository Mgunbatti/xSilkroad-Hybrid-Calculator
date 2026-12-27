/* xSilkroad Hybrid Calculator — build engine (vSRO 1.188 parity).
 * HP/MP & Devil Spirit (hpna/mpna): SR_GameServer GObjPC.cpp / GParamKeeper / GItemEquip.
 * Balances, damage, 5% low-damage floor, Berserk, Down Attack, Crit/Block: engine.js.
 */
(function (root) {
  'use strict';

  const Damage = typeof module === 'object' && module.exports
    ? require('./engine.js') : root.DamageEngine;

  if (!Damage) throw new Error('Load engine.js before hybrid-engine.js.');

  const f32 = Math.fround;
  // Snow Shield ('dgmp'): each point of damage it takes over costs 1.5 MP.
  const SHIELD_MP_PER_DAMAGE = 1.5;
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const finite = (value, name, low = 0, high = 100000000) => {
    if (!Number.isFinite(value) || value < low || value > high)
      throw new Error(name + ' must be between ' + low + ' and ' + high + '.');
    return value;
  };
  const integer = (value, name, low, high) => {
    finite(value, name, low, high);
    if (!Number.isInteger(value)) throw new Error(name + ' must be a whole number.');
    return value;
  };
  function pythonRound(value) {
    const n = Math.floor(value), f = value - n;
    if (f < .5) return n;
    if (f > .5) return n + 1;
    return n % 2 === 0 ? n : n + 1;
  }

  const defaults = () => ({
    level: 100,
    maxLevelReached: 100,
    unspentPoints: 0,
    allocatedSTR: 264,           // 8:1, at Lv100: 297 points total
    bonusSTR: 0,
    bonusINT: 0,
    extraHP: 0,
    extraMP: 0,
    devilRate: 0,
    attackRate: 100,
    lowDamageFloor: true,
    weapon: {
      key: 'sword', basicPercent: 60, apMode: 'tooltip', secondaryPercent: null, normalHits: null,
      physicalMin: null, physicalMax: null,
      magicalMin: null, magicalMax: null,
      physicalReinforceMin: null, physicalReinforceMax: null,
      magicalReinforceMin: null, magicalReinforceMax: null
    },
    masteries: { physical: 0, imbue: 0, nuke: 0 },
    physicalSkill: { enabled: false, min: null, max: null, rate: null, secondaryPercent: null, downAttackPercent: 0, critFlat: 0, critPercent: 0, hits: null },
    imbue: { enabled: false, min: null, max: null, rate: 100, mode: 'secondary' },
    nuke: { enabled: false, min: null, max: null, rate: null, secondaryPercent: null, downAttackPercent: 0, hits: null },
    target: {
      level: 1, parry: 100, physicalDefense: 7, magicalDefense: 10,
      physicalAbsorption: 1, magicalAbsorption: 1
    },
    damageBonuses: { physical: 0, magical: 0 },
    passives: {
      cheolsamHP: 0, forceMP: 0,
      firePhyPct: 0, fireBuffPct: 0, lightningMagPct: 0,
      snowShieldPct: 0,
      swordBlockRate: 0, bowHitRate: 0, lightningParry: 0, coldPhyDef: 0
    },
    combat: {
      berserk: false, hwanBonus: 0, targetDown: false,
      critRate: 0, targetCritResist: 0,
      targetBlockRate: 0, blockIgnore: 0,
      devilActivePct: 0, damageScrollPct: 0, targetAbsorbScrollPct: 0
    }
  });

  function verify(s) {
    integer(s.level, 'Level', 1, 255);
    integer(s.maxLevelReached, 'Maximum level reached', s.level, 255);
    // SR_GameServer FUN_004e4d90: level-down preserves stat points earned up to maxLevelReached.
    const allPoints = (s.maxLevelReached - 1) * 3;
    integer(s.unspentPoints, 'Unspent points', 0, allPoints);
    integer(s.allocatedSTR, 'Allocated STR points', 0, allPoints - s.unspentPoints);
    for (const key of ['bonusSTR', 'bonusINT', 'extraHP', 'extraMP'])
      integer(s[key], key, 0, 100000000);
    finite(s.devilRate, 'Devil HP/MP rate', 0, 1000000);
    finite(s.attackRate, 'Attack rate');
    if (typeof s.lowDamageFloor !== 'boolean') throw new Error('lowDamageFloor must be boolean.');
    const w = s.weapon;
    if (!['tooltip', 'displayed'].includes(w.apMode)) throw new Error('Select an AP input mode.');
    for (const key of ['physical', 'imbue', 'nuke'])
      integer(s.masteries[key], key + ' mastery level', 0, s.level);
    if (!['attack', 'secondary'].includes(s.imbue.mode)) throw new Error('Select an imbue calculation mode.');
    if (w.key !== 'custom' && !(w.key in Damage.basicSkills))
      throw new Error('Unsupported weapon choice.');
    if (w.normalHits !== null && w.normalHits !== undefined)
      integer(w.normalHits, 'Normal attack hits', 1, 20);
    for (const key of [
      'physicalMin', 'physicalMax', 'magicalMin', 'magicalMax',
      'physicalReinforceMin', 'physicalReinforceMax',
      'magicalReinforceMin', 'magicalReinforceMax'
    ]) { if (w[key] !== null) finite(w[key], key); }
    if ([['physicalMin','physicalMax'],['magicalMin','magicalMax'],
      ['physicalReinforceMin','physicalReinforceMax'],['magicalReinforceMin','magicalReinforceMax']]
      .some(([lo,hi]) => w[lo] !== null && w[hi] !== null && w[lo] > w[hi]))
      throw new Error('Minimum weapon value cannot exceed maximum.');
    finite(w.basicPercent, 'Basic attack damage rate', Number.MIN_VALUE);
    for (const key of ['physicalSkill', 'imbue', 'nuke']) {
      const skill = s[key];
      if (typeof skill.enabled !== 'boolean') throw new Error(key + ' enabled must be boolean.');
      if (!skill.enabled) continue;
      for (const f of ['min', 'max', 'rate']) finite(skill[f], key + ' ' + f);
      if (skill.min > skill.max) throw new Error(key + ': min exceeds max.');
      if (skill.downAttackPercent != null) finite(skill.downAttackPercent, key + ' downAttackPercent', 0, 10000);
      if (skill.critFlat != null) finite(skill.critFlat, key + ' critFlat', 0, 1000);
      if (skill.critPercent != null) finite(skill.critPercent, key + ' critPercent', 0, 1000);
      if (Array.isArray(skill.hits)) {
        for (const h of skill.hits) {
          for (const f of ['min', 'max', 'rate']) finite(h[f], key + ' hit ' + f);
          if (h.min > h.max) throw new Error(key + ': min exceeds max.');
          if (h.secondaryPercent != null) integer(h.secondaryPercent, key + ' hit secondary percentage', 0, 4294967295);
        }
      }
    }
    if (s.imbue.enabled && s.imbue.mode === 'secondary') {
      if (w.secondaryPercent !== null && w.secondaryPercent !== undefined)
        integer(w.secondaryPercent, 'Normal attack secondary percentage', 0, 4294967295);
      else if (w.key === 'custom')
        throw new Error('Normal attack secondary percentage must be a whole number.');
      if (s.physicalSkill.enabled && s.physicalSkill.secondaryPercent !== null && s.physicalSkill.secondaryPercent !== undefined)
        integer(s.physicalSkill.secondaryPercent, 'Physical skill secondary percentage', 0, 4294967295);
    }
    integer(s.target.level, 'Target level', 1, 255);
    finite(s.target.parry, 'Target parry', Number.MIN_VALUE);
    for (const key of ['physicalDefense', 'magicalDefense', 'physicalAbsorption', 'magicalAbsorption'])
      finite(s.target[key], key);
    for (const key of ['physical', 'magical'])
      finite(s.damageBonuses[key], key + ' damage bonus');
    if (s.passives) {
      for (const key of ['cheolsamHP', 'forceMP', 'firePhyPct', 'fireBuffPct', 'lightningMagPct', 'swordBlockRate', 'bowHitRate', 'lightningParry', 'coldPhyDef'])
        finite(s.passives[key] ?? 0, 'passive ' + key);
      finite(s.passives.snowShieldPct ?? 0, 'Snow Shield %', 0, 99);
    }
    if (s.combat) {
      if (typeof s.combat.berserk !== 'boolean') throw new Error('berserk must be boolean.');
      if (typeof s.combat.targetDown !== 'boolean') throw new Error('targetDown must be boolean.');
      finite(s.combat.hwanBonus ?? 0, 'Berserk bonus');
      finite(s.combat.critRate ?? 0, 'Critical rate', 0, 1000);
      finite(s.combat.targetCritResist ?? 0, 'Target crit resist', 0, 1000);
      finite(s.combat.targetBlockRate ?? 0, 'Target block rate', 0, 1000);
      finite(s.combat.blockIgnore ?? 0, 'Block ignore', 0, 1000);
      finite(s.combat.devilActivePct ?? 0, 'Devil active bonus', 0, 1000);
      finite(s.combat.damageScrollPct ?? 0, 'Damage scroll bonus', 0, 1000);
      finite(s.combat.targetAbsorbScrollPct ?? 0, 'Target absorb scroll', 0, 99);
    }
    return s;
  }

  // SR_GameServer 1.188 GObjPC.cpp (4282-4337), GItemEquip.cpp (1061-1065), GObjChar.cpp (305):
  // - Earned stat points & base STR/INT follow maxLevelReached (preserved on level-down).
  // - Devil Spirit hpna/mpna scales Param 52/53 (STR/INT base HP/MP ONLY), NOT flat MATTR_HP/hpi.
  // - GetMaxHP/GetMaxMP truncates float32 Param 3/4.
  function stats(s) {
    const statLevel = s.maxLevelReached;
    const totalPoints = (statLevel - 1) * 3;
    const allocatedINT = totalPoints - s.unspentPoints - s.allocatedSTR;
    const STR = 20 + (statLevel - 1) + s.allocatedSTR + s.bonusSTR;
    const INT = 20 + (statLevel - 1) + allocatedINT + s.bonusINT;
    const levelFactor = f32(Math.pow(1.02, s.level - 1));
    const rateFactor = f32(levelFactor * 100);
    const baseHP = Math.trunc(f32(f32(STR * 10) * rateFactor / 100));
    const baseMP = Math.trunc(f32(f32(INT * 10) * rateFactor / 100));
    const spiritHP = f32(f32(f32((s.devilRate + 100) * STR / 100) * 10) * rateFactor / 100);
    const spiritMP = f32(f32(f32((s.devilRate + 100) * INT / 100) * 10) * rateFactor / 100);
    const passives = s.passives || {};
    const passiveHP = passives.cheolsamHP || 0;
    const passiveMP = passives.forceMP || 0;
    const HP = Math.trunc(f32(spiritHP + s.extraHP + passiveHP));
    const MP = Math.trunc(f32(spiritMP + s.extraMP + passiveMP));
    const snowShieldPct = passives.snowShieldPct || 0;
    const effectiveHP = snowShieldPct > 0
      ? Math.trunc(Math.min(HP / (1 - snowShieldPct / 100), HP + MP / SHIELD_MP_PER_DAMAGE))
      : HP;
    const balances = Damage.balances({maxLevel: s.maxLevelReached, str: STR, int: INT});
    return {
      totalPoints, allocatedSTR: s.allocatedSTR, allocatedINT, unspentPoints: s.unspentPoints,
      STR, INT, baseHP, baseMP, HP, MP, effectiveHP, snowShieldPct,
      passiveHP, passiveMP,
      hitRateBonus: passives.bowHitRate || 0,
      parryBonus: passives.lightningParry || 0,
      blockBonus: passives.swordBlockRate || 0,
      phyDefBonus: passives.coldPhyDef || 0,
      physicalBalance: balances.physical * 100,
      magicalBalance: balances.magical * 100
    };
  }

  // Tooltip AP model: raw P(13/14) = weaponAP + STR * reinforce/100;
  // C-screen displayed physical AP multiplies P(13/14) by (1 + weaponMastery/100) (GObjPC.cpp:8178).
  function attackPower(s, stat) {
    const w = s.weapon;
    const endpoints = ['physicalMin', 'physicalMax', 'magicalMin', 'magicalMax'];
    const reinforcements = ['physicalReinforceMin', 'physicalReinforceMax', 'magicalReinforceMin', 'magicalReinforceMax'];
    if ([...endpoints, ...(w.apMode === 'tooltip' ? reinforcements : [])].some(k => w[k] === null)) return null;
    if (w.apMode === 'displayed') {
      return {
        physical: [w.physicalMin, w.physicalMax],
        magical: [w.magicalMin, w.magicalMax],
        rawPhysical: null,
        rawMagical: [w.magicalMin, w.magicalMax]
      };
    }
    const rawPhysical = [
      w.physicalMin + stat.STR * w.physicalReinforceMin / 100,
      w.physicalMax + stat.STR * w.physicalReinforceMax / 100
    ];
    const rawMagical = [
      w.magicalMin + stat.INT * w.magicalReinforceMin / 100,
      w.magicalMax + stat.INT * w.magicalReinforceMax / 100
    ];
    const masteryMult = 1 + s.masteries.physical / 100;
    const displayedPhysical = rawPhysical.map(v => Math.trunc(f32(f32(v) * masteryMult)));
    return {
      physical: displayedPhysical,
      magical: rawMagical.map(Math.round),
      rawPhysical,
      rawMagical
    };
  }

  function inputForDamage(s, stat, ap) {
    const d = Damage.defaults();
    const passives = s.passives || {};
    const combat = s.combat || {};
    d.level = s.level;
    d.maxLevel = s.maxLevelReached;
    d.str = stat.STR;
    d.int = stat.INT;
    d.attackRate = s.attackRate + (passives.bowHitRate || 0);
    d.parry = s.target.parry;
    d.targetLevel = s.target.level;
    d.lowDamageFloor = s.lowDamageFloor;
    d.berserk = Boolean(combat.berserk);
    d.hwanBonus = combat.hwanBonus || 0;
    d.weapon = 'custom';
    d.basicPercent = Damage.basicSkills[s.weapon.key] ?? s.weapon.basicPercent;

    // Additive dru bonuses: manual + Fire passive + Flame Body + Devil Active + Damage Scroll
    const phyBonus = s.damageBonuses.physical
      + (passives.firePhyPct || 0)
      + (passives.fireBuffPct || 0)
      + (combat.devilActivePct || 0)
      + (combat.damageScrollPct || 0);
    // Additive magical dru bonuses: manual + Lightning Piercing Force + Devil Active + Damage Scroll
    const magBonus = s.damageBonuses.magical
      + (passives.lightningMagPct || 0)
      + (combat.devilActivePct || 0)
      + (combat.damageScrollPct || 0);
    // Target damage absorption scroll (odar -> P(174..177), targetCoefficient = 1 - pct/100)
    const targetCoeff = 1 - (combat.targetAbsorbScrollPct || 0) / 100;

    const isTooltip = s.weapon.apMode === 'tooltip';
    Object.assign(d.physical, {
      enabled: true,
      apMode: isTooltip ? 'raw' : 'displayed',
      min: isTooltip ? ap.rawPhysical[0] : ap.physical[0],
      max: isTooltip ? ap.rawPhysical[1] : ap.physical[1],
      defense: s.target.physicalDefense,
      absorption: s.target.physicalAbsorption,
      skillMin: 0, skillMax: 0,
      mastery: isTooltip ? s.masteries.physical : 0,
      skillPercent: 100,
      bonus: phyBonus,
      targetCoefficient: targetCoeff
    });
    Object.assign(d.magical, {
      enabled: false,
      apMode: 'displayed',
      min: isTooltip ? ap.rawMagical[0] : ap.magical[0],
      max: isTooltip ? ap.rawMagical[1] : ap.magical[1],
      defense: s.target.magicalDefense,
      absorption: s.target.magicalAbsorption,
      skillMin: 0, skillMax: 0,
      mastery: 0,
      skillPercent: 100,
      bonus: magBonus,
      targetCoefficient: targetCoeff
    });
    return d;
  }

  function addSkill(channel, skill, mastery) {
    channel.enabled = true;
    channel.skillMin = skill.min;
    channel.skillMax = skill.max;
    channel.skillPercent = skill.rate;
    channel.mastery = mastery;
  }

  function secondaryMastery(primary, secondary) {
    return primary > 90 ? (secondary > 90 ? secondary : 90) : primary;
  }

  function resolveNormalSecondaryPercent(s) {
    if (s.weapon.secondaryPercent !== null && s.weapon.secondaryPercent !== undefined)
      return s.weapon.secondaryPercent;
    return Damage.basicSkills[s.weapon.key] ?? s.weapon.basicPercent;
  }

  function channelExtrema(d, name, crit) {
    if (!d[name].enabled) return { min: 0, max: 0 };
    if (d.lowDamageFloor) {
      return {
        min: Damage.channel(d, name, 0, crit, 0),
        max: Math.max(Damage.channel(d, name, 0, crit, 1), Damage.channel(d, name, 100, crit, 1))
      };
    }
    return {
      min: Damage.channel(d, name, 0, crit, null),
      max: Damage.channel(d, name, 100, crit, null)
    };
  }

  function expectedScaledChannel(d, name, crit, downPct, secPct) {
    if (!d[name].enabled) return 0;
    const r = Damage.ratio(d);
    const bins = 40;
    let acc = 0;
    for (let i = 0; i < bins; i++) {
      const a = i * (100 / bins), b = (i + 1) * (100 / bins), mid = (a + b) / 2;
      const w = Math.pow(1 - a / 100, 3) - Math.pow(1 - b / 100, 3);
      for (const t of [clamp(f32(r - mid), 0, 100), clamp(f32(r + mid), 0, 100)]) {
        let val;
        if (d.lowDamageFloor) {
          const v0 = scalePart(Damage.channel(d, name, t, crit, 0), downPct, secPct);
          const v1 = scalePart(Damage.channel(d, name, t, crit, 1), downPct, secPct);
          val = (v0 + v1) / 2;
        } else {
          val = scalePart(Damage.channel(d, name, t, crit, null), downPct, secPct);
        }
        acc += w * 0.5 * val;
      }
    }
    return acc;
  }

  function scalePart(part, downPct, secPct) {
    let out = downPct > 0 ? Damage.downAttackScale(part, downPct) : part;
    if (secPct !== null && secPct !== undefined) {
      if (out * secPct > 0xFFFFFFFF) throw new Error('Secondary DWORD overflow ranges are not supported.');
      out = Math.trunc(((out * secPct) >>> 0) / 100);
    }
    return out;
  }

  function evaluateSingleHit(s, primaryD, opts) {
    const combat = s.combat || {};
    const downPct = combat.targetDown ? (opts.downAttackPercent || 0) : 0;
    const isMagicalOnly = Boolean(opts.isMagicalOnly);
    const critChance = isMagicalOnly ? 0 : Damage.criticalChance(
      combat.critRate || 0, opts.critFlat || 0, opts.critPercent || 0, combat.targetCritResist || 0
    );
    const blockChance = Damage.blockChance(combat.targetBlockRate || 0, 0, combat.blockIgnore || 0);

    let pMin = 0, pMax = 0, cpMin = 0, cpMax = 0, mMin = 0, mMax = 0;
    let expP = 0, expCP = 0, expM = 0;

    if (!opts.withImbue) {
      if (isMagicalOnly) {
        const m = channelExtrema(primaryD, 'magical', false);
        mMin = scalePart(m.min, downPct, null);
        mMax = scalePart(m.max, downPct, null);
        expM = expectedScaledChannel(primaryD, 'magical', false, downPct, null);
      } else {
        const p = channelExtrema(primaryD, 'physical', false);
        const cp = channelExtrema(primaryD, 'physical', true);
        pMin = scalePart(p.min, downPct, null);
        pMax = scalePart(p.max, downPct, null);
        cpMin = scalePart(cp.min, downPct, null);
        cpMax = scalePart(cp.max, downPct, null);
        expP = expectedScaledChannel(primaryD, 'physical', false, downPct, null);
        expCP = expectedScaledChannel(primaryD, 'physical', true, downPct, null);
      }
    } else if (isMagicalOnly) {
      // Nuke + Imbue: separate primary & secondary magical cores (FUN_0058e5f0).
      const m = channelExtrema(primaryD, 'magical', false);
      const sec = channelExtrema(opts.secondaryD, 'magical', false);
      const sp = opts.secondaryPercent;
      mMin = scalePart(m.min, downPct, null) + scalePart(sec.min, downPct, sp);
      mMax = scalePart(m.max, downPct, null) + scalePart(sec.max, downPct, sp);
      expM = expectedScaledChannel(primaryD, 'magical', false, downPct, null)
        + expectedScaledChannel(opts.secondaryD, 'magical', false, downPct, sp);
    } else if (s.imbue.mode === 'attack') {
      // Legacy historical mapping: imbue uses attacking skill rate & imbue mastery.
      const d = structuredClone(primaryD);
      addSkill(d.magical, s.imbue, s.masteries.imbue);
      d.magical.apMode = 'raw';
      d.magical.skillPercent = opts.attackRate;
      const p = channelExtrema(d, 'physical', false);
      const cp = channelExtrema(d, 'physical', true);
      const m = channelExtrema(d, 'magical', false);
      pMin = scalePart(p.min, downPct, null);
      pMax = scalePart(p.max, downPct, null);
      cpMin = scalePart(cp.min, downPct, null);
      cpMax = scalePart(cp.max, downPct, null);
      mMin = scalePart(m.min, downPct, null);
      mMax = scalePart(m.max, downPct, null);
      expP = expectedScaledChannel(d, 'physical', false, downPct, null);
      expCP = expectedScaledChannel(d, 'physical', true, downPct, null);
      expM = expectedScaledChannel(d, 'magical', false, downPct, null);
    } else {
      // vSRO 1.188 SR_GameServer FUN_0058e5f0 secondary caller path:
      // Imbue uses its own 100% rate & secondaryMastery(primary, imbue), then scales by primary +0x10.
      const d = structuredClone(primaryD);
      addSkill(d.magical, s.imbue, secondaryMastery(s.masteries.physical, s.masteries.imbue));
      d.magical.apMode = 'raw';
      const p = channelExtrema(d, 'physical', false);
      const cp = channelExtrema(d, 'physical', true);
      const sec = channelExtrema(d, 'magical', false);
      const sp = opts.secondaryPercent;
      pMin = scalePart(p.min, downPct, null);
      pMax = scalePart(p.max, downPct, null);
      cpMin = scalePart(cp.min, downPct, null);
      cpMax = scalePart(cp.max, downPct, null);
      mMin = scalePart(sec.min, downPct, sp);
      mMax = scalePart(sec.max, downPct, sp);
      expP = expectedScaledChannel(d, 'physical', false, downPct, null);
      expCP = expectedScaledChannel(d, 'physical', true, downPct, null);
      expM = expectedScaledChannel(d, 'magical', false, downPct, sp);
    }

    if ((cpMax + mMax) * primaryD.targetRatio > 0xFFFFFFFF)
      throw new Error('Final DWORD overflow ranges are not supported.');

    const normal = {
      min: Damage.total(primaryD, pMin, mMin),
      max: Damage.total(primaryD, pMax, mMax)
    };
    const critical = isMagicalOnly ? { ...normal } : {
      min: Damage.total(primaryD, cpMin, mMin),
      max: Damage.total(primaryD, cpMax, mMax)
    };
    const scale = primaryD.targetRatio / 100;
    const expNormal = Math.max(1, (expP + expM) * scale);
    const expCritical = isMagicalOnly ? expNormal : Math.max(1, (expCP + expM) * scale);
    const expEffective = (1 - blockChance / 100) * ((1 - critChance / 100) * expNormal + (critChance / 100) * expCritical);

    return {
      normal,
      critical,
      expected: {
        ratio: Damage.ratio(primaryD),
        normal: expNormal,
        critical: expCritical,
        critChance,
        blockChance,
        effective: expEffective
      }
    };
  }

  function combineHits(hitResults) {
    if (hitResults.length === 1) {
      return { ...hitResults[0], hitCount: 1, perHit: hitResults };
    }
    const normal = { min: 0, max: 0 };
    const critical = { min: 0, max: 0 };
    let expNormal = 0, expCritical = 0, expEffective = 0;
    for (const h of hitResults) {
      normal.min += h.normal.min;
      normal.max += h.normal.max;
      critical.min += h.critical.min;
      critical.max += h.critical.max;
      expNormal += h.expected.normal;
      expCritical += h.expected.critical;
      expEffective += h.expected.effective;
    }
    const firstExp = hitResults[0].expected;
    return {
      normal,
      critical,
      expected: {
        ratio: firstExp.ratio,
        normal: expNormal,
        critical: expCritical,
        critChance: firstExp.critChance,
        blockChance: firstExp.blockChance,
        effective: expEffective
      },
      hitCount: hitResults.length,
      perHit: hitResults
    };
  }

  function calculate(s) {
    verify(s);
    const stat = stats(s);
    const ap = attackPower(s, stat);
    if (!ap) return {stats:stat, ap:null, normal:null, physicalSkill:null, normalImbue:null, physicalSkillImbue:null, nuke:null, nukeImbue:null};

    // 1. Normal Attack & Normal + Imbue (Bicheon sword/blade has mc=2/2 -> 2 hits per swing)
    const baseD = inputForDamage(s, stat, ap);
    const normalCount = s.weapon.normalHits ?? Damage.basicMultiShot[s.weapon.key] ?? 1;
    const normalSecPct = resolveNormalSecondaryPercent(s);
    const normalSingle = evaluateSingleHit(s, baseD, { withImbue: false, downAttackPercent: 0, isMagicalOnly: false });
    const normal = combineHits(Array.from({ length: normalCount }, () => normalSingle));
    let normalImbue = null;
    if (s.imbue.enabled) {
      const niSingle = evaluateSingleHit(s, baseD, {
        withImbue: true, attackRate: baseD.basicPercent, secondaryPercent: normalSecPct,
        downAttackPercent: 0, isMagicalOnly: false
      });
      normalImbue = combineHits(Array.from({ length: normalCount }, () => niSingle));
    }

    // 2. Physical Skill & Physical Skill + Imbue (supports multi-hit chain combos)
    let physicalSkill = null, physicalSkillImbue = null;
    if (s.physicalSkill.enabled) {
      const hitSpecs = (Array.isArray(s.physicalSkill.hits) && s.physicalSkill.hits.length > 0)
        ? s.physicalSkill.hits
        : [{
            min: s.physicalSkill.min, max: s.physicalSkill.max, rate: s.physicalSkill.rate,
            secondaryPercent: s.physicalSkill.secondaryPercent ?? s.physicalSkill.rate,
            downAttackPercent: s.physicalSkill.downAttackPercent || 0,
            critFlat: s.physicalSkill.critFlat || 0,
            critPercent: s.physicalSkill.critPercent || 0
          }];
      const psHits = [];
      const psiHits = [];
      for (const h of hitSpecs) {
        const hd = inputForDamage(s, stat, ap);
        hd.attackMode = 'active';
        addSkill(hd.physical, h, s.masteries.physical);
        psHits.push(evaluateSingleHit(s, hd, {
          withImbue: false,
          downAttackPercent: h.downAttackPercent || 0,
          critFlat: h.critFlat || 0,
          critPercent: h.critPercent || 0,
          isMagicalOnly: false
        }));
        if (s.imbue.enabled) {
          psiHits.push(evaluateSingleHit(s, hd, {
            withImbue: true,
            attackRate: h.rate,
            secondaryPercent: h.secondaryPercent ?? h.rate,
            downAttackPercent: h.downAttackPercent || 0,
            critFlat: h.critFlat || 0,
            critPercent: h.critPercent || 0,
            isMagicalOnly: false
          }));
        }
      }
      physicalSkill = combineHits(psHits);
      if (s.imbue.enabled) physicalSkillImbue = combineHits(psiHits);
    }

    // 3. Nuke & Nuke + Imbue (separate magical cores)
    let nuke = null, nukeImbue = null;
    if (s.nuke.enabled) {
      const n = inputForDamage(s, stat, ap);
      n.attackMode = 'active';
      n.physical.enabled = false;
      addSkill(n.magical, s.nuke, s.masteries.nuke);
      n.magical.apMode = 'raw';
      nuke = combineHits([evaluateSingleHit(s, n, {
        withImbue: false, downAttackPercent: s.nuke.downAttackPercent || 0, isMagicalOnly: true
      })]);
      if (s.imbue.enabled && s.nuke.secondaryPercent != null) {
        const p = Number(s.nuke.secondaryPercent);
        if (!Number.isInteger(p) || p < 0 || p > 4294967295)
          throw new Error('Nuke secondary percentage must be an unsigned integer.');
        const secondary = inputForDamage(s, stat, ap);
        secondary.attackMode = 'active';
        secondary.physical.enabled = false;
        addSkill(secondary.magical, s.imbue, secondaryMastery(s.masteries.nuke, s.masteries.imbue));
        secondary.magical.apMode = 'raw';
        nukeImbue = combineHits([evaluateSingleHit(s, n, {
          withImbue: true, secondaryD: secondary, secondaryPercent: p,
          downAttackPercent: s.nuke.downAttackPercent || 0, isMagicalOnly: true
        })]);
      }
    }

    return {stats: stat, ap, normal, physicalSkill, normalImbue, physicalSkillImbue, nuke, nukeImbue};
  }

  function compare(s) {
    verify(s);
    const usable = (s.maxLevelReached - 1) * 3 - s.unspentPoints;
    const selected = calculate(s);
    if (s.weapon.apMode === 'displayed') return {selected, fullSTR:null, fullINT:null};
    return {
      selected,
      fullSTR: calculate(Object.assign({}, s, {allocatedSTR: usable})),
      fullINT: calculate(Object.assign({}, s, {allocatedSTR: 0}))
    };
  }

  const api = {defaults, verify, stats, attackPower, calculate, compare, pythonRound, secondaryMastery};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HybridEngine = api;
})(globalThis);
