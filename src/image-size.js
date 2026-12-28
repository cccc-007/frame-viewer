// The browser and encoder use the same dimensions, after EXIF orientation.
export function customSize(source, { width, height, format }) {
  if (width === undefined && height === undefined) return null
  if (width === undefined) width = Math.max(1, Math.round(source.width * height / source.height))
  if (height === undefined) height = Math.max(1, Math.round(source.height * width / source.width))
  if (![width, height].every(n => Number.isInteger(n) && n >= 1 && n <= 20000)) {
    throw new Error('输出宽高必须是 1–20000 的整数')
  }
  if (width * height > 100_000_000) throw new Error('输出尺寸不能超过 1 亿像素')
  if ((format === 'original' ? source.format : format) === 'webp' && Math.max(width, height) > 16383) {
    throw new Error('WebP 输出宽高不能超过 16383 像素')
  }
  return { width, height }
}
