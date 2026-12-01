import { compressProfilePhoto, profilePhotoCrop, profilePhotoSize } from '@sozhiteli/api-client';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { launchImageLibraryAsync } from 'expo-image-picker';

export async function pickPhoto(square: boolean, onPrepare: () => void) {
  const selection = await launchImageLibraryAsync({ mediaTypes: ['images'] });
  const asset = selection.canceled ? undefined : selection.assets[0];
  if (!asset) return undefined;
  onPrepare();
  const context = ImageManipulator.manipulate(asset.uri);
  try {
    if (square) {
      context
        .crop(profilePhotoCrop(asset.width, asset.height))
        .resize({ width: profilePhotoSize, height: profilePhotoSize });
    } else if (Math.max(asset.width, asset.height) > 480) {
      context.resize(asset.width >= asset.height ? { width: 480 } : { height: 480 });
    }
    const image = await context.renderAsync();
    try {
      return await compressProfilePhoto(
        async (quality) =>
          (await image.saveAsync({ compress: quality, format: SaveFormat.JPEG, base64: true })).base64 ?? '',
      );
    } finally {
      image.release();
    }
  } finally {
    context.release();
  }
}
