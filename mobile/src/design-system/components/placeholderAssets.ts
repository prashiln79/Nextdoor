import type { ImageSourcePropType } from 'react-native';

const R2_PUBLIC_BASE_URL = 'https://pub-fd4611c5a7d24acca9e5f592884828b6.r2.dev';

function r2Placeholder(key: string): ImageSourcePropType {
  return { uri: `${R2_PUBLIC_BASE_URL}/${key}` };
}

export const PLACEHOLDER_COVER_ASSETS: Record<string, ImageSourcePropType> = {
  'placeholders/event-festivals.jpg': r2Placeholder('placeholders/event-festivals.jpg'),
  'placeholders/event-music.jpg': r2Placeholder('placeholders/event-music.jpg'),
  'placeholders/event-community.jpg': r2Placeholder('placeholders/event-community.jpg'),
  'placeholders/fave-food.jpg': r2Placeholder('placeholders/fave-food.jpg'),
  'placeholders/fave-hotels.jpg': r2Placeholder('placeholders/fave-hotels.jpg'),
  'placeholders/fave-shops.jpg': r2Placeholder('placeholders/fave-shops.jpg'),
  'placeholders/fave-electricians.jpg': r2Placeholder('placeholders/fave-electricians.jpg'),
  'placeholders/fave-plumbers.jpg': r2Placeholder('placeholders/fave-plumbers.jpg'),
  'placeholders/fave-mechanics.jpg': r2Placeholder('placeholders/fave-mechanics.jpg'),
  'placeholders/fave-healthcare.jpg': r2Placeholder('placeholders/fave-healthcare.jpg'),
  'placeholders/fave-travel.jpg': r2Placeholder('placeholders/fave-travel.jpg'),
  'placeholders/fave-professionals.jpg': r2Placeholder('placeholders/fave-professionals.jpg'),
  'placeholders/fave-services.jpg': r2Placeholder('placeholders/fave-services.jpg'),
  'placeholders/fave-goa-places.jpg': r2Placeholder('placeholders/fave-goa-places.jpg'),
  'placeholders/fave-parks-zoos.jpg': r2Placeholder('placeholders/fave-parks-zoos.jpg'),
  'placeholders/fave-heritage.jpg': r2Placeholder('placeholders/fave-heritage.jpg'),
  'placeholders/fave-museums.jpg': r2Placeholder('placeholders/fave-museums.jpg'),
  'placeholders/fave-public-services.jpg': r2Placeholder('placeholders/fave-public-services.jpg'),
};
