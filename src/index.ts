// Falling lines of syntax-highlighted code on a 2D canvas — a hero-section
// background. The costly part of an effect like this is drawing text: a hundred
// fillText calls per line per frame kills the frame budget. So every snippet is
// pre-rendered once into an offscreen canvas and the loop only does drawImage.
// DPR is capped (the text is small anyway) and the canvas is released entirely
// when the section scrolls out of view.

const DEFAULT_SNIPPETS = [
  'const app = express();',
  'export default function Home() {',
  'const [state, setState] = useState(null);',
  'await fetch("/api/data");',
  'return <div className="flex">;',
  'interface Props { children: ReactNode }',
  'const router = useRouter();',
  'npm run build && npm start',
  'git commit -m "feat: add auth"',
  'SELECT * FROM users WHERE id = $1',
  'docker compose up -d',
  'const res = await prisma.user.findMany()',
  'export async function POST(req: Request) {',
  'useEffect(() => { fetchData(); }, []);',
  'throw new Error("Not authorized");',
  'const token = jwt.sign(payload, secret);',
  '<motion.div animate={{ opacity: 1 }}>',
  'const schema = z.object({ name: z.string() });',
  'app.use(cors({ origin: "*" }));',
  'import { NextResponse } from "next/server";',
  'fn main() -> Result<(), Box<dyn Error>> {',
  'CREATE INDEX idx_email ON users(email);',
  'const ws = new WebSocket("wss://api.io");',
  'expect(result).toBe(42);',
  'console.log("Server running on :3000");',
];

const KEYWORDS = [
  'const', 'let', 'var', 'function', 'return', 'export', 'import', 'from',
  'async', 'await', 'default', 'new', 'throw', 'interface', 'fn',
  'SELECT', 'FROM', 'WHERE', 'CREATE', 'INDEX', 'ON', 'if', 'else',
];
const TYPES = ['string', 'number', 'boolean', 'ReactNode', 'Request', 'Result', 'Int', 'Error', 'Props'];
const PUNCT = '{}[]()<>=!+-*/&|;:,.';

export type TokenKind = 'string' | 'keyword' | 'type' | 'number' | 'punct' | 'plain';

export interface Token {
  text: string;
  kind: TokenKind;
}

// Just enough of a tokenizer to colour a one-liner: string literals win, then
// keywords/types at word boundaries, digit runs, punctuation, everything else.
// Not a parser and doesn't try to be.
export function tokenize(text: string): Token[] {
  const stringRanges: [number, number][] = [];
  const strRe = /"[^"]*"|'[^']*'|`[^`]*`/g;
  let m: RegExpExecArray | null;
  while ((m = strRe.exec(text)) !== null) {
    stringRanges.push([m.index, m.index + m[0].length]);
  }

  const tokens: Token[] = [];
  const push = (t: string, kind: TokenKind) => {
    const last = tokens[tokens.length - 1];
    if (last && last.kind === kind) last.text += t;
    else tokens.push({ text: t, kind });
  };

  const atBoundary = (i: number, len: number) =>
    i + len >= text.length || /\W/.test(text[i + len]);

  let i = 0;
  outer: while (i < text.length) {
    const str = stringRanges.find(([s, e]) => i >= s && i < e);
    if (str) {
      push(text.slice(str[0], str[1]), 'string');
      i = str[1];
      continue;
    }

    for (const kw of KEYWORDS) {
      if (text.startsWith(kw, i) && atBoundary(i, kw.length)) {
        push(kw, 'keyword');
        i += kw.length;
        continue outer;
      }
    }

    for (const tp of TYPES) {
      if (text.startsWith(tp, i) && atBoundary(i, tp.length)) {
        push(tp, 'type');
        i += tp.length;
        continue outer;
      }
    }

    if (/\d/.test(text[i])) {
      let num = '';
      while (i < text.length && /\d/.test(text[i])) num += text[i++];
      push(num, 'number');
      continue;
    }

    if (PUNCT.includes(text[i])) {
      push(text[i], 'punct');
      i++;
      continue;
    }

    push(text[i], 'plain');
    i++;
  }

  return tokens;
}

