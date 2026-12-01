const maxBase64Length = 61_440;
export const profilePhotoSize = 384;
export const unreadablePhotoMessage = 'Не удалось подготовить фото. Выберите другой снимок.';

export function profilePhotoUri(jpeg: string) {
  return `data:image/jpeg;base64,${jpeg}`;
}

export function profilePhotoCrop(width: number, height: number) {
  const side = Math.min(width, height);
  return {
    originX: Math.floor((width - side) / 2),
    originY: Math.floor((height - side) / 2),
    width: side,
    height: side,
  };
}

export async function compressProfilePhoto(encode: (quality: number) => string | Promise<string>) {
  for (const quality of [0.86, 0.68, 0.48, 0.3]) {
    const jpeg = await encode(quality);
    if (jpeg.length > 0 && jpeg.length <= maxBase64Length) return jpeg;
  }
  throw new Error(unreadablePhotoMessage);
}
