import base64
import io
import json
import os
from typing import Annotated

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from openai import OpenAI
from PIL import Image
from rembg import new_session, remove

app = FastAPI(title="Lunaria Photo Studio API", version="0.2.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=os.getenv("CORS_ORIGINS", "http://localhost:5173").split(","),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

_session = None
MAX_FILE_BYTES = 12 * 1024 * 1024
ALLOWED_TYPES = {"image/jpeg", "image/png", "image/webp"}


def get_session():
    global _session
    if _session is None:
        _session = new_session("u2net")
    return _session


def image_to_png_bytes(image: Image.Image) -> bytes:
    output = io.BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()


def read_image(raw: bytes) -> Image.Image:
    return Image.open(io.BytesIO(raw)).convert("RGBA")


@app.get("/api/health")
def health():
    return {"status": "ok", "service": "lunaria-photo-studio-api", "version": "0.2.0"}


@app.post("/api/segment")
async def segment_image(file: Annotated[UploadFile, File()]):
    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(415, "Formato no admitido. Usa JPG, PNG o WEBP.")
    raw = await file.read()
    if len(raw) > MAX_FILE_BYTES:
        raise HTTPException(413, "La imagen supera el límite de 12 MB.")
    try:
        original = read_image(raw)
        mask = remove(original, session=get_session(), only_mask=True)
        if not isinstance(mask, Image.Image):
            mask = Image.open(io.BytesIO(mask))
        mask = mask.convert("L").resize(original.size)
        return {
            "width": original.width,
            "height": original.height,
            "original": base64.b64encode(image_to_png_bytes(original)).decode("ascii"),
            "mask": base64.b64encode(image_to_png_bytes(mask)).decode("ascii"),
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(500, f"No se pudo separar el pendiente: {exc}") from exc


@app.post("/api/creative-directions")
async def creative_directions(file: Annotated[UploadFile, File()]):
    if file.content_type not in ALLOWED_TYPES:
        raise HTTPException(415, "Formato no admitido. Usa JPG, PNG o WEBP.")
    raw = await file.read()
    if len(raw) > MAX_FILE_BYTES:
        raise HTTPException(413, "La imagen supera el límite de 12 MB.")
    api_key = os.getenv("OPENAI_API_KEY")
    if not api_key:
        raise HTTPException(503, "Falta configurar OPENAI_API_KEY en el servidor.")
    try:
        image = read_image(raw).convert("RGB")
        image.thumbnail((1024, 1024))
        buffer = io.BytesIO()
        image.save(buffer, format="JPEG", quality=85)
        data_url = "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode("ascii")
        client = OpenAI(api_key=api_key)
        response = client.chat.completions.create(
            model=os.getenv("OPENAI_VISION_MODEL", "gpt-4o-mini"),
            response_format={"type": "json_object"},
            messages=[
                {
                    "role": "system",
                    "content": (
                        "Eres directora creativa de fotografía de producto para una marca de pendientes artesanales llamada Lunaria. "
                        "Analiza visualmente el pendiente: silueta, colores, materiales aparentes, textura y personalidad. "
                        "Propón exactamente 3 direcciones de arte claramente distintas y adecuadas a ESA pieza. "
                        "Cada propuesta debe describir solo el escenario/fondo, nunca otro pendiente ni joyería. "
                        "Evita fondos que compitan con el producto. Devuelve JSON con keys: product_read (breve descripción), "
                        "directions (array de 3 objetos con title, mood y prompt). Los prompts deben estar en inglés, ser visuales "
                        "y específicos, e indicar luz, paleta, materiales y composición. "
                        "No afirmes conocer materiales que no puedan verse."
                    ),
                },
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": "Analiza este pendiente y crea tres fondos pensados para realzar su identidad visual."},
                        {"type": "image_url", "image_url": {"url": data_url, "detail": "high"}},
                    ],
                },
            ],
        )
        text = response.choices[0].message.content or "{}"
        result = json.loads(text)
        directions = result.get("directions", [])
        if len(directions) != 3:
            raise ValueError("El análisis no devolvió tres propuestas.")
        return {"product_read": result.get("product_read", ""), "directions": directions}
    except Exception as exc:
        raise HTTPException(502, f"No se pudieron proponer fondos para esta foto: {exc}") from exc


@app.post("/api/background")
async def generate_background(prompt: Annotated[str, Form(min_length=3, max_length=2000)]):
    api_key = os.getenv("OPENAI_API_KEY")
    if not api_key:
        raise HTTPException(503, "Falta configurar OPENAI_API_KEY en el servidor.")
    try:
        client = OpenAI(api_key=api_key)
        result = client.images.generate(
            model=os.getenv("OPENAI_IMAGE_MODEL", "gpt-image-1"),
            prompt=(
                "Generate ONLY an empty premium product-photography background. "
                "Absolutely no earrings, jewelry, accessories, products, people, text or logos. "
                "Keep a calm clear area around the center where the real product will be composited. "
                "Natural realistic lighting, refined materials, professional art direction. "
                + prompt
            ),
            size="1024x1024",
            n=1,
        )
        encoded = result.data[0].b64_json
        if not encoded:
            raise RuntimeError("El proveedor no devolvió una imagen.")
        background = Image.open(io.BytesIO(base64.b64decode(encoded))).convert("RGB")
        return Response(content=image_to_png_bytes(background), media_type="image/png")
    except Exception as exc:
        raise HTTPException(502, f"No se pudo generar el fondo: {exc}") from exc


@app.post("/api/compose")
async def compose_image(
    original: Annotated[UploadFile, File()],
    mask: Annotated[UploadFile, File()],
    background: Annotated[UploadFile, File()],
):
    try:
        source = read_image(await original.read())
        protection = Image.open(io.BytesIO(await mask.read())).convert("L")
        protection = protection.point(lambda value: 255 if value >= 128 else 0)
        backdrop = read_image(await background.read())
        if protection.size != source.size:
            raise HTTPException(400, "La máscara no coincide con la imagen original.")
        backdrop = backdrop.resize(source.size, Image.Resampling.LANCZOS)
        # Exact source pixels are selected inside the binary protection mask.
        result = Image.composite(source, backdrop, protection)
        return Response(content=image_to_png_bytes(result), media_type="image/png")
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(400, f"No se pudo componer la imagen: {exc}") from exc