type Rgb = [number, number, number];

// One Dark-ish palette; punctuation takes the accent so the rain picks up
// whatever colour the page is themed with.
function colorFor(kind: TokenKind, accent: Rgb): string {
  switch (kind) {
    case 'string': return 'rgb(152,195,121)';
    case 'keyword': return 'rgb(198,120,221)';
    case 'type': return 'rgb(229,192,123)';
    case 'number': return 'rgb(209,154,102)';
    case 'punct': return `rgb(${accent[0]},${accent[1]},${accent[2]})`;
    case 'plain': return 'rgb(171,178,191)';
  }
}

const FONT = '"JetBrains Mono", "Fira Code", "Consolas", monospace';

function prerenderSnippet(
  text: string,
  size: number,
  dpr: number,
  accent: Rgb,
): { canvas: HTMLCanvasElement; width: number } {
  const measure = document.createElement('canvas').getContext('2d')!;
  measure.font = `${size}px ${FONT}`;
  const totalW = measure.measureText(text).width;

  const offscreen = document.createElement('canvas');
  offscreen.width = Math.ceil(totalW * dpr) + 4;
  offscreen.height = Math.ceil(size * 1.6 * dpr);
  const ctx = offscreen.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.font = `${size}px ${FONT}`;

  const y = size * 1.1;
  let x = 0;
  for (const token of tokenize(text)) {
    ctx.fillStyle = colorFor(token.kind, accent);
    ctx.fillText(token.text, x, y);
    x += ctx.measureText(token.text).width;
  }

  return { canvas: offscreen, width: totalW };
}

interface CodeLine {
  text: string;
  x: number;
  y: number;
  speed: number;
  alpha: number;
  size: number;
  layer: number; // 0 = back, 2 = front
}

const LAYER_SIZE = [10, 12, 14];
const LAYER_SPEED = [0.3, 0.5, 0.8];
const LAYER_ALPHA = [0.08, 0.15, 0.25];

export interface CodeRainOptions {
  /** Lines to rain down. Defaults to a generic web-dev mix. */
  snippets?: string[];
  /** Accent colour for punctuation and the cursor glow. Default [122, 140, 255]. */
  accent?: Rgb;
  /** Cursor glow / ripple. Default true. */
  interactive?: boolean;
  /** devicePixelRatio cap — the text is small, full DPR wastes memory. Default 1.5. */
  maxDpr?: number;
}

export interface CodeRainHandle {
  destroy(): void;
}

