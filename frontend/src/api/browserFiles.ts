export function download(name: string, content: string, binary = false) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([binary ? Uint8Array.from(atob(content), (c) => c.charCodeAt(0)) : content]),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function base64(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]!);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

export function saveBytes(name: string, bytes: Uint8Array) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([Uint8Array.from(bytes)]));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
