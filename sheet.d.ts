// Types for public/lib/sheet.js (章法: compose a whole piece of calligraphy).
import type { DataStroke, Glyph, Hand, WriteOptions } from './index.js';

export type FormatId = 'auto' | 'scroll' | 'square' | 'banner';
/** 幅式: 自然 条幅 斗方 横披; ratio is height divided by width. */
export const FORMATS: Record<FormatId, { name: string; ratio: number }>;

/** 纸墨: 宣纸墨书, 磁青泥金 (gold on indigo), 红笺墨书 (ink on gold-flecked red), 红笺泥金 (gold on red), 碑拓 (a stone rubbing), 硬黄写经 (ink on sutra yellow). */
export type PaperId = 'xuan' | 'indigo' | 'red' | 'redgold' | 'stele' | 'sutra';
export const PAPERS: Record<PaperId, { name: string; base: string; ink: number[][]; pen: string; rule: string; frame: string; seal: string; [key: string]: unknown }>;
/** Ink colour for a paper and tool; ink is 1 for a full brush, 0 for a dry one. */
export function inkOn(paper: PaperId, tool: 'brush' | 'pen', ink?: number): string;
/** The chip option for a paper and tool: how worn the strokes are, above 0 only for the brush on 碑拓. */
export function wearOn(paper: PaperId, tool: 'brush' | 'pen'): number;

/** One character to write. strokes is null when the data has no such character; stop ends a phrase. */
export interface SheetChar { c: string; strokes?: DataStroke[] | null; stop?: boolean }
/** Split text into characters; punctuation is left out but ends a phrase. Fill in strokes yourself. */
export function readText(text: string): SheetChar[];

export interface SheetItem {
  c: string; g: Glyph | null; size: number;
  /** The first and last height of the character. */
  y0: number; y1: number;
  /** The x of its ink-weighted centre. */
  ax?: number;
  /** Paint the 256 box scaled by sc with its corner at ox, oy (CSS pixels). */
  sc?: number; ox?: number; oy?: number;
  miss?: { x: number; y: number; s: number };
  [key: string]: unknown;
}
/** Plain geometry in CSS pixels. */
export interface Sheet {
  W: number; H: number; u: number; seed: number; paper: PaperId;
  /** 界格: the ruled area, the x of the lines between columns, and the width of the border around it. */
  grid: { x0: number; y0: number; x1: number; y1: number; lines: number[]; frame: number } | null;
  items: SheetItem[]; sign: SheetItem[]; links: unknown[]; seals: unknown[];
}

export function composeSheet(
  text: { chars: SheetChar[]; sign?: SheetChar[]; seal?: SheetChar[]; lead?: SheetChar[] },
  opts: {
    hand: Partial<Hand>; options?: WriteOptions; seed?: number; width?: number; format?: FormatId;
    /** Default 'xuan'. */
    paper?: PaperId;
    /** Rule the paper into columns, with a border (界格). Default false. */
    grid?: boolean;
    /** 0..1: contrast of size and weight, sway of the columns, space between characters. */
    vary?: number; sway?: number; space?: number;
  },
): Sheet;
/** A thread between two characters, painted just before the character it leads to. */
export interface ColumnThread { after: SheetItem; g: Glyph; sc: number; ox: number; oy: number }
/** Lines of calligraphy without paper: plain geometry, w by h around the ink, from 0,0. */
export interface Columns {
  w: number; h: number; size: number; items: SheetItem[]; links: ColumnThread[];
  /** How many characters each column holds, from the right; 0 is an empty line. */
  columns: number[];
}
/**
 * Write given lines, each a column, from right to left, with the rhythm of a whole piece but no
 * paper, signature or seals: for a page that is laid out elsewhere.
 */
export function composeColumns(
  /** Lines of characters; an empty line leaves half a column of air. */
  columns: SheetChar[][],
  opts: {
    hand: Partial<Hand>; options?: WriteOptions; seed?: number;
    /** Side of an ordinary character, as in draw(). Default 48. */
    size?: number;
    /** A line longer than this is folded into several columns. Default: never. */
    height?: number;
    vary?: number; sway?: number; space?: number;
    /** A result for the same characters and options at another height: returned as it is when the columns come out the same. */
    previous?: Columns;
  },
): Columns;
/** Paint the result of composeColumns. Like draw(), it honours the context's transform, shadow and alpha. */
export function drawColumns(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, piece: Columns, opts?: {
  /** Top-left corner, and canvas pixels to one unit of the piece. */
  x?: number; y?: number; scale?: number;
  /** One colour, or a colour for how much ink the brush holds: 1 full .. 0 nearly dry. */
  color?: string | ((ink: number) => string);
  /** CSS font family for characters the data lacks. */
  font?: string;
}): void;
/** Paint bare paper over w by h canvas pixels; px is canvas pixels per CSS pixel. */
export function paintPaper(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, w: number, h: number, seed?: number, px?: number, paper?: PaperId): void;
/** Paint only the paper and its ruling, before the first stroke. */
export function paintGround(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, sheet: Sheet, px: number): void;
/** Paint paper, characters and seals; px is canvas pixels per CSS pixel. */
export function paintSheet(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, sheet: Sheet, px: number): void;
