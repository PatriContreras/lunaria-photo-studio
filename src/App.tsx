import { useMemo, useRef, useState } from "react";
import JSZip from "jszip";
import { ArrowDownToLine, Check, ImagePlus, LoaderCircle, Sparkles, X, Download, WandSparkles } from "lucide-react";

type Direction = { title: string; mood: string; prompt: string; image?: string; selected?: boolean };
type Photo = {
  id: string;
  file: File;
  preview: string;
  status: "pending" | "analyzing" | "creating" | "ready" | "error";
  productRead?: string;
  directions: Direction[];
  selected: number;
  error?: string;
};
const API = import.meta.env.VITE_API_URL || "http://localhost:8000";

async function checkedFetch(url: string, init: RequestInit) {
  const response = await fetch(url, init);
  if (!response.ok) {
    let message = response.statusText;
    try { const data = await response.json(); message = data.detail || message; } catch { /* response may be plain text */ }
    throw new Error(message);
  }
  return response;
}
function fileName(value: string) {
  return value.replace(/\.[^.]+$/, "").replace(/[^a-z0-9-_]+/gi, "-").toLowerCase() || "lunaria";
}

export default function App() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const readyCount = photos.filter((photo) => photo.directions.some((direction) => direction.image)).length;
  const selectedCount = photos.filter((photo) => photo.directions[photo.selected]?.image).length;
  const allDone = photos.length > 0 && photos.every((photo) => ["ready", "error"].includes(photo.status));

  function addFiles(files: FileList | null) {
    if (!files) return;
    const valid = Array.from(files).filter((file) => ["image/jpeg", "image/png", "image/webp"].includes(file.type));
    const remaining = Math.max(0, 20 - photos.length);
    const next = valid.slice(0, remaining).map((file) => ({
      id: crypto.randomUUID(), file, preview: URL.createObjectURL(file),
      status: "pending" as const, directions: [] as Direction[], selected: 0,
    }));
    setPhotos((current) => [...current, ...next]);
    if (valid.length > remaining) setNotice("Puedes añadir hasta 20 fotografías por lote.");
    else if (valid.length !== files.length) setNotice("Solo se admiten JPG, PNG y WEBP.");
    else setNotice("");
  }

  function removePhoto(id: string) {
    setPhotos((current) => {
      const photo = current.find((item) => item.id === id);
      if (photo) {
        URL.revokeObjectURL(photo.preview);
        photo.directions.forEach((direction) => direction.image && URL.revokeObjectURL(direction.image));
      }
      return current.filter((item) => item.id !== id);
    });
  }

  async function createForPhoto(photo: Photo) {
    setPhotos((current) => current.map((item) => item.id === photo.id ? { ...item, status: "analyzing", error: undefined } : item));
    const analysisForm = new FormData();
    analysisForm.append("file", photo.file);
    const analysis = await (await checkedFetch(`${API}/api/creative-directions`, { method: "POST", body: analysisForm })).json() as {
      product_read: string; directions: Direction[];
    };
    setPhotos((current) => current.map((item) => item.id === photo.id ? {
      ...item, productRead: analysis.product_read, directions: analysis.directions.map((direction) => ({ ...direction })), status: "creating",
    } : item));

    const segmentForm = new FormData();
    segmentForm.append("file", photo.file);
    const segmented = await (await checkedFetch(`${API}/api/segment`, { method: "POST", body: segmentForm })).json() as {
      original: string; mask: string;
    };
    const originalBlob = await (await fetch(`data:image/png;base64,${segmented.original}`)).blob();
    const maskBlob = await (await fetch(`data:image/png;base64,${segmented.mask}`)).blob();

    for (let index = 0; index < analysis.directions.length; index += 1) {
      const backgroundForm = new FormData();
      backgroundForm.append("prompt", analysis.directions[index].prompt);
      const backgroundBlob = await (await checkedFetch(`${API}/api/background`, { method: "POST", body: backgroundForm })).blob();
      const composeForm = new FormData();
      composeForm.append("original", originalBlob, "original.png");
      composeForm.append("mask", maskBlob, "mask.png");
      composeForm.append("background", backgroundBlob, "background.png");
      const output = URL.createObjectURL(await (await checkedFetch(`${API}/api/compose`, { method: "POST", body: composeForm })).blob());
      setPhotos((current) => current.map((item) => item.id === photo.id ? {
        ...item, directions: item.directions.map((direction, i) => i === index ? { ...direction, image: output } : direction),
      } : item));
    }
    setPhotos((current) => current.map((item) => item.id === photo.id ? { ...item, status: "ready" } : item));
  }

  async function createAll() {
    if (busy || !photos.length) return;
    setBusy(true);
    setNotice("");
    for (const photo of photos) {
      if (photo.status === "ready") continue;
      try {
        await createForPhoto(photo);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Error inesperado";
        setPhotos((current) => current.map((item) => item.id === photo.id ? { ...item, status: "error", error: message } : item));
      }
    }
    setBusy(false);
  }

  function downloadOne(photo: Photo) {
    const direction = photo.directions[photo.selected];
    if (!direction?.image) return;
    const link = document.createElement("a");
    link.href = direction.image;
    link.download = `${fileName(photo.file.name)}-${fileName(direction.title)}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  async function downloadZip() {
    const zip = new JSZip();
    for (const photo of photos) {
      const direction = photo.directions[photo.selected];
      if (!direction?.image) continue;
      const blob = await (await fetch(direction.image)).blob();
      zip.file(`${fileName(photo.file.name)}-${fileName(direction.title)}.png`, blob);
    }
    const archive = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
    const url = URL.createObjectURL(archive);
    const link = document.createElement("a");
    link.href = url;
    link.download = "lunaria-fotografias.zip";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  const progress = useMemo(() => photos.filter((photo) => photo.status === "ready" || photo.status === "error").length, [photos]);

  return <main className="shell">
    <header className="topbar">
      <a className="brand" href="#"><span className="brand-mark">✳</span><span>LUNARIA <i>PHOTO STUDIO</i></span></a>
      <span className="top-note">A little magic for your pieces</span>
    </header>

    <section className="intro">
      <div className="eyebrow"><span /> PRODUCT PHOTOGRAPHY, REIMAGINED</div>
      <h1>Cada pieza tiene<br /><em>su propio universo.</em></h1>
      <p>Sube tus pendientes y crearemos tres escenarios visuales pensados para realzar cada diseño. Tú eliges el que mejor cuenta su historia.</p>
    </section>

    <section className="workspace">
      <div className="section-head"><div><span className="step">01</span><h2>Tus pendientes</h2></div><span className="counter">{photos.length} / 20 fotos</span></div>
      <button className="dropzone" onClick={() => inputRef.current?.click()} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); addFiles(event.dataTransfer.files); }}>
        <span className="upload-icon"><ImagePlus size={23} /></span>
        <strong>Arrastra varias fotos aquí</strong>
        <span>o <u>selecciona imágenes</u> desde tu móvil u ordenador</span>
        <small>JPG, PNG o WEBP · Hasta 20 pendientes por lote</small>
      </button>
      <input ref={inputRef} hidden type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => addFiles(event.target.files)} />
      {photos.length > 0 && <div className="photo-grid">{photos.map((photo) => <article className="photo-card" key={photo.id}>
        <img src={photo.preview} alt={photo.file.name} />
        <div className="photo-info"><span title={photo.file.name}>{photo.file.name}</span>{photo.status === "analyzing" || photo.status === "creating" ? <LoaderCircle className="spin" size={15} /> : photo.status === "ready" ? <Check size={16} /> : <button className="remove" onClick={() => removePhoto(photo.id)} aria-label="Quitar foto"><X size={15} /></button>}</div>
        {photo.status === "pending" && <small className="status-text">Pendiente de crear</small>}
        {photo.status === "error" && <small className="error-text">{photo.error}</small>}
      </article>)}</div>}
    </section>

    {photos.length > 0 && <section className="action-row">
      <div><strong>Crear propuestas para cada pendiente</strong><small>3 fondos diferentes por foto · Análisis individual</small></div>
      <button className="primary" disabled={busy || photos.every((photo) => photo.status === "ready")} onClick={createAll}>{busy ? <><LoaderCircle className="spin" size={17} /> {progress}/{photos.length}</> : <><WandSparkles size={17} /> Crear fondos</>}</button>
    </section>}

    {photos.some((photo) => photo.directions.length > 0) && <section className="results">
      <div className="section-head"><div><span className="step">02</span><h2>Elige el look de cada pieza</h2></div><span className="counter">{readyCount} fotos procesadas</span></div>
      <p className="results-intro">Cada pendiente tiene sus propias propuestas. Selecciona tu favorita en cada bloque; solo esas se incluirán en la descarga.</p>
      {photos.filter((photo) => photo.directions.length > 0).map((photo) => <article className="result-card" key={photo.id}>
        <div className="result-heading"><img src={photo.preview} alt="" /><div><strong>{photo.file.name}</strong><small>{photo.productRead || (photo.status === "analyzing" ? "Analizando la pieza…" : "Preparando propuestas…")}</small></div></div>
        <div className="proposal-grid">{photo.directions.map((direction, index) => <button key={index} className={`proposal ${photo.selected === index ? "chosen" : ""}`} onClick={() => setPhotos((current) => current.map((item) => item.id === photo.id ? { ...item, selected: index } : item))} disabled={!direction.image}>
          <div className="proposal-image">{direction.image ? <img src={direction.image} alt={direction.title} /> : <span className="proposal-loading"><LoaderCircle className="spin" size={19} /> Generando…</span>}{photo.selected === index && direction.image && <span className="chosen-mark"><Check size={13} /></span>}</div>
          <span className="proposal-copy"><strong>{direction.title}</strong><small>{direction.mood}</small></span>
          {photo.selected === index && direction.image && <span className="selected-label">SELECCIONADO</span>}
        </button>)}</div>
        {photo.status === "error" && <p className="error-text">{photo.error}</p>}
        {photo.directions[photo.selected]?.image && <button className="single-download" onClick={() => downloadOne(photo)}><Download size={15} /> Descargar esta fotografía</button>}
      </article>)}
    </section>}

    {allDone && selectedCount > 0 && <section className="download-panel">
      <div><strong>Tu selección está lista</strong><small>{selectedCount} fotografías seleccionadas para descargar</small></div>
      <button className="primary" onClick={downloadZip}><ArrowDownToLine size={17} /> Descargar ZIP</button>
      <p>En iPhone y Android, el ZIP se descargará en Archivos o Descargas. También puedes descargar cada imagen individualmente.</p>
    </section>}
    {notice && <p className="notice">{notice}</p>}
    <footer><span>✳ LUNARIA</span><p>Hecho con mimo, pieza a pieza.</p><small>El pendiente original se conserva mediante composición protegida. Revisa las máscaras antes de publicar.</small></footer>
  </main>;
}
