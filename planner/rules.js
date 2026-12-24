// Selecting rows of a layer's table by a rule: "yield > 4.5 and variety is one of A, B". Pure.

import { tx } from '../mgis2x/i18n.js';
import { cellText } from './attrs.js';

export const OPS = [
  { key: 'eq', label: tx('is'), needs: 1 },
  { key: 'ne', label: tx('is not'), needs: 1 },
  { key: 'in', label: tx('is one of'), needs: 1, sub: tx('Values with commas between them') },
  { key: 'has', label: tx('contains'), needs: 1 },
  { key: 'starts', label: tx('starts with'), needs: 1 },
  { key: 'gt', label: tx('more than'), needs: 1, number: true },
  { key: 'ge', label: tx('at least'), needs: 1, number: true },
  { key: 'lt', label: tx('less than'), needs: 1, number: true },
  { key: 'le', label: tx('at most'), needs: 1, number: true },
  { key: 'between', label: tx('between'), needs: 2, number: true, sub: tx('Both ends count') },
  { key: 'empty', label: tx('has no value'), needs: 0 },
  { key: 'filled', label: tx('has a value'), needs: 0 },
];

/** A number from a cell or a typed value: '4,5' and ' 4.5 ' are 4.5; anything else is NaN. */
export function numberOf(text) {
  const t = String(text ?? '').trim().replace(/\s/g, '');
  if (!/^[-+]?(\d+([.,]\d*)?|[.,]\d+)(e[-+]?\d+)?$/i.test(t)) return NaN;
  return Number(t.replace(',', '.'));
}

const low = (s) => String(s ?? '').trim().toLowerCase();

/** Does one row meet one condition {column, op, value, value2}? Text compares without case; numbers as numbers. */
export function meets(feature, c) {
  const cell = cellText(feature, c.column), op = OPS.find((o) => o.key === c.op);
  if (!op) return false;
  if (c.op === 'empty') return cell.trim() === '';
  if (c.op === 'filled') return cell.trim() !== '';
  if (op.number) {
    const x = numberOf(cell), a = numberOf(c.value), b = numberOf(c.value2);
    if (Number.isNaN(x) || Number.isNaN(a)) return false;
    if (c.op === 'gt') return x > a;
    if (c.op === 'ge') return x >= a;
    if (c.op === 'lt') return x < a;
    if (c.op === 'le') return x <= a;
    if (Number.isNaN(b)) return false;
    return x >= Math.min(a, b) && x <= Math.max(a, b);
  }
  const v = low(c.value), t = low(cell);
  const same = (p, q) => { const x = numberOf(p), y = numberOf(q); return !Number.isNaN(x) && !Number.isNaN(y) ? x === y : p === q; };
  if (c.op === 'eq') return same(t, v);
  if (c.op === 'ne') return !same(t, v);
  if (c.op === 'in') return String(c.value ?? '').split(/[,;]/).map(low).filter((x) => x !== '').some((x) => same(t, x));
  if (c.op === 'has') return t.includes(v);
  if (c.op === 'starts') return t.startsWith(v);
  return false;
}

/** What is wrong with a condition, in words, or '' when it can be used. */
export function conditionProblem(c) {
  const op = OPS.find((o) => o.key === c?.op);
  if (!c?.column) return tx('Choose a column.');
  if (!op) return tx('Choose how to compare.');
  if (op.needs >= 1 && String(c.value ?? '').trim() === '') return tx('Type a value.');
  if (op.number && Number.isNaN(numberOf(c.value))) return tx`"${c.value}" is not a number.`;
  if (op.needs === 2 && Number.isNaN(numberOf(c.value2))) return tx('Type both ends as numbers.');
  return '';
}

/**
 * The rows a rule picks.
 * @param rule {{all: boolean, conditions: object[]}} all: every condition must hold; else any one
 * @returns {number[]}
 */
export function rowsMatching(features, rule) {
  const cs = (rule?.conditions || []).filter((c) => !conditionProblem(c));
  if (!cs.length) return [];
  const out = [];
  features.forEach((f, i) => { if (rule.all === false ? cs.some((c) => meets(f, c)) : cs.every((c) => meets(f, c))) out.push(i); });
  return out;
}

/** Combine what a rule picked with what is ticked now: 'new', 'add', 'remove' or 'within'. @returns {number[]} sorted */
export function combine(ticked, picked, how = 'new') {
  const t = new Set(ticked), p = new Set(picked);
  const out = how === 'add' ? [...t, ...p] : how === 'remove' ? [...t].filter((i) => !p.has(i)) : how === 'within' ? [...t].filter((i) => p.has(i)) : [...p];
  return [...new Set(out)].sort((a, b) => a - b);
}

/** The rule in words: 'yield more than 4.5 and variety is one of A, B'. */
export function ruleText(rule) {
  const cs = (rule?.conditions || []).filter((c) => !conditionProblem(c));
  return cs.map((c) => {
    const op = OPS.find((o) => o.key === c.op), col = c.column === '(label)' ? 'label' : c.column;
    return op.needs === 0 ? `${col} ${op.label}` : op.needs === 2 ? tx`${col} between ${c.value} and ${c.value2}` : `${col} ${op.label} ${c.value}`;
  }).join(rule.all === false ? tx(' or ') : tx(' and '));
}
