import { teamBadgeImage } from './bracketAppearance';
import { safePhoto } from './teamRoster';

export const TEAM_IMAGE_TYPES = 'image/png,image/jpeg,image/webp';

function imageData(canvas: HTMLCanvasElement, quality: number) {
  const webp = canvas.toDataURL('image/webp', quality);
  return webp.startsWith('data:image/webp;') ? webp : canvas.toDataURL('image/jpeg', quality);
}

/** Draw `source` at `size`, halving in steps first: one big downscale in a canvas looks soft and jagged. */
function sharpResize(source: CanvasImageSource & { width: number; height: number }, width: number, height: number) {
  let current: CanvasImageSource = source, w = source.width, h = source.height;
  while (w / 2 >= width && h / 2 >= height) {
    const step = document.createElement('canvas');
    step.width = w = Math.round(w / 2); step.height = h = Math.round(h / 2);
    const ctx = step.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(current, 0, 0, w, h);
    current = step;
  }
  return { current, w, h };
}

/**
 * A team logo: the whole picture, fitted edge to edge on a square (transparent where it is not square), kept
 * sharp at up to 512 px. The crests show it filling the circle, so nothing extra is shrunk in here.
 */
export async function prepareTeamImage(file: File) {
  if (!TEAM_IMAGE_TYPES.split(',').includes(file.type)) throw new Error('Choose a PNG, JPEG or WebP image.');
  if (file.size > 15 * 1024 * 1024) throw new Error('Choose an image under 15 MB.');
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('This image could not be opened.'); });
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser could not prepare the team image.');
    const largest = Math.max(bitmap.width, bitmap.height);
    for (const [target, quality] of [[512, .92], [512, .85], [448, .85], [384, .85], [384, .75], [320, .75], [256, .7]]) {
      // Never blow a small logo up past its own size: that only adds blur.
      const size = Math.min(target, largest);
      canvas.width = canvas.height = size;
      const scale = size / largest;
      const width = Math.round(bitmap.width * scale), height = Math.round(bitmap.height * scale);
      const { current, w, h } = sharpResize(bitmap, width, height);
      context.clearRect(0, 0, size, size);
      context.imageSmoothingQuality = 'high';
      context.drawImage(current, 0, 0, w, h, (size - width) / 2, (size - height) / 2, width, height);
      const image = teamBadgeImage(imageData(canvas, quality));
      if (image) return image;
    }
    throw new Error('This image could not be reduced to a team badge. Choose a smaller image.');
  } finally {
    bitmap.close();
  }
}

/** Player photos: centre-cropped to a square and shrunk until they fit inline in the public roster. */
export async function preparePlayerPhoto(file: File) {
  if (!TEAM_IMAGE_TYPES.split(',').includes(file.type)) throw new Error('Choose a PNG, JPEG or WebP photo.');
  if (file.size > 15 * 1024 * 1024) throw new Error('Choose a photo under 15 MB.');
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('This photo could not be opened.'); });
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser could not prepare the photo.');
    const side = Math.min(bitmap.width, bitmap.height);
    // Faces sit in the upper part of most portraits, so a tall picture is cropped from near the top.
    const sx = (bitmap.width - side) / 2, sy = bitmap.height > bitmap.width ? (bitmap.height - side) * .2 : 0;
    for (const [size, quality] of [[112, .8], [96, .72], [80, .66], [64, .6], [52, .55]]) {
      canvas.width = canvas.height = size;
      context.imageSmoothingQuality = 'high';
      context.drawImage(bitmap, sx, sy, side, side, 0, 0, size, size);
      const image = safePhoto(imageData(canvas, quality));
      if (image) return image;
    }
    throw new Error('This photo could not be made small enough. Choose another one.');
  } finally {
    bitmap.close();
  }
}

/**
 * The optional team picture for the champion screen: centre-cropped to 16:10 and shrunk until it fits the
 * same inline cap as a logo (about 36 KB), so it travels on the bracket document without Storage.
 */
export async function prepareTeamPhoto(file: File) {
  if (!TEAM_IMAGE_TYPES.split(',').includes(file.type)) throw new Error('Choose a PNG, JPEG or WebP picture.');
  if (file.size > 15 * 1024 * 1024) throw new Error('Choose a picture under 15 MB.');
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('This picture could not be opened.'); });
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This browser could not prepare the picture.');
    const ratio = 16 / 10;
    const sw = Math.min(bitmap.width, bitmap.height * ratio), sh = sw / ratio;
    const sx = (bitmap.width - sw) / 2, sy = (bitmap.height - sh) * .35;
    for (const [width, quality] of [[880, .8], [800, .74], [720, .7], [640, .66], [560, .6], [480, .55], [400, .5]]) {
      const w = Math.min(width, Math.round(sw)), h = Math.round(w / ratio);
      const crop = document.createElement('canvas');
      crop.width = Math.round(sw); crop.height = Math.round(sh);
      crop.getContext('2d')!.drawImage(bitmap, sx, sy, sw, sh, 0, 0, crop.width, crop.height);
      const { current, w: cw, h: ch } = sharpResize(crop, w, h);
      canvas.width = w; canvas.height = h;
      context.imageSmoothingQuality = 'high';
      context.drawImage(current, 0, 0, cw, ch, 0, 0, w, h);
      const image = teamBadgeImage(imageData(canvas, quality));
      if (image) return image;
    }
    throw new Error('This picture could not be made small enough. Choose another one.');
  } finally {
    bitmap.close();
  }
}

/**
 * A Hall of champions team picture: centre-cropped to 16:9 (a little above centre, where faces are) and kept
 * sharp enough to fill the 3D frame, shrunk until the data URL fits `maxChars`.
 */
export async function prepareHallPhoto(file: File, maxChars: number) {
  if (!TEAM_IMAGE_TYPES.split(',').includes(file.type)) throw new Error('Choose a PNG, JPEG or WebP picture.');
  if (file.size > 25 * 1024 * 1024) throw new Error('Choose a picture under 25 MB.');
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error('This picture could not be opened.'); });
  try {
    const ratio = 16 / 9;
    const sw = Math.min(bitmap.width, bitmap.height * ratio), sh = sw / ratio;
    const sx = (bitmap.width - sw) / 2, sy = (bitmap.height - sh) * .35;
    const crop = document.createElement('canvas');
    crop.width = Math.round(sw); crop.height = Math.round(sh);
    crop.getContext('2d')!.drawImage(bitmap, sx, sy, sw, sh, 0, 0, crop.width, crop.height);
    for (const [width, quality] of [[1600, .82], [1440, .78], [1280, .76], [1120, .72], [960, .7], [800, .66], [640, .6]]) {
      const w = Math.min(width, crop.width), h = Math.round(w / ratio);
      const { current, w: cw, h: ch } = sharpResize(crop, w, h);
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const context = canvas.getContext('2d')!;
      context.imageSmoothingQuality = 'high';
      context.drawImage(current, 0, 0, cw, ch, 0, 0, w, h);
      const image = imageData(canvas, quality);
      if (image.length <= maxChars) return image;
    }
    throw new Error('This picture could not be made small enough. Choose another one.');
  } finally {
    bitmap.close();
  }
}
