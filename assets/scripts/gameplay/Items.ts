/**
 * Roguelike items for OVERKILL. Items last only for the current run.
 * During a run, every `killsPerChoice` kills, the battle pauses and offers
 * 3 distinct items; the player picks one.
 * Each item has a different effect (not the same stat with another name).
 */

export type Rarity = '普通' | '稀有' | '史诗';

export type ItemId =
    | 'sharp' | 'charged_heavy' | 'armor_break' | 'close_blast' | 'far_blast' | 'crit' | 'last_stand' | 'combo_power'
    | 'death_echo' | 'blast_core' | 'blast_radius' | 'split_fragile' | 'rusher_hunter' | 'bomber_expert' | 'opening_edge'
    | 'quick_recharge' | 'kill_refund' | 'full_refund' | 'hurt_recharge' | 'triple_rhythm' | 'light_rapid'
    | 'fast_condense' | 'pre_charge' | 'base_expand' | 'early_full' | 'long_hold'
    | 'wide_shock' | 'global_expand' | 'overload_range' | 'growth_shock'
    | 'martyr' | 'chain_kindling' | 'frost_round' | 'shock_knockback' | 'gravity_residue' | 'energy_shield' | 'core_repair'
    | 'periodic_repair' | 'combo_extend' | 'score_boost' | 'chain_bounty' | 'time_stick' | 'sparse_assault' | 'lingering_field'
    | 'double_wave' | 'nova' | 'death_mark' | 'light_burst' | 'emergency_restart' | 'bounty_core' | 'contact_counter'
    | 'orbital_mine' | 'magnet_pull' | 'weak_aura' | 'static_field' | 'executioner';

export interface ItemDef {
    id: ItemId;
    name: string;
    desc: string;
    rarity: Rarity;
    /** How many times this item can be picked in one run. */
    maxStacks: number;
}

