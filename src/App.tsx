import { useMemo, useRef, useState } from "react";
import { ArrowDownToLine, ArrowUpFromLine, Check, ImagePlus, LoaderCircle, Sparkles, X } from "lucide-react";

type Photo = { id: string; file: File; preview: string; status: "pending" | "working" | "ready" | "error"; output?: string; error?: string };
const API = import.meta.env.VITE_API_URL || "http://localhost:8000";
const styles = [
  { id: "natural", name: "Natural & minimal", detail: "Luz suave, piedra y tonos neutros", prompt: "warm natural daylight, travertine stone, soft beige and ivory tones, subtle realistic shadows, premium minimal product photography" },
  { id: "creative", name: "Color & creativo", detail: "Fondos con personalidad y color", prompt: "playful contemporary color palette, artistic color blocks, refined composition, soft studio lighting, modern editorial product photography" },
  { id: "artisan", name: "Artesanal & orgánico", detail: "Texturas y materiales naturales", prompt: "handcrafted organic paper texture, natural linen, subtle botanical forms, earthy colors, tactile artisanal atmosphere" },
  { id: "editorial", name: "Editorial", detail: "Acabado sofisticado de revista", prompt: "high-end fashion editorial set, sculptural matte surfaces, sophisticated muted palette, directional softbox lighting" },
];

function dataUrl(base64: string, type = "image/png") { return `data:${type};base64,${base64}`; }

