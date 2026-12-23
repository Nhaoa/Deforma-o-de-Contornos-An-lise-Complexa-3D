import {
  Complex,
  cAdd,
  cSub,
  cMul,
  cDiv,
  cNeg,
  cPow,
  cSin,
  cCos,
  cTan,
  cExp,
  cLog,
  cSqrt,
  cSinh,
  cCosh,
  cAbs,
  complex,
} from './complex';

type TokenType = 'number' | 'ident' | 'op' | 'lparen' | 'rparen' | 'eof';

interface Token {
  type: TokenType;
  value: string;
  pos: number;
}

export type ComplexFn = (z: Complex) => Complex;

export interface ParseResult {
  ok: true;
  fn: ComplexFn;
  normalized: string;
  latex: string;
}

export interface ParseError {
  ok: false;
  error: string;
}

const FUNCTIONS: Record<string, (z: Complex) => Complex> = {
  sin: cSin,
  sen: cSin,
  cos: cCos,
  tan: cTan,
  tg: cTan,
  exp: cExp,
  log: cLog,
  ln: cLog,
  sqrt: cSqrt,
  raiz: cSqrt,
  sinh: cSinh,
  senh: cSinh,
  cosh: cCosh,
  abs: (z) => complex(cAbs(z), 0),
};

const CONSTANTS: Record<string, Complex> = {
  i: { re: 0, im: 1 },
  pi: { re: Math.PI, im: 0 },
  e: { re: Math.E, im: 0 },
};

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let idx = 0;
  const src = input.trim();

  while (idx < src.length) {
    const ch = src[idx];
    if (/\s/.test(ch)) {
      idx++;
      continue;
    }

    // Number literal (with optional decimal point, comma accepted as decimal too)
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(src[idx + 1] ?? ''))) {
      const start = idx;
      let hasDot = ch === '.';
      idx++;
      while (idx < src.length && (/[0-9]/.test(src[idx]) || (!hasDot && src[idx] === '.'))) {
        if (src[idx] === '.') hasDot = true;
        idx++;
      }
      tokens.push({ type: 'number', value: src.slice(start, idx), pos: start });
      continue;
    }

    // Identifier (variable, constant, function name)
    if (/[a-zA-Zπ]/.test(ch)) {
      const start = idx;
      if (ch === 'π') {
        tokens.push({ type: 'ident', value: 'pi', pos: start });
        idx++;
        continue;
      }
      idx++;
      while (idx < src.length && /[a-zA-Z]/.test(src[idx])) {
        idx++;
      }
      const raw = src.slice(start, idx).toLowerCase();
      // Split implicit sequences like "iz" or "zi" if not a known function/constant
      if (raw in FUNCTIONS || raw in CONSTANTS || raw === 'z') {
        tokens.push({ type: 'ident', value: raw, pos: start });
      } else {
        // Attempt splitting character by character for expressions like "iz" or "zi"
        let validSplit = true;
        for (const c of raw) {
          if (c !== 'z' && c !== 'i' && c !== 'e') {
            validSplit = false;
            break;
          }
        }
        if (validSplit) {
          for (let k = 0; k < raw.length; k++) {
            tokens.push({ type: 'ident', value: raw[k], pos: start + k });
          }
        } else {
          tokens.push({ type: 'ident', value: raw, pos: start });
        }
      }
      continue;
    }

    if (ch === '(' || ch === '[' || ch === '{') {
      tokens.push({ type: 'lparen', value: '(', pos: idx });
      idx++;
      continue;
    }

    if (ch === ')' || ch === ']' || ch === '}') {
      tokens.push({ type: 'rparen', value: ')', pos: idx });
      idx++;
      continue;
    }

    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'op', value: ch, pos: idx });
      idx++;
      continue;
    }

    if (ch === '×' || ch === '·') {
      tokens.push({ type: 'op', value: '*', pos: idx });
      idx++;
      continue;
    }

    if (ch === '−') {
      tokens.push({ type: 'op', value: '-', pos: idx });
      idx++;
      continue;
    }

    throw new Error(`Caractere não reconhecido "${ch}" na posição ${idx + 1}.`);
  }

  tokens.push({ type: 'eof', value: '', pos: src.length });
  return tokens;
}

