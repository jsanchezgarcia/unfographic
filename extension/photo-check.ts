type Pixels = { data: Uint8ClampedArray; width: number; height: number };

const tile = 16;
const hardEdge = 45;
const edgesNeeded = 28;
const flatNeeded = 60;
const fewestTextTiles = 0.035;

// Small print leaves tiles that mix hard edges with a perfectly even ground. Photos have the edges or the ground, rarely both.
// Expects an image about 512 pixels on its long side.
export function textTiles({ data, width, height }: Pixels): number {
  const light = new Float32Array(width * height);
  for (let i = 0; i < light.length; i++) light[i] = 0.3 * data[i * 4]! + 0.59 * data[i * 4 + 1]! + 0.11 * data[i * 4 + 2]!;
  let tiles = 0;
  let withText = 0;
  for (let top = 0; top + tile < height; top += tile) {
    for (let left = 0; left + tile < width; left += tile) {
      let edges = 0;
      let flat = 0;
      for (let y = top; y < top + tile; y++) {
        for (let x = left; x < left + tile; x++) {
          const at = y * width + x;
          const step = Math.max(Math.abs(light[at]! - light[at + 1]!), Math.abs(light[at]! - light[at + width]!));
          if (step > hardEdge) edges++;
          else if (step <= 1) flat++;
        }
      }
      tiles++;
      if (edges >= edgesNeeded && flat >= flatNeeded) withText++;
    }
  }
  return tiles ? withText / tiles : 1;
}

export const looksLikePhoto = (pixels: Pixels): boolean => textTiles(pixels) < fewestTextTiles;
