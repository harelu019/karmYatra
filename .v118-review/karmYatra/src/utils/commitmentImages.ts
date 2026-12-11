export interface CommitmentImage { id: string; src: string; alt: string }
export const MAX_COMMITMENT_IMAGES = 3;
export const MAX_IMAGE_DATA_LENGTH = 84 * 1024;
const MAX_IMAGE_BYTES = 60 * 1024;
const IMAGE_DATA = /^data:image\/(?:webp|jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/;

export function normalizeCommitmentImages(value: unknown): CommitmentImage[] {
  if (!Array.isArray(value)) return [];
  const ids = new Set<string>();
  return value.filter((image): image is CommitmentImage => {
    if (!image || typeof image !== 'object' || typeof image.id !== 'string' || !image.id || image.id.length > 100 || ids.has(image.id) ||
        typeof image.src !== 'string' || image.src.length > MAX_IMAGE_DATA_LENGTH || !IMAGE_DATA.test(image.src) ||
        typeof image.alt !== 'string' || image.alt.length > 120) return false;
    ids.add(image.id); return true;
  }).slice(0, MAX_COMMITMENT_IMAGES);
}
export function validateCommitmentImages(images: CommitmentImage[]): CommitmentImage[] {
  if (!Array.isArray(images) || images.length > MAX_COMMITMENT_IMAGES || normalizeCommitmentImages(images).length !== images.length) {
    throw new Error('Choose up to 3 valid, compressed images.');
  }
  return images;
}

/** Small portable attachments work with cloud sync, device storage and existing backups. */
export async function prepareCommitmentImage(file: File): Promise<CommitmentImage> {
  if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type)) throw new Error('Choose a JPG, PNG, WebP or AVIF image.');
  if (file.size > 15 * 1024 * 1024) throw new Error('Each original image must be smaller than 15 MB.');
  const url = URL.createObjectURL(file);
  const image = new Image();
  try {
    await new Promise<void>((resolve, reject) => { image.onload = () => resolve(); image.onerror = () => reject(new Error('This image could not be opened. Try another file.')); image.src = url; });
    if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 40_000_000) throw new Error('Choose an image smaller than 40 megapixels.');
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Image processing is unavailable in this browser.');
    for (const edge of [1280, 1024, 800, 640, 480, 320]) {
      const scale = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight));
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.78));
      if (blob && blob.size <= MAX_IMAGE_BYTES) {
        const src = await new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(new Error('Could not read the processed image.')); reader.readAsDataURL(blob); });
        const result = { id: crypto.randomUUID(), src, alt: file.name.replace(/\.[^.]+$/, '').slice(0, 120) };
        validateCommitmentImages([result]);
        return result;
      }
    }
    throw new Error('This image could not be compressed enough. Try a smaller image.');
  } finally { URL.revokeObjectURL(url); image.src = ''; }
}
