/** Send one file straight from the browser to Google Drive, reporting how far it has got. Returns the new file's id. */
export function sendFile(address: string, file: Blob, onProgress: (share: number) => void): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", address);
    request.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    request.onload = () => {
      if (request.status >= 300) { reject(new Error(String(request.status))); return; }
      try { resolve(String(JSON.parse(request.responseText).id ?? "") || null); } catch { resolve(null); }
    };
    request.onerror = () => reject(new Error("network"));
    request.send(file);
  });
}
