import { compressProfilePhoto, profilePhotoCrop, profilePhotoSize } from '@sozhiteli/api-client';
import { ImageManipulator, SaveFormat, type ImageManipulatorContext } from 'expo-image-manipulator';
import { launchImageLibraryAsync } from 'expo-image-picker';

export async function pickPhoto() {
  const selection = await launchImageLibraryAsync({ mediaTypes: ['images'] });
  return selection.canceled ? undefined : selection.assets[0];
}

export async function loadProfilePhoto(uri: string) {
  const context = ImageManipulator.manipulate(uri);
  try {
    const original = await context.renderAsync();
    try {
      if (Math.max(original.width, original.height) <= 2048) {
        return await original.saveAsync({ format: SaveFormat.PNG });
      }
      context.resize(original.width >= original.height ? { width: 2048 } : { height: 2048 });
      const resized = await context.renderAsync();
      try {
        return await resized.saveAsync({ format: SaveFormat.PNG });
      } finally {
        resized.release();
      }
    } finally {
      original.release();
    }
  } finally {
    context.release();
  }
}

export async function prepareProfilePhoto(uri: string, crop: ReturnType<typeof profilePhotoCrop>) {
  const context = ImageManipulator.manipulate(uri);
  try {
    context.crop(crop).resize({ width: profilePhotoSize, height: profilePhotoSize });
    return await encodePhoto(context);
  } finally {
    context.release();
  }
}

export async function pickRoomPhoto(onPrepare: () => void) {
  const asset = await pickPhoto();
  if (!asset) return undefined;
  onPrepare();
  const context = ImageManipulator.manipulate(asset.uri);
  try {
    if (Math.max(asset.width, asset.height) > 480) {
      context.resize(asset.width >= asset.height ? { width: 480 } : { height: 480 });
    }
    return await encodePhoto(context);
  } finally {
    context.release();
  }
}

async function encodePhoto(context: ImageManipulatorContext) {
  const image = await context.renderAsync();
  try {
    return await compressProfilePhoto(
      async (quality) =>
        (await image.saveAsync({ compress: quality, format: SaveFormat.JPEG, base64: true })).base64 ?? '',
    );
  } finally {
    image.release();
  }
}
