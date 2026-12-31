import { useState } from 'react';
import { Delete } from 'lucide-react';
import { useDeck } from '../context/DeckContext';

// Safe arithmetic evaluator without eval()
function evaluateCalc(expr: string): string {
  const sanitized = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/[^0-9+\-*/.() ]/g, '');
  if (!sanitized.trim()) return '0';
  try {
    // Simple shunting-yard parser for +, -, *, /
    const tokens = sanitized.match(/(\d+(?:\.\d+)?|[+\-*/()])/g);
    if (!tokens) return '0';
    const values: number[] = [];
    const ops: string[] = [];
    const prec: Record<string, number> = { '+': 1, '-': 1, '*': 2, '/': 2 };
    const apply = () => {
      const op = ops.pop()!;
      const b = values.pop() ?? 0;
      const a = values.pop() ?? 0;
      if (op === '+') values.push(a + b);
      else if (op === '-') values.push(a - b);
      else if (op === '*') values.push(a * b);
      else if (op === '/') values.push(b === 0 ? NaN : a / b);
    };
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i];
      if (/^\d/.test(t)) {
        values.push(parseFloat(t));
      } else if (t === '(') {
        ops.push(t);
      } else if (t === ')') {
        while (ops.length && ops[ops.length - 1] !== '(') apply();
        ops.pop();
      } else {
        while (ops.length && (prec[ops[ops.length - 1]] ?? 0) >= (prec[t] ?? 0)) apply();
        ops.push(t);
      }
    }
    while (ops.length) apply();
    const res = values[0];
    if (!Number.isFinite(res)) return 'Error';
    return String(Number(res.toPrecision(12)));
  } catch {
    return 'Error';
  }
}

const KEYS = [
  'C', '(', ')', '÷',
  '7', '8', '9', '×',
  '4', '5', '6', '-',
  '1', '2', '3', '+',
  '0', '.', 'DEL', '=',
];

export function PanicCalculator() {
  const { unlockPanic } = useDeck();
  const [display, setDisplay] = useState('0');
  const [history, setHistory] = useState('');
  const [clearTaps, setClearTaps] = useState(0);

  const handlePress = (key: string) => {
    if (key === 'C') {
      setDisplay('0');
      setHistory('');
      const nextTaps = clearTaps + 1;
      setClearTaps(nextTaps);
      if (nextTaps >= 4) {
        unlockPanic();
      }
      return;
    }

    setClearTaps(0);

    if (key === 'DEL') {
      setDisplay((prev) => (prev.length <= 1 || prev === 'Error' ? '0' : prev.slice(0, -1)));
      return;
    }

    if (key === '=') {
      // Secret code to unlock Cyberdeck stealth calculator
      if (display.trim() === '1337') {
        unlockPanic();
        return;
      }
      const result = evaluateCalc(display);
      setHistory(`${display} =`);
      setDisplay(result);
      return;
    }

    setDisplay((prev) => {
      if (prev === '0' && /[0-9]/.test(key)) return key;
      if (prev === 'Error') return key;
      return prev + key;
    });
  };

  return (
    <div className="min-h-screen w-full bg-[#0A0C0F] text-[#E6EDF3] flex items-center justify-center p-4">
      <div className="w-full max-w-xs bg-[#12161C] border border-[#1E2633] rounded-2xl p-5 shadow-2xl">
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-medium text-[#8B9BB0]">Calculator</span>
          <button
            type="button"
            onClick={unlockPanic}
            className="text-[11px] text-[#3A4658] hover:text-[#8B9BB0] transition-colors"
            title="Restore workspace"
          >
            Standard
          </button>
        </div>

        <div className="bg-[#0A0D12] border border-[#1E2633] rounded-xl px-4 py-5 mb-4 text-right min-h-[96px] flex flex-col justify-end">
          <div className="text-xs font-mono text-[#6E7D91] min-h-[16px] truncate">{history}</div>
          <div className="text-3xl font-mono tabular-nums text-white truncate mt-1">{display}</div>
        </div>

        <div className="grid grid-cols-4 gap-2">
          {KEYS.map((key) => {
            const isOp = ['÷', '×', '-', '+'].includes(key);
            const isEq = key === '=';
            const isClear = key === 'C';
            return (
              <button
                key={key}
                type="button"
                onClick={() => handlePress(key)}
                className={`h-13 rounded-xl font-mono text-base font-medium transition-colors flex items-center justify-center active:scale-95 ${
                  isEq
                    ? 'bg-[#2563EB] hover:bg-[#1D4ED8] text-white'
                    : isOp
                    ? 'bg-[#1A222E] hover:bg-[#232D3D] text-[#60A5FA]'
                    : isClear
                    ? 'bg-[#1A222E] hover:bg-[#232D3D] text-[#F87171]'
                    : 'bg-[#151B24] hover:bg-[#1D2532] text-[#E6EDF3]'
                }`}
              >
                {key === 'DEL' ? <Delete className="w-4 h-4" /> : key}
              </button>
            );
          })}
        </div>
        <p className="mt-4 text-[11px] text-center text-[#3A4658]">
          Enter 1337 = or tap C four times to exit disguise
        </p>
      </div>
    </div>
  );
}
