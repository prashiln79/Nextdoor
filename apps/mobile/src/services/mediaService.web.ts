import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { CONTENT_LIMITS } from '@goa-connect/shared';
import { getFirebaseStorage } from '../config/firebase';
import {
  compressImageForUpload,
  pickMultipleImagesFromLibrary,
  pickSingleImageFromLibrary,
  type PickedImageAsset,
} from './mediaPickerHelpers';

export {
  compressImageForUpload,
  pickMultipleImagesFromLibrary,
  pickSingleImageFromLibrary,
  type PickedImageAsset,
};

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
    width: Math.round(compressed.width),
    height: Math.round(compressed.height),
  };
}
