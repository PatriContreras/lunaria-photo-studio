# Lunaria Photo Studio

Aplicación web independiente para preparar fotografías de pendientes de Lunaria mediante sustitución de fondo, preservando los píxeles originales del producto.

## Funcionalidades del primer MVP

- Carga por lotes de hasta 20 fotografías JPG, PNG o WEBP.
- Cuatro direcciones visuales para los fondos: natural, creativa, artesanal y editorial.
- Separación automática del producto mediante rembg/U²-Net.
- Generación de un fondo independiente mediante OpenAI Images API.
- Composición final con los píxeles de la fotografía original en la zona protegida.
- Descarga de los resultados en PNG.

## Principio de fidelidad

La fotografía del pendiente no se envía al generador de fondos ni se regenera. El generador recibe únicamente una descripción del fondo. La composición utiliza los píxeles RGB originales en los píxeles que la máscara identifica como producto, con una máscara binaria para evitar mezclas de color.

**Limitación importante:** la preservación de píxeles es exacta dentro de la máscara detectada, pero la segmentación automática puede equivocarse en bordes finos, piezas transparentes, huecos y enganches. Esta primera versión no incluye todavía un editor manual de máscara; por eso hay que revisar los resultados antes de publicarlos.

## Desarrollo local

Requisitos: Node.js 20+, Python 3.11+.

Backend:

```bash
cd backend
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

Frontend, en otra terminal desde la raíz:

```bash
npm install
cp .env.example .env
npm run dev
```

La interfaz usa `http://localhost:8000` por defecto. Configura `OPENAI_API_KEY` como variable de entorno del backend para habilitar la generación de fondos.

## Despliegue en Render

El archivo `render.yaml` define un servicio web para la API y un sitio estático para React. Al crear el Blueprint, Render solicitará `OPENAI_API_KEY` como secreto. No incluyas esa clave en el repositorio ni la compartas por chat.

## Privacidad y almacenamiento

El MVP no implementa una galería ni almacenamiento permanente. Las imágenes se procesan en memoria en las peticiones; los resultados se descargan desde el navegador. Configura límites y políticas de retención del proveedor antes de usarlo con fotografías sensibles o de clientas.
