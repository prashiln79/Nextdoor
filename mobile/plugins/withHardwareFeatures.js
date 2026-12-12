const { withAndroidManifest } = require('@expo/config-plugins');

/**
 * Marks non-essential Android hardware features as optional (android:required="false")
 * so tablets, Chromebooks, and non-GPS devices are not excluded on Google Play.
 */
module.exports = function withHardwareFeatures(config) {
  return withAndroidManifest(config, (config) => {
    const androidManifest = config.modResults;
    if (!androidManifest.manifest['uses-feature']) {
      androidManifest.manifest['uses-feature'] = [];
    }

    const optionalFeatures = [
      'android.hardware.screen.portrait',
      'android.hardware.wifi',
      'android.hardware.camera',
      'android.hardware.camera.autofocus',
      'android.hardware.location',
      'android.hardware.location.gps',
      'android.hardware.location.network',
    ];

    for (const featureName of optionalFeatures) {
      const existing = androidManifest.manifest['uses-feature'].find(
        (item) => item.$ && item.$['android:name'] === featureName
      );
      if (existing) {
        existing.$['android:required'] = 'false';
      } else {
        androidManifest.manifest['uses-feature'].push({
          $: {
            'android:name': featureName,
            'android:required': 'false',
          },
        });
      }
    }

    return config;
  });
};
