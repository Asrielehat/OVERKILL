/**
 * Floor / wave / boss structure.
 * A run has 9 floors. Each floor has several waves of normal enemies, then a boss fight.
 * The roguelike item choice appears only after the floor boss is defeated (floors 1-8).
 * Defeating the floor 9 boss wins the run.
 */

export type BossBehavior =
    | 'slam'      // 1 岩甲巨像: slow, periodic charge slam
    | 'strafe'    // 2 疾风猎手: sideways weave + dashes
    | 'brood'     // 3 爆裂母体: lays bombers, big death explosion
    | 'shield'    // 4 棱镜守卫: rotating shield blocks shockwaves from the front
    | 'summon'    // 5 召唤祭司: keeps distance and summons
    | 'split'     // 6 双子魔像: splits into two at half HP
    | 'blink'     // 7 相位幽影: teleports closer, briefly intangible
    | 'frost'     // 8 寒霜巨兽: frost armor halves damage until broken by full charge; frost pulses
    | 'overload'; // 9 过载之核: three phases

export interface BossDef {
    floor: number;
    name: string;
    behavior: BossBehavior;
    hp: number;
    speed: number;
    radius: number;
    contactDamage: number;
    score: number;
    color: string;
    accent: string;
    look: string;
    desc: string;
}

export const BOSSES: readonly BossDef[] = [
    { floor: 1, name: '岩甲巨像', behavior: 'slam', hp: 10, speed: 26, radius: 52, contactDamage: 2, score: 150, color: '#C08A5A', accent: '#FFE0B0', look: '棕色六边形巨石，外圈岩板', desc: '缓慢逼近，每隔几秒蓄势后猛冲一段' },
    { floor: 2, name: '疾风猎手', behavior: 'strafe', hp: 9, speed: 70, radius: 40, contactDamage: 2, score: 180, color: '#4FFFD2', accent: '#E8FFFA', look: '青色细长菱形，带残影', desc: '左右摆动逼近，并周期性快速突进' },
    { floor: 3, name: '爆裂母体', behavior: 'brood', hp: 12, speed: 30, radius: 56, contactDamage: 2, score: 220, color: '#FF9A3C', accent: '#FFF0A0', look: '橙色圆囊，表面鼓起小爆弹', desc: '定期产下爆炸敌人；死亡时大范围爆炸' },
    { floor: 4, name: '棱镜守卫', behavior: 'shield', hp: 12, speed: 34, radius: 50, contactDamage: 2, score: 260, color: '#7FB8FF', accent: '#FFFFFF', look: '蓝色菱形晶体，前方有旋转护盾弧', desc: '正面护盾挡住冲击波，需要等护盾转到侧面或用爆炸伤害' },
    { floor: 5, name: '召唤祭司', behavior: 'summon', hp: 13, speed: 45, radius: 46, contactDamage: 2, score: 300, color: '#C77DFF', accent: '#F3D9FF', look: '紫色三角法阵，周围漂浮光球', desc: '与核心保持距离绕行，不断召唤敌人' },
    { floor: 6, name: '双子魔像', behavior: 'split', hp: 16, speed: 36, radius: 54, contactDamage: 2, score: 340, color: '#FF6BD6', accent: '#FFD6F3', look: '粉色双瓣魔像', desc: '生命降到一半时分裂成两个较小的魔像，两个都要消灭' },
    { floor: 7, name: '相位幽影', behavior: 'blink', hp: 14, speed: 40, radius: 44, contactDamage: 2, score: 380, color: '#9AA7FF', accent: '#FFFFFF', look: '半透明蓝紫圆环，旁边有错位虚影', desc: '周期性瞬移到离核心更近的位置，瞬移后短暂无法被击中' },
    { floor: 8, name: '寒霜巨兽', behavior: 'frost', hp: 18, speed: 30, radius: 60, contactDamage: 2, score: 420, color: '#BDEEFF', accent: '#FFFFFF', look: '冰蓝色大多面体，外覆冰晶甲', desc: '冰甲使受到的伤害减半，满蓄力冲击波可击碎冰甲；周期性释放寒霜脉冲减速冲击波节奏（延长冷却）' },
    { floor: 9, name: '过载之核', behavior: 'overload', hp: 26, speed: 38, radius: 62, contactDamage: 3, score: 600, color: '#FF4F69', accent: '#FFC857', look: '红色巨型核心，外绕多层过载环', desc: '三个阶段：绕行召唤、螺旋逼近并冲刺、低血量时瞬移并释放爆裂弹' },
];

export const FLOORS = {
    count: 9,
    /** Waves of normal enemies before the boss on each floor. */
    wavesPerFloor: 3,
    /** Seconds of break between waves / before boss. */
    breakTime: 1.6,
    /** Seconds between enemy spawns inside a wave. */
    waveSpawnInterval: 0.55,
};

/** Enemies in wave `wave` (1-based) of `floor` (1-based). */
export function waveSize(floor: number, wave: number): number {
    return 4 + floor + wave * 2;
}

/** Type weights for normal waves on a floor. */
export function waveWeights(floor: number): Record<'NORMAL' | 'RUSHER' | 'ARMORED' | 'BOMBER', number> {
    return {
        NORMAL: Math.max(0.3, 0.85 - 0.06 * (floor - 1)),
        RUSHER: 0.15 + 0.01 * (floor - 1),
        ARMORED: floor >= 2 ? 0.06 * (floor - 1) : 0,
        BOMBER: floor >= 3 ? 0.05 * (floor - 2) : 0,
    };
}

export function bossFor(floor: number): BossDef {
    return BOSSES[Math.max(0, Math.min(BOSSES.length - 1, floor - 1))];
}
