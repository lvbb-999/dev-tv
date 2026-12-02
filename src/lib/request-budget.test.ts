import { describe, expect, it } from 'vitest';
import {
  affordableCount,
  budgetRemaining,
  spendSubrequests,
  withRequestBudget,
} from './request-budget';

describe('子请求预算', () => {
  it('无预算上下文时不限制', () => {
    expect(budgetRemaining()).toBeNull();
    expect(() => spendSubrequests(1000)).not.toThrow();
    expect(affordableCount(50, 3)).toBe(50);
  });

  it('在预算内核销，超出时抛错', async () => {
    await withRequestBudget(5, async () => {
      expect(budgetRemaining()).toBe(5);
      spendSubrequests(3);
      expect(budgetRemaining()).toBe(2);
      expect(() => spendSubrequests(3)).toThrow(/预算已耗尽/);
    });
  });

  it('affordableCount 按剩余预算计算可发任务数', async () => {
    await withRequestBudget(20, async () => {
      spendSubrequests(4);
      // 剩 16，预留 4，每个成本 3 → 4 个
      expect(affordableCount(50, 3)).toBe(4);
    });
  });

  it('嵌套作用域取最内层预算', async () => {
    await withRequestBudget(50, async () => {
      await withRequestBudget(2, async () => {
        expect(budgetRemaining()).toBe(2);
        spendSubrequests(2);
        expect(() => spendSubrequests(1)).toThrow();
      });
      expect(budgetRemaining()).toBe(50);
    });
  });
});
