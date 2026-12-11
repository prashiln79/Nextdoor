import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

export interface PickedImageAsset {
  uri: string;
  width: number;
  height: number;
}

export async function pickSingleImageFromLibrary(): Promise<PickedImageAsset | null> {
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: false,
    quality: 0.9,
  });

  if (result.canceled || !result.assets[0]) {
    return null;
  }
  const asset = result.assets[0];
  return {
    uri: asset.uri,
    width: Math.round(asset.width),
    height: Math.round(asset.height),
  };
}

export async function pickMultipleImagesFromLibrary(
  selectionLimit = 10
): Promise<PickedImageAsset[]> {
  if (selectionLimit <= 0) return [];

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: selectionLimit > 1,
    selectionLimit,
    orderedSelection: true,
    quality: 0.9,
  });

  if (result.canceled || !result.assets?.length) {
    return [];
  }

  return result.assets.slice(0, selectionLimit).map((asset) => ({
    uri: asset.uri,
    width: Math.round(asset.width),
    height: Math.round(asset.height),
  }));
}

export async function compressImageForUpload(
  localUri: string,
  maxWidth = 1280,
  compress = 0.78
): Promise<ImageManipulator.ImageResult> {
  return ImageManipulator.manipulateAsync(
    localUri,
    [{ resize: { width: maxWidth } }],
    {
      compress,
      format: ImageManipulator.SaveFormat.JPEG,
    }
  );
}
