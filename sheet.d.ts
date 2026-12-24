// Types for public/lib/sheet.js (章法: compose a whole piece of calligraphy).
import type { DataStroke, Glyph, Hand, WriteOptions } from './index.js';

export type FormatId = 'auto' | 'scroll' | 'square' | 'banner';
/** 幅式: 自然 条幅 斗方 横披; ratio is height divided by width. */
export const FORMATS: Record<FormatId, { name: string; ratio: number }>;

/** One character to write. strokes is null when the data has no such character; stop ends a phrase. */
export interface SheetChar { c: string; strokes?: DataStroke[] | null; stop?: boolean }
/** Split text into characters; punctuation is left out but ends a phrase. Fill in strokes yourself. */
export function readText(text: string): SheetChar[];

export interface SheetItem {
  c: string; g: Glyph | null; size: number;
  /** Paint the 256 box scaled by sc with its corner at ox, oy (CSS pixels). */
  sc?: number; ox?: number; oy?: number;
  miss?: { x: number; y: number; s: number };
  [key: string]: unknown;
}
/** Plain geometry in CSS pixels. */
export interface Sheet { W: number; H: number; u: number; seed: number; items: SheetItem[]; sign: SheetItem[]; links: unknown[]; seals: unknown[] }

export function composeSheet(
  text: { chars: SheetChar[]; sign?: SheetChar[]; seal?: SheetChar[]; lead?: SheetChar[] },
  opts: {
    hand: Partial<Hand>; options?: WriteOptions; seed?: number; width?: number; format?: FormatId;
    /** 0..1: contrast of size and weight, sway of the columns, space between characters. */
    vary?: number; sway?: number; space?: number;
  },
): Sheet;
/** Paint paper, characters and seals; px is canvas pixels per CSS pixel. */
export function paintSheet(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, sheet: Sheet, px: number): void;
