// A separate worker for each import lets the browser reclaim the decoder's
// WebAssembly heap and all image handles as soon as the pixels are transferred.
self.onmessage = async ({ data: { file, decoder } }) => {
  try {
    // Standalone HTML already includes the library at the top of this worker.
    if (decoder) importScripts(decoder);
    const heif = await self.libheif();
    const images = new heif.HeifDecoder().decode(new Uint8Array(await file.arrayBuffer()));
    const image = images.find((item) => item.is_primary()) || images[0];
    if (!image) throw Error('No HEIF image');
    const pixels = new ImageData(image.get_width(), image.get_height());
    image.display(pixels, (result) => {
      if (result) self.postMessage(result, [result.data.buffer]);
      else self.postMessage(null);
    });
  } catch {
    self.postMessage(null);
  }
};
// libheif also performs asynchronous work inside its display callback.
self.onunhandledrejection = () => self.postMessage(null);