export const ITEMS: readonly ItemDef[] = [
    // Damage
    { id: 'sharp', name: '锋刃', desc: '冲击波伤害 +1', rarity: '稀有', maxStacks: 2 },
    { id: 'charged_heavy', name: '蓄能重击', desc: '满蓄力释放的冲击波伤害 +2', rarity: '稀有', maxStacks: 1 },
    { id: 'armor_break', name: '破甲', desc: '冲击波对装甲敌人额外 +1 伤害', rarity: '普通', maxStacks: 2 },
    { id: 'close_blast', name: '贴身冲击', desc: '距核心 150 以内的敌人受到冲击波伤害 +1', rarity: '普通', maxStacks: 2 },
    { id: 'far_blast', name: '远端冲击', desc: '距核心 300 以外的敌人受到冲击波伤害 +1', rarity: '普通', maxStacks: 2 },
    { id: 'crit', name: '暴击核心', desc: '冲击波每次命中有 20% 概率伤害翻倍', rarity: '稀有', maxStacks: 2 },
    { id: 'last_stand', name: '背水', desc: '核心只剩 1 点生命时，冲击波伤害 +2', rarity: '稀有', maxStacks: 1 },
    { id: 'combo_power', name: '连击增幅', desc: '连击达到 10 时，冲击波伤害 +1', rarity: '普通', maxStacks: 2 },
    { id: 'death_echo', name: '死亡回响', desc: '敌人被击杀时，对最近的另一个敌人造成 1 点伤害', rarity: '史诗', maxStacks: 1 },
    { id: 'blast_core', name: '爆心', desc: '爆炸（含殉爆）伤害 +1', rarity: '普通', maxStacks: 2 },
    { id: 'blast_radius', name: '爆幅', desc: '爆炸（含殉爆）半径 +40', rarity: '普通', maxStacks: 2 },
    { id: 'split_fragile', name: '分裂脆化', desc: '装甲敌人分裂出的小敌人立即受到 1 点伤害', rarity: '稀有', maxStacks: 1 },
    { id: 'rusher_hunter', name: '猎杀冲锋', desc: '冲击波对冲锋敌人额外 +1 伤害', rarity: '普通', maxStacks: 2 },
    { id: 'bomber_expert', name: '引爆专家', desc: '被冲击波直接击杀的爆炸敌人，爆炸半径翻倍', rarity: '稀有', maxStacks: 1 },
    { id: 'opening_edge', name: '开局锋芒', desc: '每局前 3 次释放的冲击波伤害 +1', rarity: '普通', maxStacks: 1 },
    { id: 'executioner', name: '处刑', desc: '冲击波命中生命值只剩 1 的敌人时，必定直接消灭（无视其他减伤）', rarity: '稀有', maxStacks: 1 },
    // Cooldown / fire rate
    { id: 'quick_recharge', name: '快速回能', desc: '释放后的冷却时间 -15%', rarity: '普通', maxStacks: 3 },
    { id: 'kill_refund', name: '击杀回流', desc: '每击杀一个敌人，当前冷却减少 0.06 秒', rarity: '普通', maxStacks: 2 },
    { id: 'full_refund', name: '满蓄回流', desc: '满蓄力释放后，本次冷却减半', rarity: '稀有', maxStacks: 1 },
    { id: 'hurt_recharge', name: '受伤回能', desc: '核心受伤时立即结束冷却', rarity: '稀有', maxStacks: 1 },
    { id: 'triple_rhythm', name: '三连节奏', desc: '每第 3 次释放后不进入冷却', rarity: '史诗', maxStacks: 1 },
    { id: 'light_rapid', name: '轻触速射', desc: '蓄力低于 30% 的释放，冷却时间 -40%', rarity: '普通', maxStacks: 1 },
    // Charge
    { id: 'fast_condense', name: '凝聚加速', desc: '蓄满所需时间 -20%', rarity: '普通', maxStacks: 3 },
    { id: 'pre_charge', name: '预充能', desc: '开始蓄力时直接获得 25% 蓄力', rarity: '稀有', maxStacks: 2 },
    { id: 'early_full', name: '提前满蓄', desc: '蓄力达到 80% 即视为满蓄力', rarity: '稀有', maxStacks: 1 },
    { id: 'long_hold', name: '久握', desc: '满蓄力后继续按住，每 0.5 秒半径 +20，最多 +60', rarity: '稀有', maxStacks: 1 },
    // Range
    { id: 'base_expand', name: '基础扩张', desc: '快速松手的最小半径 +40', rarity: '普通', maxStacks: 2 },
    { id: 'wide_shock', name: '广域冲击', desc: '满蓄力的最大半径 +18%', rarity: '普通', maxStacks: 2 },
    { id: 'global_expand', name: '全域扩张', desc: '最小半径和最大半径都 +12%', rarity: '稀有', maxStacks: 2 },
    { id: 'overload_range', name: '过载范围', desc: '满蓄力释放时半径额外 +80', rarity: '稀有', maxStacks: 1 },
    { id: 'growth_shock', name: '成长冲击', desc: '本局每获得一个道具（含本道具），冲击波半径 +3%', rarity: '史诗', maxStacks: 1 },
    // Special
    { id: 'martyr', name: '殉爆', desc: '敌人被击杀时有 10% 概率小范围爆炸，对周围敌人造成 1 点伤害', rarity: '稀有', maxStacks: 2 },
    { id: 'chain_kindling', name: '连锁火种', desc: '殉爆或爆炸杀死的敌人也有 10% 概率再次殉爆', rarity: '史诗', maxStacks: 1 },
    { id: 'frost_round', name: '寒霜弹', desc: '被冲击波命中但存活的敌人减速 40%，持续 1.5 秒', rarity: '普通', maxStacks: 1 },
    { id: 'shock_knockback', name: '震荡击退', desc: '被冲击波命中但存活的敌人被向外推开 60', rarity: '普通', maxStacks: 2 },
    { id: 'gravity_residue', name: '引力残留', desc: '冲击波结束后，范围内存活的敌人被向核心拉近 50', rarity: '稀有', maxStacks: 1 },
    { id: 'energy_shield', name: '能量护盾', desc: '抵挡 1 次核心受伤', rarity: '稀有', maxStacks: 2 },
    { id: 'core_repair', name: '核心修复', desc: '核心生命上限 +1，并回复 1 点生命', rarity: '稀有', maxStacks: 2 },
    { id: 'periodic_repair', name: '周期修复', desc: '每击杀 25 个敌人回复 1 点生命', rarity: '稀有', maxStacks: 1 },
    { id: 'combo_extend', name: '连击延续', desc: '连击窗口时间 +0.8 秒', rarity: '普通', maxStacks: 2 },
    { id: 'score_boost', name: '得分增幅', desc: '击杀得分 +25%', rarity: '普通', maxStacks: 2 },
    { id: 'chain_bounty', name: '连锁赏金', desc: '爆炸连锁击杀额外 +8 分', rarity: '普通', maxStacks: 2 },
    { id: 'time_stick', name: '时间粘滞', desc: '所有敌人移动速度 -12%', rarity: '稀有', maxStacks: 2 },
    { id: 'sparse_assault', name: '稀疏攻势', desc: '敌人生成间隔 +15%', rarity: '稀有', maxStacks: 2 },
    { id: 'lingering_field', name: '残留力场', desc: '冲击波到达最大半径后停留 0.6 秒，停留期间碰到边缘的敌人也会受伤', rarity: '史诗', maxStacks: 1 },
    { id: 'double_wave', name: '双重波', desc: '释放后 0.28 秒再发出一道半径为本次 70% 的冲击波', rarity: '史诗', maxStacks: 1 },
    { id: 'nova', name: '新星', desc: '释放时立即对核心周围 100 范围内的敌人造成 1 点伤害', rarity: '稀有', maxStacks: 1 },
    { id: 'death_mark', name: '死亡标记', desc: '被冲击波命中但存活的敌人被标记，下次受伤额外 +1', rarity: '稀有', maxStacks: 1 },
    { id: 'light_burst', name: '轻蓄爆破', desc: '蓄力低于 35% 释放时，核心周围 130 范围内发生一次爆炸', rarity: '稀有', maxStacks: 1 },
    { id: 'emergency_restart', name: '紧急重启', desc: '核心生命将归零时恢复到 1 点，每局一次', rarity: '史诗', maxStacks: 1 },
    { id: 'bounty_core', name: '赏金核心', desc: '本局结算金币 +30%', rarity: '普通', maxStacks: 2 },
    { id: 'contact_counter', name: '接触反爆', desc: '敌人碰到核心时，核心周围 140 范围内发生爆炸（核心仍会受伤，除非有护盾）', rarity: '稀有', maxStacks: 1 },
    { id: 'orbital_mine', name: '轨道雷', desc: '每 6 秒自动对离核心最近的敌人造成 1 点伤害', rarity: '稀有', maxStacks: 2 },
    { id: 'magnet_pull', name: '磁力牵引', desc: '敌人被击杀时，把 120 范围内的其他敌人向死亡位置拉近 40', rarity: '普通', maxStacks: 1 },
    { id: 'weak_aura', name: '虚弱光环', desc: '距核心 180 以内的敌人移动速度 -30%', rarity: '普通', maxStacks: 1 },
    { id: 'static_field', name: '静电力场', desc: '冲击波经过的敌人有 15% 概率被定身 0.8 秒', rarity: '稀有', maxStacks: 1 },
];

