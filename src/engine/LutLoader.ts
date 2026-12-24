export interface ParsedLut3D {
  title: string;
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  /** RGBA 8-bit data laid out in R fastest, then G, then B (WebGL2 TEXTURE_3D native order) */
  data: Uint8Array;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Generates an identity 2x2x2 3D LUT texture used when no .cube file is loaded.
 */
export function createIdentityLut3D(): ParsedLut3D {
  const size = 2;
  const data = new Uint8Array(size * size * size * 4);
  let i = 0;
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        data[i++] = Math.round((r / (size - 1)) * 255);
        data[i++] = Math.round((g / (size - 1)) * 255);
        data[i++] = Math.round((b / (size - 1)) * 255);
        data[i++] = 255;
      }
    }
  }
  return {
    title: "Identity",
    size,
    domainMin: [0, 0, 0],
    domainMax: [1, 1, 1],
    data,
  };
}

/**
 * Parses an Adobe/Iridas .cube 3D LUT text file.
 */
export function parseCubeLut(cubeText: string, fallbackTitle = "Custom LUT"): ParsedLut3D {
  const lines = cubeText.split(/\r?\n/);
  let title = fallbackTitle;
  let size = 0;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const values: number[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;

    if (line.startsWith("TITLE")) {
      const m = line.match(/TITLE\s+"?([^"]+)"?/i);
      if (m?.[1]) title = m[1].trim();
      continue;
    }

    if (line.startsWith("LUT_3D_SIZE")) {
      const parts = line.split(/\s+/);
      size = parseInt(parts[1] ?? "0", 10);
      continue;
    }

    if (line.startsWith("DOMAIN_MIN")) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      if (parts.length === 3 && parts.every(Number.isFinite)) {
        domainMin = [parts[0], parts[1], parts[2]];
      }
      continue;
    }

    if (line.startsWith("DOMAIN_MAX")) {
      const parts = line.split(/\s+/).slice(1).map(Number);
      if (parts.length === 3 && parts.every(Number.isFinite)) {
        domainMax = [parts[0], parts[1], parts[2]];
      }
      continue;
    }

    if (line.startsWith("LUT_1D_SIZE")) {
      throw new Error("Chỉ hỗ trợ file 3D LUT (.cube có LUT_3D_SIZE).");
    }

    const parts = line.split(/\s+/);
    if (parts.length >= 3) {
      const r = Number(parts[0]);
      const g = Number(parts[1]);
      const b = Number(parts[2]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        values.push(r, g, b);
      }
    }
  }

  if (size < 2 || size > 128) {
    throw new Error(`Kích thước LUT_3D_SIZE không hợp lệ: ${size}`);
  }

  const expectedCount = size * size * size * 3;
  if (values.length < expectedCount) {
    throw new Error(
      `File .cube bị thiếu dữ liệu (cần ${expectedCount / 3} dòng, tìm thấy ${Math.floor(values.length / 3)}).`
    );
  }

  const data = new Uint8Array(size * size * size * 4);
  const count = size * size * size;
  for (let i = 0; i < count; i++) {
    const src = i * 3;
    const dst = i * 4;
    data[dst + 0] = Math.round(clamp01(values[src + 0]) * 255);
    data[dst + 1] = Math.round(clamp01(values[src + 1]) * 255);
    data[dst + 2] = Math.round(clamp01(values[src + 2]) * 255);
    data[dst + 3] = 255;
  }

  return { title, size, domainMin, domainMax, data };
}
