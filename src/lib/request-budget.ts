import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * 单次 Worker 调用的子请求预算。
 *
 * Cloudflare Workers 免费版每请求最多 50 次子请求（fetch / KV / R2 / DNS 都算）。
 * 这里在请求入口设置预算，所有出网 helper 通过 spendSubrequests() 记账；
 * 预算耗尽时抛错，让路由降级返回「部分结果」而不是让平台直接抛不可恢复的 1102。
 */
export interface RequestBudget {
  max: number;
  used: number;
}

const storage = new AsyncLocalStorage<RequestBudget>();

/** 为当前异步上下文创建预算；嵌套调用取最内层预算 */
export function withRequestBudget<T>(max: number, fn: () => Promise<T>): Promise<T> {
  return storage.run({ max: Math.max(1, Math.floor(max)), used: 0 }, fn);
}

export function currentBudget(): RequestBudget | undefined {
  return storage.getStore();
}

/** 返回剩余次数；没有预算上下文时返回 null（表示不限制） */
export function budgetRemaining(): number | null {
  const budget = storage.getStore();
  return budget ? Math.max(0, budget.max - budget.used) : null;
}

/** 记账 n 次子请求；超出预算抛错。无预算上下文时是空操作。 */
export function spendSubrequests(n = 1): void {
  const budget = storage.getStore();
  if (!budget) return;
  budget.used += n;
  if (budget.used > budget.max) {
    throw new Error(`本请求子请求预算已耗尽（${budget.max} 次）`);
  }
}

/** 给定的预算下，计算可以安全发起多少个「每个成本 cost」的任务 */
export function affordableCount(desired: number, cost: number, reserve = 4): number {
  const remaining = budgetRemaining();
  if (remaining === null) return desired;
  return Math.max(0, Math.min(desired, Math.floor((remaining - reserve) / Math.max(1, cost))));
}
