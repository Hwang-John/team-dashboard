/** 올린 이미지를 작게 줄여 WebP로 바꾼다 (저장 용량·로딩 속도 때문). square=true면 가운데를 정사각형으로 자른다. */
export async function resizeImage(file: File, max: number, square: boolean): Promise<Blob> {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error('PNG, JPG, WEBP 이미지만 올릴 수 있어요.')
  if (file.size > 10 * 1024 * 1024) throw new Error('10MB 이하 이미지를 올려 주세요.')
  const bmp = await createImageBitmap(file)
  const side = Math.min(bmp.width, bmp.height)
  const sw = square ? side : bmp.width
  const sh = square ? side : bmp.height
  const sx = square ? (bmp.width - side) / 2 : 0
  const sy = square ? (bmp.height - side) / 2 : 0
  const scale = Math.min(1, max / Math.max(sw, sh))
  const w = Math.max(1, Math.round(sw * scale))
  const h = Math.max(1, Math.round(sh * scale))
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d')!.drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h)
  bmp.close()
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/webp', 0.9))
  if (!blob) throw new Error('이미지를 처리하지 못했어요. 다른 파일로 시도해 주세요.')
  return blob
}
