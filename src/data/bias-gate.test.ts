import { describe, expect, it } from 'vitest';
import { ALL_QUESTIONS } from './index';
import { fieldsForQuestion } from '../lib/fields';

/**
 * 出題バイアスのゲート（N6 長さバイアス／N11 推論容易性バイアス）。
 * 「知識がなくても解ける手がかり」が回帰しないよう、問題バンク全体を計測して閾値で止める。
 * 本アプリの選択肢面は次の3種：
 * - select 欄（伝票・帳簿などの固定集合＋自由記述の選択肢）
 * - account 欄（科目プルダウン。候補は五十音順に整列されるため位置の手がかりは構造的に生じない）
 * - amount 欄（金額は自由入力のため、中央値バイアス等の選択肢バイアスは構造的に生じない）
 */

interface FieldInfo { qid: string; options: string[]; answer: string; prompt: string }
const selectFields: FieldInfo[] = [];
const accountFields: FieldInfo[] = [];
for (const q of ALL_QUESTIONS) {
  for (const f of fieldsForQuestion(q)) {
    if (!f.options) continue;
    const info = { qid: q.id, options: f.options.map(String), answer: String(f.answer), prompt: q.prompt };
    if (f.kind === 'select') selectFields.push(info);
    if (f.kind === 'account') accountFields.push(info);
  }
}

const ASSERT_WORDS = ['必ず', '全て', 'すべて', '絶対', '決して', 'のみ', '一切'];
const HEDGE_WORDS = ['を含む', 'など', '場合がある', 'ことがある', '一般的', '通常', '原則として', 'おおむね', '一部'];

function uniquelyLongestRate(fields: FieldInfo[]): number {
  let n = 0, hit = 0;
  for (const f of fields) {
    if (f.options.length < 2) continue;
    n++;
    const lens = f.options.map((o) => [...o].length);
    const ai = f.options.indexOf(f.answer);
    if (lens[ai] === Math.max(...lens) && lens.filter((l) => l === lens[ai]).length === 1) hit++;
  }
  return n ? hit / n : 0;
}

function wordRateGap(fields: FieldInfo[], words: string[]): number {
  let cHit = 0, cTot = 0, wHit = 0, wTot = 0;
  for (const f of fields) {
    for (const o of f.options) {
      const hit = words.some((w) => o.includes(w));
      if (o === f.answer) { cTot++; if (hit) cHit++; } else { wTot++; if (hit) wHit++; }
    }
  }
  return Math.abs((cTot ? cHit / cTot : 0) - (wTot ? wHit / wTot : 0));
}

describe('出題バイアスゲート（N6/N11）', () => {
  it('select欄：正解が単独最長になる割合が40%以下', () => {
    expect(uniquelyLongestRate(selectFields)).toBeLessThanOrEqual(0.4);
  });
  it('account欄：正解が単独最長になる割合が40%以下', () => {
    expect(uniquelyLongestRate(accountFields)).toBeLessThanOrEqual(0.4);
  });
  it('select欄：正解が先頭位置に来る割合が50%以下', () => {
    const n = selectFields.length;
    const first = selectFields.filter((f) => f.options[0] === f.answer).length;
    expect(first / n).toBeLessThanOrEqual(0.5);
  });
  it('account欄：正解位置の平均（相対位置）が中央付近にある', () => {
    const rel = accountFields.map((f) => {
      const i = f.options.indexOf(f.answer);
      return f.options.length > 1 ? i / (f.options.length - 1) : 0;
    });
    const mean = rel.reduce((a, b) => a + b, 0) / rel.length;
    expect(mean).toBeGreaterThanOrEqual(0.4);
    expect(mean).toBeLessThanOrEqual(0.6);
  });
  it('select欄：断定表現の出現率が正解と誤答で15pt以上乖離しない', () => {
    expect(wordRateGap(selectFields, ASSERT_WORDS)).toBeLessThanOrEqual(0.15);
  });
  it('select欄：ヘッジ表現の出現率が正解と誤答で15pt以上乖離しない', () => {
    expect(wordRateGap(selectFields, HEDGE_WORDS)).toBeLessThanOrEqual(0.15);
  });
  it('select欄：問題文とのキーワード重複が最大の選択肢が正解になる割合が40%以下', () => {
    const tokens = (s: string) => {
      const out = new Set<string>();
      for (const m of s.matchAll(/[一-龯ぁ-んァ-ヶー]{2,}/g)) {
        const t = m[0];
        for (let i = 0; i + 2 <= t.length; i++) out.add(t.slice(i, i + 2));
      }
      return out;
    };
    let n = 0, hit = 0;
    for (const f of selectFields) {
      if (f.options.length < 2) continue;
      n++;
      const pt = tokens(f.prompt);
      const scores = f.options.map((o) => { const ot = tokens(o); let s = 0; for (const t of ot) if (pt.has(t)) s++; return s; });
      const ai = f.options.indexOf(f.answer);
      if (scores[ai] === Math.max(...scores) && scores.filter((s) => s === scores[ai]).length === 1) hit++;
    }
    expect(n ? hit / n : 0).toBeLessThanOrEqual(0.4);
  });
  it('数値select欄：正解が中央値になる割合が50%以下', () => {
    const numeric = selectFields.filter((f) => f.options.every((o) => /[0-9]/.test(o) && !isNaN(Number(o.replace(/[^0-9.]/g, '')))));
    if (numeric.length === 0) return;
    let medianHit = 0;
    for (const f of numeric) {
      const nums = f.options.map((o) => Number(o.replace(/[^0-9.]/g, ''))).sort((a, b) => a - b);
      const ans = Number(f.answer.replace(/[^0-9.]/g, ''));
      if (nums[Math.floor(nums.length / 2)] === ans) medianHit++;
    }
    expect(medianHit / numeric.length).toBeLessThanOrEqual(0.5);
  });
});
