import { getDownloadURL, putFile, ref } from '@react-native-firebase/storage';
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
  const storage = getFirebaseStorage();
  const storageRef = ref(storage, storagePath);

  await putFile(storageRef, compressed.uri, {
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
