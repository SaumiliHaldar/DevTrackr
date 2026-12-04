const toDataUrl = (blob: Blob) => new Promise<string>((res, rej) => {
  const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = rej; r.readAsDataURL(blob);
});

/** SVG -> PNG with no library. An SVG drawn as an image can't fetch anything, so the avatar is inlined first;
 * that also keeps the canvas untainted (img.clerk.com sends CORS headers). */
export async function cardToPng(svg: SVGSVGElement): Promise<Blob> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const { width: W, height: H } = svg.viewBox.baseVal;
  clone.setAttribute('width', String(W));
  clone.setAttribute('height', String(H));
  const image = clone.querySelector('image');
  const href = image?.getAttribute('href');
  if (image && href && !href.startsWith('data:')) {
    image.setAttribute('href', await toDataUrl(await (await fetch(href)).blob()));
  }
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    canvas.getContext('2d')!.drawImage(img, 0, 0);
    return await new Promise<Blob>((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error('PNG export failed'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const canShareFiles = () =>
  typeof navigator.canShare === 'function' &&
  navigator.canShare({ files: [new File([''], 'x.png', { type: 'image/png' })] });

export const canCopyImage = () => typeof ClipboardItem !== 'undefined' && !!navigator.clipboard?.write;
