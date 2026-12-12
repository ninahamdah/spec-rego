// L038-arith: Arithmetic: `+ - * / %` and unary minus, exact over arbitrary-precision numbers, set difference, the
// text of a result. Its row is in DESIGN.md "Leaves".
//
// OPA's topdown/arithmetic.go over math/big: the narrowest representation that holds the operands exactly —
// small ints, then big integers, then big.Float (64-bit mantissa, wider when an operand's digits need it,
// round-to-nearest-even). Division is exact only for a small-int quotient that divides evenly; every other
// quotient, big integers included, is the big.Float quotient. Modulo exists only for integers. Minus on two
// sets is set difference, with OPA's operand errors for mixed kinds. A computed float prints as Go's
// big.Float Text: 'f' when it is an integer, else 'g', both at the fewest digits that name the value.
//
// L005-eval answers these five names inside the evaluator (eval/eval/builtins.js SIMPLE_BUILTINS) as a
// stopgap until this leaf lands; registering alone would never be reached, so this module also retires the
// five names from SIMPLE_BUILTINS, as L015-compare does for its six.

import { SIMPLE_BUILTINS } from '../eval/eval/builtins.js';
import { decimalOf, isInteger, num, toBigInt } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isNumber, isSet, setOf } from '../core/value.js';

for (const name of ['plus', 'minus', 'mul', 'div', 'rem']) SIMPLE_BUILTINS.delete(name);

const MIN_SMALL = -(2n ** 31n);
const MAX_SMALL = 2n ** 31n - 1n;

// A binary float {sign, mant, exp, prec}: value = sign * mant * 2^exp, mant a prec-bit integer (0 for zero,
// whose sign still matters: 0 / -1 is -0 in OPA, and prints "-0").
const bitLength = (x) => (x === 0n ? 0 : x.toString(2).length);

// The exact rational p/q (q > 0) rounded to prec significant bits, ties to even.
function roundRational(sign, p, q, prec) {
  if (p === 0n) return { sign, mant: 0n, exp: 0n, prec };
  let e = BigInt(bitLength(p) - bitLength(q));
  const below = (k) => (k >= 0n ? p < q << k : p << -k < q);
  while (below(e)) e -= 1n;
  while (!below(e + 1n)) e += 1n;
  const shift = BigInt(prec - 1) - e;
  const numr = shift >= 0n ? p << shift : p;
  const den = shift >= 0n ? q : q << -shift;
  let mant = numr / den;
  const rem = numr % den;
  if (2n * rem > den || (2n * rem === den && mant % 2n === 1n)) mant += 1n;
  if (bitLength(mant) > prec) {
    mant >>= 1n;
    e += 1n;
  }
  return { sign, mant, exp: e - BigInt(prec - 1), prec };
}

// Go's big.Float SetString on a fresh Float: precision 64, or the bits the written mantissa needs.
function floatOf(n) {
  const d = decimalOf(n);
  const prec = Math.max(64, Math.ceil(d.digits.length * Math.log2(10)) + 1);
  if (d.sign === 0) return { sign: n.text.startsWith('-') ? -1 : 1, mant: 0n, exp: 0n, prec };
  const digits = BigInt(d.digits);
  const scale = d.exp - BigInt(d.digits.length);
  const p = scale >= 0n ? digits * 10n ** scale : digits;
  const q = scale >= 0n ? 1n : 10n ** -scale;
  return roundRational(d.sign, p, q, prec);
}

function rationalOf(f) {
  if (f.mant === 0n) return [0n, 1n];
  return f.exp >= 0n ? [BigInt(f.sign) * (f.mant << f.exp), 1n] : [BigInt(f.sign) * f.mant, 1n << -f.exp];
}

function floatOp(name, x, y) {
  const prec = Math.max(x.prec, y.prec);
  const [xp, xq] = rationalOf(x);
  const [yp, yq] = rationalOf(y);
  let p;
  let q;
  if (name === 'plus' || name === 'minus') {
    p = name === 'plus' ? xp * yq + yp * xq : xp * yq - yp * xq;
    q = xq * yq;
  } else if (name === 'mul') {
    p = xp * yp;
    q = xq * yq;
  } else {
    p = xp * yq;
    q = xq * yp;
    if (q < 0n) {
      p = -p;
      q = -q;
    }
  }
  if (p === 0n) {
    const prod = name === 'mul' || name === 'div';
    const sign = prod ? x.sign * y.sign : x.sign;
    return { sign: name === 'minus' && x.mant === 0n && y.mant === 0n ? 1 : sign, mant: 0n, exp: 0n, prec };
  }
  return roundRational(p < 0n ? -1 : 1, p < 0n ? -p : p, q, prec);
}

