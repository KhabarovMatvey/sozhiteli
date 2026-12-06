import { compressProfilePhoto, unreadablePhotoMessage } from '@sozhiteli/api-client';

export async function prepareRoomPhoto(file: File) {
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 480 / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    drawPhoto(canvas, image, { originX: 0, originY: 0, width: image.width, height: image.height });
    return await encodePhoto(canvas);
  } finally {
    image.close();
  }
}

export function drawPhoto(
  canvas: HTMLCanvasElement,
  image: ImageBitmap,
  { originX, originY, width, height }: { originX: number; originY: number; width: number; height: number },
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error(unreadablePhotoMessage);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(image, originX, originY, width, height, 0, 0, canvas.width, canvas.height);
}

export function encodePhoto(canvas: HTMLCanvasElement) {
  return compressProfilePhoto((quality) => canvas.toDataURL('image/jpeg', quality).split(',')[1] ?? '');
}