export default function App() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [style, setStyle] = useState("natural");
  const [customPrompt, setCustomPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const selectedStyle = useMemo(() => styles.find((item) => item.id === style)!, [style]);

  function addFiles(files: FileList | null) {
    if (!files) return;
    const valid = Array.from(files).filter((file) => ["image/jpeg", "image/png", "image/webp"].includes(file.type));
    const remaining = Math.max(0, 20 - photos.length);
    const next = valid.slice(0, remaining).map((file) => ({ id: crypto.randomUUID(), file, preview: URL.createObjectURL(file), status: "pending" as const }));
    setPhotos((current) => [...current, ...next]);
    if (valid.length > remaining) setNotice("Puedes trabajar con un máximo de 20 fotografías por lote.");
    else if (valid.length !== files.length) setNotice("Solo se admiten archivos JPG, PNG y WEBP.");
    else setNotice("");
  }

  function removePhoto(id: string) {
    setPhotos((current) => {
      const photo = current.find((item) => item.id === id);
      if (photo) URL.revokeObjectURL(photo.preview);
      return current.filter((item) => item.id !== id);
    });
  }

  async function processPhoto(photo: Photo) {
    const form = new FormData();
    form.append("file", photo.file);
    const segmentedResponse = await fetch(`${API}/api/segment`, { method: "POST", body: form });
    if (!segmentedResponse.ok) throw new Error(await segmentedResponse.text());
    const segmented = await segmentedResponse.json() as { original: string; mask: string; width: number; height: number };

    const backgroundForm = new FormData();
    backgroundForm.append("prompt", customPrompt.trim() || selectedStyle.prompt);
    backgroundForm.append("width", String(segmented.width));
    backgroundForm.append("height", String(segmented.height));
    const backgroundResponse = await fetch(`${API}/api/background`, { method: "POST", body: backgroundForm });
    if (!backgroundResponse.ok) throw new Error(await backgroundResponse.text());
    const backgroundBlob = await backgroundResponse.blob();

    const originalBlob = await (await fetch(dataUrl(segmented.original))).blob();
    const maskBlob = await (await fetch(dataUrl(segmented.mask))).blob();
    const composeForm = new FormData();
    composeForm.append("original", originalBlob, "original.png");
    composeForm.append("mask", maskBlob, "mask.png");
    composeForm.append("background", backgroundBlob, "background.png");
    const composedResponse = await fetch(`${API}/api/compose`, { method: "POST", body: composeForm });
    if (!composedResponse.ok) throw new Error(await composedResponse.text());
    return URL.createObjectURL(await composedResponse.blob());
  }

  async function processAll() {
    if (!photos.length || busy) return;
    setBusy(true);
    setNotice("");
    for (const photo of photos) {
      setPhotos((current) => current.map((item) => item.id === photo.id ? { ...item, status: "working", error: undefined } : item));
      try {
        const output = await processPhoto(photo);
        setPhotos((current) => current.map((item) => item.id === photo.id ? { ...item, status: "ready", output } : item));
      } catch (error) {
        const message = error instanceof Error ? error.message : "Error inesperado";
        setPhotos((current) => current.map((item) => item.id === photo.id ? { ...item, status: "error", error: message } : item));
      }
    }
    setBusy(false);
  }

  function downloadAll() {
    photos.filter((photo) => photo.output).forEach((photo, index) => {
      const link = document.createElement("a");
      link.href = photo.output!;
      link.download = `lunaria-${index + 1}.png`;
      link.click();
    });
  }

  const completed = photos.filter((photo) => photo.status === "ready").length;

  return <main className="shell">
    <header className="topbar">
      <a className="brand" href="#"><span className="brand-mark">✳</span><span>LUNARIA <i>PHOTO STUDIO</i></span></a>
      <span className="top-note">A little magic for your pieces</span>
    </header>

    <section className="intro">
      <div className="eyebrow"><span /> PRODUCT PHOTOGRAPHY, REIMAGINED</div>
      <h1>Tus pendientes.<br /><em>Un nuevo escenario.</em></h1>
      <p>Crea fotografías con fondos únicos para Lunaria, manteniendo tus piezas originales intactas.</p>
    </section>

    <section className="workspace">
      <div className="section-head"><div><span className="step">01</span><h2>Sube tus fotografías</h2></div><span className="counter">{photos.length} / 20</span></div>
      <button className="dropzone" onClick={() => inputRef.current?.click()} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); addFiles(event.dataTransfer.files); }}>
        <span className="upload-icon"><ImagePlus size={23} /></span>
        <strong>Arrastra tus fotos aquí</strong>
        <span>o <u>selecciona archivos</u> desde tu dispositivo</span>
        <small>JPG, PNG o WEBP · Máximo 20 fotos por lote</small>
      </button>
      <input ref={inputRef} hidden type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => addFiles(event.target.files)} />
      {photos.length > 0 && <div className="photo-grid">{photos.map((photo) => <article className="photo-card" key={photo.id}>
        <img src={photo.output || photo.preview} alt={photo.file.name} />
        <div className="photo-info"><span title={photo.file.name}>{photo.file.name}</span>{photo.status === "working" ? <LoaderCircle className="spin" size={15} /> : photo.status === "ready" ? <Check size={16} /> : photo.status === "error" ? <span className="error-dot">!</span> : <button className="remove" onClick={() => removePhoto(photo.id)} aria-label="Quitar foto"><X size={15} /></button>}</div>
        {photo.error && <small className="error-text">{photo.error}</small>}
      </article>)}</div>}
    </section>

    <section className="workspace style-workspace">
      <div className="section-head"><div><span className="step">02</span><h2>Elige la atmósfera</h2></div></div>
      <div className="style-grid">{styles.map((item, index) => <button key={item.id} className={`style-card ${style === item.id ? "selected" : ""}`} onClick={() => setStyle(item.id)}>
        <span className={`style-swatch swatch-${index}`}><span /></span><span className="style-copy"><strong>{item.name}</strong><small>{item.detail}</small></span>{style === item.id && <span className="selected-check"><Check size={13} /></span>}
      </button>)}</div>
      <label className="prompt-label" htmlFor="prompt">Dale tu toque <span>OPCIONAL</span></label>
      <textarea id="prompt" rows={2} placeholder="Ej. fondo rosa empolvado con flores desenfocadas..." value={customPrompt} onChange={(event) => setCustomPrompt(event.target.value)} />
    </section>

    <section className="action-row">
      <div><strong>{completed} de {photos.length} listas</strong><small>El procesamiento se realiza foto a foto.</small></div>
      <button className="primary" disabled={!photos.length || busy} onClick={processAll}>{busy ? <><LoaderCircle className="spin" size={17} /> Creando...</> : <><Sparkles size={17} /> Crear fotografías</>}</button>
    </section>
    {completed > 0 && <button className="download" onClick={downloadAll}><ArrowDownToLine size={16} /> Descargar resultados ({completed})</button>}
    {notice && <p className="notice">{notice}</p>}
    <footer><span>✳ LUNARIA</span><p>Hecho con mimo, pieza a pieza.</p><small><ArrowUpFromLine size={12} /> Tus fotografías no se guardan en una galería permanente.</small></footer>
  </main>;
}