type AstNode =
  | { kind: 'num'; val: Complex }
  | { kind: 'var' }
  | { kind: 'const'; name: string; val: Complex }
  | { kind: 'neg'; expr: AstNode }
  | { kind: 'bin'; op: '+' | '-' | '*' | '/' | '^'; left: AstNode; right: AstNode }
  | { kind: 'call'; name: string; arg: AstNode };

class Parser {
  private tokens: Token[];
  private pos = 0;

  constructor(tokens: Token[]) {
    this.tokens = tokens;
  }

  private peek(): Token {
    return this.tokens[this.pos];
  }

  private next(): Token {
    return this.tokens[this.pos++];
  }

  public parse(): AstNode {
    if (this.peek().type === 'eof') {
      throw new Error('Digite uma expressão para f(z), por exemplo: 1/(z - 1) + 1/(z + 1).');
    }
    const node = this.parseAddSub();
    if (this.peek().type !== 'eof') {
      throw new Error(`Token inesperado "${this.peek().value}" na posição ${this.peek().pos + 1}.`);
    }
    return node;
  }

  private parseAddSub(): AstNode {
    let left = this.parseMulDiv();
    while (this.peek().type === 'op' && (this.peek().value === '+' || this.peek().value === '-')) {
      const op = this.next().value as '+' | '-';
      const right = this.parseMulDiv();
      left = { kind: 'bin', op, left, right };
    }
    return left;
  }

  private canStartImplicitMul(tok: Token): boolean {
    return tok.type === 'lparen' || tok.type === 'ident' || tok.type === 'number';
  }

  private parseMulDiv(): AstNode {
    let left = this.parseUnary();
    while (true) {
      const tok = this.peek();
      if (tok.type === 'op' && (tok.value === '*' || tok.value === '/')) {
        const op = this.next().value as '*' | '/';
        const right = this.parseUnary();
        left = { kind: 'bin', op, left, right };
      } else if (this.canStartImplicitMul(tok)) {
        // Implicit multiplication: 2z, 2(z-1), (z-1)(z+1), z sin(z)
        const right = this.parseUnary();
        left = { kind: 'bin', op: '*', left, right };
      } else {
        break;
      }
    }
    return left;
  }

  private parseUnary(): AstNode {
    const tok = this.peek();
    if (tok.type === 'op' && tok.value === '+') {
      this.next();
      return this.parseUnary();
    }
    if (tok.type === 'op' && tok.value === '-') {
      this.next();
      return { kind: 'neg', expr: this.parseUnary() };
    }
    return this.parsePower();
  }

  private parsePower(): AstNode {
    const base = this.parsePrimary();
    if (this.peek().type === 'op' && this.peek().value === '^') {
      this.next();
      const exponent = this.parseUnary();
      return { kind: 'bin', op: '^', left: base, right: exponent };
    }
    return base;
  }

  private parsePrimary(): AstNode {
    const tok = this.peek();

    if (tok.type === 'number') {
      this.next();
      const n = Number(tok.value);
      if (!Number.isFinite(n)) {
        throw new Error(`Número inválido "${tok.value}".`);
      }
      return { kind: 'num', val: { re: n, im: 0 } };
    }

    if (tok.type === 'ident') {
      this.next();
      if (tok.value === 'z') {
        return { kind: 'var' };
      }
      if (tok.value in CONSTANTS) {
        return { kind: 'const', name: tok.value, val: CONSTANTS[tok.value] };
      }
      if (tok.value in FUNCTIONS) {
        if (this.peek().type !== 'lparen') {
          throw new Error(`A função "${tok.value}" precisa de parênteses, ex.: ${tok.value}(z).`);
        }
        this.next(); // consume '('
        const arg = this.parseAddSub();
        if (this.peek().type !== 'rparen') {
          throw new Error(`Falta fechar parêntese ")" após ${tok.value}(...).`);
        }
        this.next(); // consume ')'
        return { kind: 'call', name: tok.value, arg };
      }
      throw new Error(
        `Símbolo desconhecido "${tok.value}". Use a variável z, i, pi, e ou funções como sin, cos, exp, log, sqrt.`
      );
    }

    if (tok.type === 'lparen') {
      this.next();
      const expr = this.parseAddSub();
      if (this.peek().type !== 'rparen') {
        throw new Error('Parêntese "(" não foi fechado com ")".');
      }
      this.next();
      return expr;
    }

    throw new Error(`Expressão incompleta perto de "${tok.value || 'fim da linha'}".`);
  }
}

