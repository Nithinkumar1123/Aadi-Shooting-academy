import { supabase } from './supabase';

export const GALLERY_BUCKET = 'academy-gallery';
export const GALLERY_CATEGORIES = [
  ['training', 'Training'],
  ['facility', 'Range & facility'],
  ['events', 'Events & matches'],
  ['achievements', 'Achievements'],
  ['community', 'Our community'],
];
export const categoryLabel = key => (GALLERY_CATEGORIES.find(([k]) => k === key) || [, 'Gallery'])[1];

// Published photos only (the database enforces this too, so visitors can never read hidden photos).
export async function fetchPublicGallery() {
  if (!supabase) return [];
  const { data, error } = await supabase.from('gallery_photos')
    .select('id,image_url,title,category,width,height,is_featured,media_type,video_url,video_source')
    .eq('is_published', true)
    .order('is_featured', { ascending: false })
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: false });
  if (error) return [];
  return data || [];
}

const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'];
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
export const MAX_INPUT_MB = 20;
export const MAX_VIDEO_MB = 50;
export const isVideoFile = f => VIDEO_TYPES.includes(f.type) || /\.(mp4|webm|mov)$/i.test(f.name);

// Automatic "pro" correction: stretches the tonal range so dull/flat photos get proper blacks and whites,
// lifts dark photos a little, and adds a touch of colour. Deliberately gentle so photos still look natural.
function autoEnhance(ctx, w, h) {
  const img = ctx.getImageData(0, 0, w, h), d = img.data, n = w * h;
  const hist = new Uint32Array(256); let sum = 0;
  for (let i = 0; i < d.length; i += 4) { const y = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 | 0; hist[y]++; sum += y; }
  const clip = n * 0.005;
  let acc = 0, lo = 0, hi = 255;
  for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc > clip) { lo = i; break; } }
  acc = 0; for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc > clip) { hi = i; break; } }
  lo = Math.min(lo, 45); hi = Math.max(hi, 210);
  const mean = Math.min(Math.max(sum / n, 20), 235) / 255;
  let gamma = Math.log(0.46) / Math.log(mean);               // brighten dark / tame very bright photos
  gamma = 1 + (Math.min(Math.max(gamma, 0.75), 1.2) - 1) * 0.5; // ...but only halfway, to stay natural
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) lut[i] = 255 * Math.pow(Math.min(Math.max((i - lo) / (hi - lo), 0), 1), gamma);
  const SAT = 1.1;
  for (let i = 0; i < d.length; i += 4) {
    const r = lut[d[i]], g = lut[d[i + 1]], b = lut[d[i + 2]];
    const y = r * 0.299 + g * 0.587 + b * 0.114;
    d[i] = y + (r - y) * SAT; d[i + 1] = y + (g - y) * SAT; d[i + 2] = y + (b - y) * SAT;
  }
  ctx.putImageData(img, 0, 0);
}

function loadBitmap(file) {
  return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => new Promise((res, rej) => {
    const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('This file could not be read as an image.')); i.src = URL.createObjectURL(file);
  }));
}
const toBlob = (canvas, q) => new Promise(r => canvas.toBlob(r, 'image/jpeg', q));

// Resize to max 1600px on the long edge, optionally auto-enhance, and re-encode as JPEG.
export async function prepareImage(file, { enhance = true, maxEdge = 1600, quality = 0.84 } = {}) {
  if (!ACCEPTED.includes(file.type)) throw new Error('Use a JPG, PNG or WEBP photo (iPhone HEIC is not supported — export it as JPG).');
  if (file.size > MAX_INPUT_MB * 1024 * 1024) throw new Error(`This photo is larger than ${MAX_INPUT_MB} MB.`);
  const bitmap = await loadBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale), height = Math.round(bitmap.height * scale);
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  if (bitmap.close) bitmap.close();
  if (enhance) autoEnhance(ctx, width, height);
  const blob = await toBlob(canvas, quality);
  if (!blob) throw new Error('Could not process this photo.');
  return { blob, width, height };
}

// Grab a poster frame (about 1 second in) from a video file for the grid thumbnail.
export function videoPoster(file) {
  return new Promise((resolve, reject) => {
    if (file.size > MAX_VIDEO_MB * 1024 * 1024) return reject(new Error(`Videos must be under ${MAX_VIDEO_MB} MB. For a longer video, upload it to YouTube and paste the link instead.`));
    const url = URL.createObjectURL(file), v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'metadata'; v.src = url;
    const fail = () => { URL.revokeObjectURL(url); reject(new Error('This video could not be read. Please use an MP4 (H.264) file, or paste a YouTube link.')); };
    v.onerror = fail;
    v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 4); };
    v.onseeked = async () => {
      try {
        const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
        const width = Math.round(v.videoWidth * scale), height = Math.round(v.videoHeight * scale);
        const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d', { willReadFrequently: true }); ctx.drawImage(v, 0, 0, width, height);
        autoEnhance(ctx, width, height);
        const blob = await toBlob(canvas, 0.82); URL.revokeObjectURL(url);
        blob ? resolve({ blob, width, height }) : fail();
      } catch { fail(); }
    };
  });
}

export function youtubeId(input) {
  const m = String(input || '').trim().match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})/);
  return m ? m[1] : null;
}
