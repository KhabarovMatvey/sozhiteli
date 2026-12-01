import {
  compressProfilePhoto,
  profilePhotoCrop,
  profilePhotoSize,
  unreadablePhotoMessage,
} from '@sozhiteli/api-client';

export async function preparePhoto(file: File, square: boolean) {
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const crop = square
      ? profilePhotoCrop(image.width, image.height)
      : {
          originX: 0,
          originY: 0,
          width: image.width,
          height: image.height,
        };
    const scale = Math.min(1, (square ? profilePhotoSize : 480) / Math.max(crop.width, crop.height));
    canvas.width = Math.max(1, Math.round(crop.width * scale));
    canvas.height = Math.max(1, Math.round(crop.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error(unreadablePhotoMessage);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(
      image,
      crop.originX,
      crop.originY,
      crop.width,
      crop.height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    return await compressProfilePhoto(
      (quality) => canvas.toDataURL('image/jpeg', quality).split(',')[1] ?? '',
    );
  } finally {
    image.close();
  }
}