function compileAst(node: AstNode): ComplexFn {
  switch (node.kind) {
    case 'num':
      return () => node.val;
    case 'var':
      return (z) => z;
    case 'const':
      return () => node.val;
    case 'neg': {
      const inner = compileAst(node.expr);
      return (z) => cNeg(inner(z));
    }
    case 'bin': {
      const l = compileAst(node.left);
      const r = compileAst(node.right);
      switch (node.op) {
        case '+':
          return (z) => cAdd(l(z), r(z));
        case '-':
          return (z) => cSub(l(z), r(z));
        case '*':
          return (z) => cMul(l(z), r(z));
        case '/':
          return (z) => cDiv(l(z), r(z));
        case '^':
          return (z) => cPow(l(z), r(z));
      }
    }
    case 'call': {
      const fn = FUNCTIONS[node.name];
      const arg = compileAst(node.arg);
      return (z) => fn(arg(z));
    }
  }
}

function astToLatex(node: AstNode, parentPrec = 0): string {
  const wrap = (s: string, prec: number) => (prec < parentPrec ? `\\left(${s}\\right)` : s);

  switch (node.kind) {
    case 'num':
      return String(node.val.re);
    case 'var':
      return 'z';
    case 'const':
      return node.name === 'pi' ? '\\pi' : node.name;
    case 'neg':
      return wrap(`-${astToLatex(node.expr, 3)}`, 2);
    case 'call': {
      const argStr = astToLatex(node.arg, 0);
      if (node.name === 'sqrt' || node.name === 'raiz') return `\\sqrt{${argStr}}`;
      if (node.name === 'abs') return `\\left|${argStr}\\right|`;
      const fnName = node.name === 'sen' ? 'sin' : node.name === 'tg' ? 'tan' : node.name;
      return `\\${fnName}\\left(${argStr}\\right)`;
    }
    case 'bin': {
      if (node.op === '/') {
        return `\\frac{${astToLatex(node.left, 0)}}{${astToLatex(node.right, 0)}}`;
      }
      if (node.op === '^') {
        const base =
          node.left.kind === 'bin' || node.left.kind === 'neg'
            ? `\\left(${astToLatex(node.left, 0)}\\right)`
            : astToLatex(node.left, 4);
        return `${base}^{${astToLatex(node.right, 0)}}`;
      }
      if (node.op === '*') {
        const l = astToLatex(node.left, 2);
        const r = astToLatex(node.right, 2);
        const omitDot =
          (node.left.kind === 'num' && (node.right.kind === 'var' || node.right.kind === 'const')) ||
          (node.left.kind === 'num' && node.right.kind === 'call');
        return wrap(omitDot ? `${l}${r}` : `${l} \\cdot ${r}`, 2);
      }
      if (node.op === '+') {
        return wrap(`${astToLatex(node.left, 1)} + ${astToLatex(node.right, 1)}`, 1);
      }
      return wrap(`${astToLatex(node.left, 1)} - ${astToLatex(node.right, 2)}`, 1);
    }
  }
}

export function parseComplexExpression(input: string): ParseResult | ParseError {
  try {
    const cleaned = input.trim().replace(/^f\s*\(\s*z\s*\)\s*=\s*/i, '');
    const tokens = tokenize(cleaned);
    const parser = new Parser(tokens);
    const ast = parser.parse();
    const fn = compileAst(ast);
    return {
      ok: true,
      fn,
      normalized: cleaned,
      latex: astToLatex(ast),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Erro ao interpretar a função f(z).',
    };
  }
}
