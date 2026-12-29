type Pixels = { data: Uint8ClampedArray; width: number; height: number };

export const modelEdge = 224;
const leastChartLike = -0.5;
const outputs = 512;

// MobileNet v1 at half width: [output channels, stride] for each depthwise and pointwise pair.
const pairs = [[32, 1], [64, 2], [64, 1], [128, 2], [128, 1], [256, 2], [256, 1], [256, 1], [256, 1], [256, 1], [256, 1], [512, 2], [512, 1]] as const;

type Layer = { weights: Int8Array; scales: Float32Array; biases: Float32Array };
type Grid = { values: Float32Array; edge: number; channels: number };

export type ChartModel = { first: Layer; pairs: { depth: Layer; point: Layer; stride: number }[]; head: Float32Array; headBias: number };

export function chartModel(file: ArrayBuffer): ChartModel {
  let at = 0;
  const floats = (count: number) => {
    const taken = new Float32Array(file.slice(at, at + count * 4));
    at += count * 4;
    return taken;
  };
  const layer = (channels: number, perChannel: number): Layer => {
    const scales = floats(channels);
    const biases = floats(channels);
    const weights = new Int8Array(file, at, channels * perChannel);
    at += channels * perChannel;
    return { weights, scales, biases };
  };
  const head = floats(outputs);
  const headBias = floats(1)[0]!;
  const first = layer(16, 27);
  let channels = 16;
  const read = pairs.map(([out, stride]) => {
    const depth = layer(channels, 9);
    const point = layer(out, channels);
    channels = out;
    return { depth, point, stride };
  });
  if (at !== file.byteLength) throw new Error("The chart model file has the wrong size");
  return { first, pairs: read, head, headBias };
}

const relu6 = (value: number) => (value < 0 ? 0 : value > 6 ? 6 : value);

function convolve(input: Grid, { weights, scales, biases }: Layer, stride: number, depthwise: boolean): Grid {
  const edge = Math.ceil(input.edge / stride);
  const before = stride === 1 ? 1 : 0;
  const channels = scales.length;
  const values = new Float32Array(edge * edge * channels);
  const from = depthwise ? 1 : input.channels;
  for (let y = 0; y < edge; y++) {
    for (let x = 0; x < edge; x++) {
      for (let channel = 0; channel < channels; channel++) {
        let sum = 0;
        for (let down = 0; down < 3; down++) {
          const row = y * stride + down - before;
          if (row < 0 || row >= input.edge) continue;
          for (let across = 0; across < 3; across++) {
            const column = x * stride + across - before;
            if (column < 0 || column >= input.edge) continue;
            const pixel = (row * input.edge + column) * input.channels + (depthwise ? channel : 0);
            const weight = (channel * 9 + down * 3 + across) * from;
            for (let i = 0; i < from; i++) sum += input.values[pixel + i]! * weights[weight + i]!;
          }
        }
        values[(y * edge + x) * channels + channel] = relu6(sum * scales[channel]! + biases[channel]!);
      }
    }
  }
  return { values, edge, channels };
}

function mix(input: Grid, { weights, scales, biases }: Layer): Grid {
  const channels = scales.length;
  const values = new Float32Array(input.edge * input.edge * channels);
  const from = input.channels;
  for (let pixel = 0; pixel < input.edge * input.edge; pixel++) {
    for (let channel = 0; channel < channels; channel++) {
      let sum = 0;
      for (let i = 0, at = pixel * from, weight = channel * from; i < from; i++) sum += input.values[at + i]! * weights[weight + i]!;
      values[pixel * channels + channel] = relu6(sum * scales[channel]! + biases[channel]!);
    }
  }
  return { values, edge: input.edge, channels };
}

export function features(model: ChartModel, { data }: Pixels): Float32Array {
  const values = new Float32Array(modelEdge * modelEdge * 3);
  for (let pixel = 0; pixel < modelEdge * modelEdge; pixel++) {
    for (let channel = 0; channel < 3; channel++) values[pixel * 3 + channel] = data[pixel * 4 + channel]! / 127.5 - 1;
  }
  let grid = convolve({ values, edge: modelEdge, channels: 3 }, model.first, 2, false);
  for (const { depth, point, stride } of model.pairs) grid = mix(convolve(grid, depth, stride, true), point);
  const means = new Float32Array(outputs);
  for (let i = 0; i < grid.values.length; i++) means[i % outputs]! += grid.values[i]! / (grid.edge * grid.edge);
  return means;
}

export function chartScore(model: ChartModel, pixels: Pixels): number {
  return features(model, pixels).reduce((sum, value, i) => sum + value * model.head[i]!, model.headBias);
}

export const looksUnlikeChart = (model: ChartModel, pixels: Pixels): boolean => chartScore(model, pixels) < leastChartLike;