export function createCodeRain(canvas: HTMLCanvasElement, options: CodeRainOptions = {}): CodeRainHandle {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('code-rain: canvas has no 2d context');

  const snippets = options.snippets?.length ? options.snippets : DEFAULT_SNIPPETS;
  const accent = options.accent ?? ([122, 140, 255] as Rgb);
  const interactive = options.interactive ?? true;
  const dpr = Math.min(window.devicePixelRatio || 1, options.maxDpr ?? 1.5);

  let W = 0;
  let H = 0;
  let raf = 0;
  let visible = true;
  const mouse = { x: -9999, y: -9999 };
  const lines: CodeLine[] = [];
  const cache = new Map<string, { canvas: HTMLCanvasElement; width: number }>();

  const getSnippet = (text: string, size: number) => {
    const key = `${text}|${size}`;
    let entry = cache.get(key);
    if (!entry) {
      entry = prerenderSnippet(text, size, dpr, accent);
      cache.set(key, entry);
    }
    return entry;
  };

  const dropCache = () => {
    // zeroing the backing store releases the VRAM right away
    cache.forEach(({ canvas: c }) => { c.width = 0; c.height = 0; });
    cache.clear();
  };

  const spawnLine = (startY?: number): CodeLine => {
    const layer = Math.floor(Math.random() * 3);
    return {
      text: snippets[Math.floor(Math.random() * snippets.length)],
      x: Math.random() * W * 0.85,
      y: startY ?? H + Math.random() * 200,
      speed: LAYER_SPEED[layer],
      alpha: LAYER_ALPHA[layer],
      size: LAYER_SIZE[layer],
      layer,
    };
  };

  const init = () => {
    const rect = canvas.getBoundingClientRect();
    const w = rect.width || window.innerWidth;
    const h = rect.height || window.innerHeight;
    // mobile url-bar collapse fires resize — don't restart the rain for that
    if (w === W && h === H && lines.length) return;
    W = w;
    H = h;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dropCache();

    lines.length = 0;
    const count = Math.floor(W / 30);
    for (let i = 0; i < count; i++) lines.push(spawnLine(Math.random() * H));
    lines.sort((a, b) => a.layer - b.layer); // back to front, once
  };

  const draw = () => {
    if (!visible) {
      // free the canvas while off-screen; restored on the next visible frame
      if (canvas.width > 0) { canvas.width = 0; canvas.height = 0; }
      raf = requestAnimationFrame(draw);
      return;
    }
    if (canvas.width === 0 && W > 0) {
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    ctx.clearRect(0, 0, W, H);

    const { x: mx, y: my } = mouse;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      line.y -= line.speed;

      const dx = mx - line.x;
      const dy = my - line.y;
      const dist = Math.sqrt(dx * dx + dy * dy);

      let alpha = line.alpha;
      if (dist < 200) alpha += ((200 - dist) / 200) * 0.3;

      let offsetX = 0;
      if (dist < 250 && dist > 1) offsetX = (dx / dist) * ((250 - dist) / 250) * 15;

      const snippet = getSnippet(line.text, line.size);
      ctx.globalAlpha = alpha;
      ctx.drawImage(
        snippet.canvas,
        0, 0, snippet.canvas.width, snippet.canvas.height,
        line.x + offsetX, line.y - line.size * 0.5,
        snippet.width, line.size * 1.6,
      );
      ctx.globalAlpha = 1;

      if (line.y < -30) {
        // respawn in the same layer so the depth sort stays valid
        const next = spawnLine();
        next.layer = line.layer;
        next.speed = LAYER_SPEED[line.layer];
        next.alpha = LAYER_ALPHA[line.layer];
        next.size = LAYER_SIZE[line.layer];
        lines[i] = next;
      }
    }

    if (interactive && mx > 0 && my > 0) {
      const g = ctx.createRadialGradient(mx, my, 0, mx, my, 160);
      g.addColorStop(0, `rgba(${accent[0]},${accent[1]},${accent[2]},0.08)`);
      g.addColorStop(0.5, `rgba(${accent[0]},${accent[1]},${accent[2]},0.03)`);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(mx, my, 160, 0, Math.PI * 2);
      ctx.fill();
    }

    raf = requestAnimationFrame(draw);
  };

  const onMove = (e: MouseEvent) => {
    const rect = canvas.getBoundingClientRect();
    mouse.x = e.clientX - rect.left;
    mouse.y = e.clientY - rect.top;
  };
  const onLeave = () => { mouse.x = -9999; mouse.y = -9999; };
  const onResize = () => init();

  const observed = canvas.closest('section') || canvas.parentElement || canvas;
  const observer = new IntersectionObserver(
    ([entry]) => { visible = entry.isIntersecting; },
    { rootMargin: '200px 0px' },
  );
  observer.observe(observed);

  init();
  raf = requestAnimationFrame(draw);
  if (interactive) {
    window.addEventListener('mousemove', onMove);
    canvas.addEventListener('mouseleave', onLeave);
  }
  window.addEventListener('resize', onResize);

  return {
    destroy() {
      cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener('mousemove', onMove);
      canvas.removeEventListener('mouseleave', onLeave);
      window.removeEventListener('resize', onResize);
      dropCache();
    },
  };
}
