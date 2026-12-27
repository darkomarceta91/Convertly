declare module 'utif' {
  export interface TiffIfd {
    width: number;
    height: number;
    [key: string]: unknown;
  }

  export function decode(buffer: ArrayBuffer): TiffIfd[];
  export function decodeImage(buffer: ArrayBuffer, ifd: TiffIfd): void;
  export function toRGBA8(ifd: TiffIfd): Uint8Array;
  export function encodeImage(
    rgba: Uint8Array,
    width: number,
    height: number,
    metadata?: Record<string, unknown>
  ): ArrayBuffer;
}
