/**
 * Clientseitige Bildoptimierung (FR-504, NFR-05):
 * - Entfernt durch Canvas-Re-Encoding automatisch alle EXIF-/GPS-Metadaten
 * - Erzeugt Vorschau (320 px, < 80 KB) und Detail (1024 px) als WebP/JPEG
 */
async function resizeToDataUrl(img: HTMLImageElement, maxWidth: number, quality: number): Promise<string> {
  const scale = Math.min(1, maxWidth / img.width);
  const w = Math.max(1, Math.round(img.width * scale));
  const h = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas-Kontext nicht verfügbar.');
  ctx.drawImage(img, 0, 0, w, h);
  const webp = canvas.toDataURL('image/webp', quality);
  if (webp.startsWith('data:image/webp')) return webp;
  return canvas.toDataURL('image/jpeg', quality);
}

export async function optimizeImageFile(file: Blob): Promise<{ thumbDataUrl: string; detailDataUrl: string }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Bild konnte nicht geladen werden.'));
      el.src = objectUrl;
    });
    const thumbDataUrl = await resizeToDataUrl(img, 320, 0.72);
    const detailDataUrl = await resizeToDataUrl(img, 1024, 0.82);
    return { thumbDataUrl, detailDataUrl };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function optimizeSquareIcon(file: Blob, size = 64): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Bild konnte nicht geladen werden.'));
      el.src = objectUrl;
    });
    const minSide = Math.min(img.width, img.height);
    const sx = Math.floor((img.width - minSide) / 2);
    const sy = Math.floor((img.height - minSide) / 2);
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas-Kontext nicht verfügbar.');
    ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
    const webp = canvas.toDataURL('image/webp', 0.75);
    return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.75);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
