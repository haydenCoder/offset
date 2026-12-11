export async function readTextFile(file: File, maximumBytes: number, requiredExtension: string): Promise<string> {
  if (!file.name.toLowerCase().endsWith(requiredExtension)) {
    throw new TypeError(`Choose a ${requiredExtension} file.`);
  }
  if (file.size > maximumBytes) throw new RangeError(`Files are limited to ${maximumBytes / 1024} KiB.`);
  if (typeof file.arrayBuffer !== 'function') throw new TypeError('This browser cannot read local file bytes.');
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== file.size) throw new RangeError('The complete file could not be read. Try selecting it again.');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  return decoder.decode(bytes);
}

export function downloadText(filename: string, text: string, type: string): void {
  if (typeof URL.createObjectURL !== 'function' || typeof URL.revokeObjectURL !== 'function') {
    throw new TypeError('This browser cannot create a local download.');
  }
  const blobUrl = URL.createObjectURL(new Blob([text], { type }));
  const anchor = document.createElement('a');
  anchor.href = blobUrl;
  anchor.download = filename;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  const revoke = URL.revokeObjectURL.bind(URL);
  window.setTimeout(() => revoke(blobUrl), 1_000);
}
