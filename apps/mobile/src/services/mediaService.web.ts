import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { CONTENT_LIMITS } from '@goa-connect/shared';
import { getFirebaseStorage } from '../config/firebase';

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
    width: asset.width,
    height: asset.height,
  };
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

export async function uploadCompressedImage(
  localUri: string,
  storagePath: string,
  maxWidth = 1024
): Promise<{ storagePath: string; url: string; width: number; height: number }> {
  const compressed = await compressImageForUpload(localUri, maxWidth, 0.8);
  const response = await fetch(compressed.uri);
  const blob = await response.blob();

  const storage = getFirebaseStorage();
  const storageRef = ref(storage as never, storagePath);

  await uploadBytes(storageRef, blob, {
    contentType: 'image/jpeg',
    customMetadata: {
      maxAllowedBytes: String(CONTENT_LIMITS.IMAGE_MAX_BYTES),
    },
  });

  const url = await getDownloadURL(storageRef);
  return {
    storagePath,
    url,
    width: compressed.width,
    height: compressed.height,
  };
}
