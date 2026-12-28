import fs from "node:fs/promises";
import sharp from "sharp";
import { customSize } from "../src/image-size.js";
sharp.cache({ memory: 96, files: 0, items: 64 });
sharp.concurrency(2);
const input = { limitInputPixels: 100_000_000, failOn: "error" };

export function normalizeOptions(raw = {}) {
  const quality = Number(raw.quality ?? 80);
  const maxEdge = Number(raw.maxEdge ?? 0);
  if (!Number.isInteger(quality) || quality < 1 || quality > 100) throw new Error("质量必须为 1–100");
  if (!Number.isInteger(maxEdge) || maxEdge < 0 || maxEdge > 20000) throw new Error("最长边必须为 0–20000 像素");
  const format = raw.format ?? "original";
  if (!["original", "png", "jpeg", "webp", "avif"].includes(format)) throw new Error("不支持此输出格式");
  const { width, height, fit = "contain" } = raw;
  if (![width, height].every(n => n === undefined || (Number.isInteger(n) && n >= 1 && n <= 20000))) {
    throw new Error("自定义宽高必须是 1–20000 的整数");
  }
  if (maxEdge && (width || height)) throw new Error("最长边与自定义尺寸不能同时设置");
  if (!["contain", "cover", "fill"].includes(fit)) throw new Error("不支持此尺寸适配方式");
  if (width && height) customSize({}, { width, height, format });
  return { quality, maxEdge, format, width, height, fit, keepSmaller: raw.keepSmaller !== false };
}

// Some libvips versions report only the first APNG frame. The animation
// control chunk must precede the first IDAT. Skip payloads without decoding.
async function animatedPng(file) {
  const stream = await fs.open(file, "r");
  const header = Buffer.alloc(8);
  try {
    let position = 8;
    while ((await stream.read(header, 0, 8, position)).bytesRead === 8) {
      const type = header.toString("latin1", 4);
      if (type === "acTL") return true;
      if (type === "IDAT" || type === "IEND") break;
      position += header.readUInt32BE(0) + 12;
    }
    return false;
  } finally {
    await stream.close();
  }
}

export async function inspect(file) {
  const meta = await sharp(file, input).metadata();
  if (meta.pages > 1 || (meta.format === "png" && await animatedPng(file))) {
    throw new Error("暂不支持动画图片，避免丢失动画帧");
  }
  const format = meta.format === "heif" ? "avif" : meta.format;
  if (!["png", "jpeg", "webp", "avif"].includes(format)) throw new Error("仅支持 PNG、JPG、WebP、AVIF 静态图片");
  const rotated = [5, 6, 7, 8].includes(meta.orientation ?? 1);
  return { format, width: rotated ? meta.height : meta.width, height: rotated ? meta.width : meta.height, size: (await fs.stat(file)).size };
}

export async function preview(file, size = 1800) {
  // Comparison previews must not introduce another layer of lossy compression.
  return sharp(file, input).rotate().resize(size, size, { fit: "inside", withoutEnlargement: true }).webp({ lossless: true, effort: 4 }).toBuffer();
}

export async function compress(file, output, raw) {
  const opts = normalizeOptions(raw);
  const info = await inspect(file);
  const format = opts.format === "original" ? info.format : opts.format;
  let pipe = sharp(file, input).rotate();
  const size = customSize(info, opts);
  if (size) {
    pipe = pipe.resize({
      ...size,
      fit: opts.width && opts.height ? opts.fit : "fill",
      position: "centre",
      background: format === "jpeg" ? "#ffffff" : { r: 0, g: 0, b: 0, alpha: 0 }
    });
  } else if (opts.maxEdge) {
    pipe = pipe.resize(opts.maxEdge, opts.maxEdge, { fit: "inside", withoutEnlargement: true });
  }
  // Some images are smaller in full colour than as a quantized palette.
  const losslessPng = format === "png" && opts.quality < 100 ? pipe.clone().png({ compressionLevel: 9, adaptiveFiltering: true, palette: false }) : null;
  if (format === "png") pipe = pipe.png(opts.quality === 100 ? { compressionLevel: 9, adaptiveFiltering: true } : { compressionLevel: 9, palette: true, quality: opts.quality, effort: 10, dither: 1 });
  if (format === "jpeg") pipe = pipe.flatten({ background: "#ffffff" }).jpeg({ quality: opts.quality, mozjpeg: true });
  if (format === "webp") pipe = pipe.webp({ quality: opts.quality, effort: 5 });
  if (format === "avif") pipe = pipe.avif({ quality: opts.quality, effort: 4 });
  let { data, info: result } = await pipe.toBuffer({ resolveWithObject: true });
  if (losslessPng) {
    const lossless = await losslessPng.toBuffer({ resolveWithObject: true });
    if (lossless.data.length < data.length) {
      data = lossless.data;
      result = lossless.info;
    }
  }
  let retained = false;
  if (opts.keepSmaller && format === info.format && result.width === info.width && result.height === info.height && data.length >= info.size) {
    data = await fs.readFile(file);
    retained = true;
    result = { ...result, width: info.width, height: info.height };
  }
  await fs.writeFile(output, data, { flag: "wx" });
  return { format, size: data.length, saved: info.size - data.length, retained, width: result.width, height: result.height };
}
