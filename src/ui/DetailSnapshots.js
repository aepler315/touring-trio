/** Android captures at live size to keep the backing store budget. */
export function snapshotOutputSize(userAgent) {
  return /Android/i.test(userAgent || '') ? null : { w: 1920, h: 1080 };
}

const pad = (n) => String(n).padStart(2, '0');

/** midio_YYYYMMDD.png in local time. */
export function snapshotFileName(date) {
  return `midio_${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}.png`;
}

/** Lossless PNG of a canvas (full quality: no scaling, no JPEG). */
export function canvasToPng(canvas) {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('the frame could not be encoded'))), 'image/png');
    } catch (error) {
      reject(error);
    }
  });
}