// The shortest decimal naming this float at its precision, as {digits, exp}: value = 0.digits * 10^exp.
function shortestDecimal(f) {
  const [p, q] = rationalOf(f);
  const abs = p < 0n ? -p : p;
  const approx = Math.round((bitLength(abs) - bitLength(q)) * Math.log10(2));
  for (let nd = 1; nd <= 40; nd += 1) {
    for (const exp of [approx + 1, approx + 2, approx]) {
      const scale = BigInt(nd - exp);
      const scaled = scale >= 0n ? abs * 10n ** scale : abs;
      const den = scale >= 0n ? q : q * 10n ** -scale;
      let digits = scaled / den;
      if (2n * (scaled % den) >= den) digits += 1n;
      let text = digits.toString();
      let outExp = exp;
      if (text.length > nd) {
        text = text.slice(0, nd);
        outExp += 1;
      }
      text = text.padStart(nd, '0').replace(/0+$/, '') || '0';
      const up = BigInt(Math.max(0, outExp - text.length));
      const down = BigInt(Math.max(0, text.length - outExp));
      const back = roundRational(f.sign, BigInt(text) * 10n ** up, 10n ** down, f.prec);
      if (back.mant === f.mant && back.exp === f.exp) return { digits: text, exp: outExp };
    }
  }
  return { digits: '0', exp: 0 };
}

// Go big.Float Text('f'|'g', -1): integers in full, else the shortest decimal, scientific past Go's bounds.
function floatText(f) {
  if (f.mant === 0n) return f.sign < 0 ? '-0' : '0';
  const sign = f.sign < 0 ? '-' : '';
  if (f.exp >= 0n) return sign + (f.mant << f.exp).toString();
  const { digits, exp } = shortestDecimal(f);
  if (exp < -3 || exp > 21) {
    const mant = digits.length === 1 ? digits : `${digits[0]}.${digits.slice(1)}`;
    const e = exp - 1;
    return `${sign}${mant}e${e < 0 ? '-' : '+'}${String(Math.abs(e)).padStart(2, '0')}`;
  }
  if (exp <= 0) return `${sign}0.${'0'.repeat(-exp)}${digits}`;
  if (exp >= digits.length) return sign + digits + '0'.repeat(exp - digits.length);
  return `${sign}${digits.slice(0, exp)}.${digits.slice(exp)}`;
}

const smallInt = (n) => {
  const i = isInteger(n) ? toBigInt(n) : null;
  return i !== null && i >= MIN_SMALL && i <= MAX_SMALL ? i : null;
};

// The small-int path: a result, or null when division does not divide evenly (the float path answers).
function smallArith(name, x, y) {
  if (name === 'div' && y === 0n) throw builtinError(name, 'divide by zero');
  if (name === 'rem' && y === 0n) throw builtinError(name, 'modulo by zero');
  if (name === 'plus') return num(x + y);
  if (name === 'minus') return num(x - y);
  if (name === 'mul') return num(x * y);
  if (name === 'rem') return num(x % y);
  return x !== 0n && x % y === 0n ? num(x / y) : null;
}

// The big-integer path for every name but div: a result, or null when an operand is not an integer.
function bigArith(name, a, b) {
  if (!isInteger(a) || !isInteger(b)) return null;
  const bx = toBigInt(a);
  const by = toBigInt(b);
  if (bx === null || by === null) return null;
  if (name === 'plus') return num(bx + by);
  if (name === 'minus') return num(bx - by);
  if (name === 'mul') return num(bx * by);
  if (by === 0n) throw builtinError(name, 'modulo by zero');
  return num(bx % by);
}

// One binary operation on two RegoNumbers, OPA's arithOp.eval. Throws the builtin's own error.
function evalArith(name, a, b) {
  const x = smallInt(a);
  const y = smallInt(b);
  if (x !== null && y !== null) {
    const small = smallArith(name, x, y);
    if (small !== null) return small;
  }
  if (name !== 'div') {
    const big = bigArith(name, a, b);
    if (big !== null) return big;
  }
  if (name === 'rem') throw builtinError(name, 'modulo on floating-point number');
  const fx = floatOf(a);
  const fy = floatOf(b);
  if (name === 'div' && fy.mant === 0n) throw builtinError(name, 'divide by zero');
  return num(floatText(floatOp(name, fx, fy)));
}

function numberOperand(name, pos, v) {
  if (!isNumber(v)) throw operandTypeError(name, pos, v, 'number');
  return v;
}

for (const name of ['plus', 'mul', 'div', 'rem']) {
  defineBuiltin(name, {
    fn: ([a, b]) => evalArith(name, numberOperand(name, 1, a), numberOperand(name, 2, b)),
  });
}

defineBuiltin('minus', {
  fn: ([a, b]) => {
    if (isNumber(a) && isNumber(b)) return evalArith('minus', a, b);
    if (isSet(a) && isSet(b)) return setOf([...a].filter((v) => !b.has(v)));
    if (!isNumber(a) && !isSet(a)) throw operandTypeError('minus', 1, a, 'number', 'set');
    if (isNumber(b)) throw operandTypeError('minus', 2, b, 'set');
    throw operandTypeError('minus', 2, b, 'number');
  },
});

// add(a, b): the RegoNumber a + b.
export function add(a, b) {
  return evalArith('plus', a, b);
}

// subtract(a, b): the RegoNumber a - b.
export function subtract(a, b) {
  return evalArith('minus', a, b);
}

// multiply(a, b): the RegoNumber a * b.
export function multiply(a, b) {
  return evalArith('mul', a, b);
}

// divide(a, b): the RegoNumber a / b; throws div's errors.
export function divide(a, b) {
  return evalArith('div', a, b);
}