export const ROGUELIKE = {
    /** Offer a choice after this many kills in the run. */
    killsPerChoice: 15,
    /** Number of items offered each time. */
    offerCount: 3,
};

export function itemById(id: string): ItemDef | null {
    return ITEMS.find((i) => i.id === id) || null;
}

/** Items picked in the current run, with stack counts. */
export class RunItems {
    private readonly stacks = new Map<ItemId, number>();
    picks = 0;

    reset(): void {
        this.stacks.clear();
        this.picks = 0;
    }

    count(id: ItemId): number {
        return this.stacks.get(id) || 0;
    }

    has(id: ItemId): boolean {
        return this.count(id) > 0;
    }

    canTake(def: ItemDef): boolean {
        return this.count(def.id) < def.maxStacks;
    }

    add(id: ItemId): void {
        this.stacks.set(id, this.count(id) + 1);
        this.picks++;
    }

    list(): { def: ItemDef; count: number }[] {
        const out: { def: ItemDef; count: number }[] = [];
        for (const def of ITEMS) {
            const c = this.count(def.id);
            if (c > 0) {
                out.push({ def, count: c });
            }
        }
        return out;
    }

    /** Picks up to `count` distinct items that can still be taken. */
    offer(random: () => number, count = ROGUELIKE.offerCount): ItemDef[] {
        const pool = ITEMS.filter((d) => this.canTake(d));
        const out: ItemDef[] = [];
        while (out.length < count && pool.length > 0) {
            const i = Math.min(pool.length - 1, Math.floor(random() * pool.length));
            out.push(pool[i]);
            pool.splice(i, 1);
        }
        return out;
    }
}
