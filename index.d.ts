// Types for public/lib/hanzi.js ("画一个字": write one Chinese character with a personality).
// Coordinates are in a 256 x 256 box, x to the right, y downwards.

/** One stroke from the data: its centre line as [x, y] points, with the Kaiti width at 13 places. */
export type DataStroke = Array<[number, number]> & { fw?: number[] };

/** 书风: 俊逸 瘦劲 雄厚 险峻 方峻 跌宕 朴茂 小楷. 小楷 (xiaokai) is only used when asked for, never picked by a seed. */
export type StyleId = 'junyi' | 'shoujin' | 'xionghou' | 'xianjun' | 'fangzhuo' | 'diedang' | 'pumao' | 'xiaokai';

/**
 * A writer: a style and stable habits. makeHand(seed) gives the same hand for the same seed.
 * Every number can be changed; the main ones are listed in public/lib/style.js.
 */
export interface Hand {
  style: StyleId; name: string; note: string; id: string;
  weight: number; heng: number; aspect: number; rise: number; core: number; reach: number; link: number;
  [key: string]: unknown;
}

export interface WriteOptions {
  /** Which writing of the character. Same seed and hand give the same result. Default 1. */
  seed?: number;
  /** The writer: a number for makeHand, or a (partial) hand object. Default 1. */
  hand?: number | Partial<Hand>;
  /** Fixes the style when hand is a number. */
  style?: StyleId;
  tool?: 'brush' | 'pen';
  /** 0..1: strokes look carved and weathered, as in a stone rubbing (剥蚀), and never run dry. Default 0. */
  chip?: number;
  /** 0..1, how much small irregularity (潦草度). */
  mess?: number;
  /** 0..1, 0.5 is upright (倾斜). */
  slant?: number;
  /** 0..1, brush pressure (笔压). */
  press?: number;
  /** 0..1, faster is thinner and drier, and strokes run on into each other more often (速度). */
  speed?: number;
  /** 0 centred tip, round strokes .. 1 side of the brush, square strokes; 0.4 leaves it to the hand (笔锋). */
  side?: number;
  /** 0 regular Kaiti .. 1 strong main stroke and tight centre (结字变化). */
  form?: number;
  /** -1..1: left part wider, top part taller, parts further apart, left part higher. */
  lr?: number; tb?: number; gap?: number; stag?: number;
  /** Extra lean of the whole character, degrees. */
  tilt?: number;
  /** How much ink the brush still holds: 1 freshly dipped .. 0 nearly dry. Default 1. */
  ink?: number;
  [key: string]: unknown;
}

export interface InkBox { x0: number; y0: number; x1: number; y1: number; w: number; h: number; cx: number; cy: number }

export interface WrittenPoint { x: number; y: number; w: number; ink: number; [key: string]: unknown }
export interface WrittenStroke { pts: WrittenPoint[]; [key: string]: unknown }

/** A written character: plain data, safe to keep, compare or send to a worker. */
export interface Glyph {
  /** Threads and flicks towards the next stroke are part of the stroke they leave from. */
  strokes: WrittenStroke[];
  options: Required<Pick<WriteOptions, 'tool'>> & WriteOptions;
  /** Ink bounds and ink-weighted centre, in the 256 box. */
  box: InkBox;
}

/** draw() honours the context's current transform, shadow and alpha, like fillText. */
export interface DrawOptions {
  /** Top-left of the character's square, in canvas pixels. */
  x?: number; y?: number;
  /** Side of the square in canvas pixels; the 256 box is scaled to fit. Default 256. */
  size?: number;
  /** 0..1: draw only the first part, for stroke-by-stroke animation. */
  frac?: number;
  color?: string;
  alpha?: number;
}

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface Loader {
  /** Strokes of one character, or null when the data has no such character. */
  load(ch: string): Promise<DataStroke[] | null>;
  /** Several characters at once (spaces give null), fetching each data chunk once. */
  loadMany(text: string): Promise<Array<DataStroke[] | null>>;
  has(ch: string): Promise<boolean>;
}

/** baseUrl: folder that holds d00.json … d63.json (default 'data/'). fetchChunk replaces fetch. */
export function createLoader(opts?: { baseUrl?: string; fetchChunk?: (i: number) => unknown }): Loader;
export function parseStrokes(entry: unknown): DataStroke[] | null;
/** Which data file (0..63) holds a character. */
export function chunkOf(ch: string): number;

export const DEFAULTS: Readonly<WriteOptions>;
/** Names and settings of the styles. */
export const STYLES: Record<StyleId, { name: string; note: string; [key: string]: unknown }>;
export function makeHand(seed: number, style?: StyleId): Hand;
export function write(strokes: DataStroke[], opts?: WriteOptions): Glyph;
export function measure(glyph: Pick<Glyph, 'strokes'>): InkBox;
export function draw(ctx: Ctx2D, glyph: Glyph, opts?: DrawOptions): void;
/** Load, write and paint in one call. Resolves to null when the character is not in the data. */
export function drawChar(ctx: Ctx2D, ch: string, opts?: WriteOptions & DrawOptions & { loader?: Loader }): Promise<Glyph | null>;
/** Where there is no DOM or OffscreenCanvas (Node), say how to make a scratch canvas. */
export function setCanvasFactory(fn: (w: number, h: number) => { width: number; height: number; getContext(type: '2d'): any }): void;

export function rng(seed: number): () => number;
export function gauss(r: () => number): number;
export function newSeed(): number;
