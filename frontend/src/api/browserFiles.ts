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
