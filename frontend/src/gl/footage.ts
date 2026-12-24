import { LinearFilter, LinearMipmapLinearFilter, NoColorSpace, Texture, VideoTexture, type IUniform } from "three";
import { calm } from "../lib/env.ts";

export interface Reel {
  still: string;
  webm: string;
  mp4: string;
}

/** Una grabación dentro de la escena: empieza como foto fija y el video la releva en cuanto corre. */
export interface Footage {
  uniform: IUniform<Texture>;
  still: Promise<void>;
  play(wanted: boolean): void;
}

/** Trae una foto lista para la tarjeta gráfica, decodificada fuera del hilo principal. */
export async function loadPicture(url: string, mipmaps = false): Promise<Texture> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const bitmap = await createImageBitmap(await response.blob(), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  const texture = new Texture(bitmap);
  texture.flipY = false; // la fila cero es la de arriba, igual en la foto y en el video
  texture.colorSpace = NoColorSpace;
  texture.minFilter = mipmaps ? LinearMipmapLinearFilter : LinearFilter;
  texture.generateMipmaps = mipmaps;
  texture.needsUpdate = true;
  return texture;
}

/** Sin movimiento, o con ahorro de datos, la foto fija se queda. */
const still = calm || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;

export function createFootage(reel: Reel): Footage {
  const uniform: IUniform<Texture> = { value: new Texture() };
  let video: HTMLVideoElement | undefined;
  let playing = false;

  function open(): HTMLVideoElement {
    const element = document.createElement("video");
    element.muted = element.loop = element.playsInline = true;
    element.preload = "auto";
    for (const [type, src] of [["video/webm", reel.webm], ["video/mp4", reel.mp4]] as const) {
      element.append(Object.assign(document.createElement("source"), { src, type }));
    }
    const relieve = (): void => {
      const texture = new VideoTexture(element);
      texture.flipY = false;
      texture.colorSpace = NoColorSpace;
      // El cuadro que ya tiene el video sube en el próximo dibujo: sin esto, el relevo se ve negro un instante.
      texture.needsUpdate = true;
      const before = uniform.value;
      uniform.value = texture;
      before.dispose();
    };
    if (typeof element.requestVideoFrameCallback === "function") element.requestVideoFrameCallback(relieve);
    else element.addEventListener("timeupdate", relieve, { once: true });
    return element;
  }

  return {
    uniform,
    still: loadPicture(reel.still).then((texture) => {
      if (!(uniform.value instanceof VideoTexture)) uniform.value = texture;
    }),
    play(wanted) {
      if (still || wanted === playing) return;
      playing = wanted;
      if (!wanted) return video?.pause();
      video ??= open();
      video.play().catch(() => {
        // Algunos teléfonos en ahorro de batería piden un toque antes de reproducir.
        if (playing) addEventListener("pointerdown", () => playing && void video?.play().catch(() => undefined), { once: true });
      });
    },
  };
}
