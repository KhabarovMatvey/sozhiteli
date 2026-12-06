const maxBase64Length = 61_440;
export const profilePhotoSize = 384;
export const unreadablePhotoMessage = 'Не удалось подготовить фото. Выберите другой снимок.';

export function profilePhotoUri(jpeg: string) {
  return `data:image/jpeg;base64,${jpeg}`;
}

export const maxProfilePhotoZoom = 3;
export const centeredProfilePhoto = { x: 0.5, y: 0.5, zoom: 1 };
export type ProfilePhotoFraming = typeof centeredProfilePhoto;

export function frameProfilePhoto(width: number, height: number, framing: ProfilePhotoFraming) {
  const zoom = Math.max(1, Math.min(maxProfilePhotoZoom, framing.zoom));
  const halfSide = Math.min(width, height) / zoom / 2;
  const clampCenter = (center: number, size: number) =>
    Math.min(1 - halfSide / size, Math.max(halfSide / size, center));
  return { zoom, x: clampCenter(framing.x, width), y: clampCenter(framing.y, height) };
}

export function profilePhotoCrop(width: number, height: number, framing: ProfilePhotoFraming) {
  const { x, y, zoom } = frameProfilePhoto(width, height, framing);
  const side = Math.max(1, Math.floor(Math.min(width, height) / zoom));
  return {
    originX: Math.max(0, Math.min(width - side, Math.floor(x * width - side / 2))),
    originY: Math.max(0, Math.min(height - side, Math.floor(y * height - side / 2))),
    width: side,
    height: side,
  };
}

export function moveProfilePhoto(
  width: number,
  height: number,
  framing: ProfilePhotoFraming,
  dx: number,
  dy: number,
) {
  const side = Math.min(width, height) / framing.zoom;
  return frameProfilePhoto(width, height, {
    ...framing,
    x: framing.x - (dx * side) / width,
    y: framing.y - (dy * side) / height,
  });
}

export async function compressProfilePhoto(encode: (quality: number) => string | Promise<string>) {
  for (const quality of [0.86, 0.68, 0.48, 0.3]) {
    const jpeg = await encode(quality);
    if (jpeg.length > 0 && jpeg.length <= maxBase64Length) return jpeg;
  }
  throw new Error(unreadablePhotoMessage);
}
