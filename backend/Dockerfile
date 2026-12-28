# DHARA backend — container image for Google Cloud Run (or any container host).
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1

# Small system libraries needed by image / PDF packages, and Tesseract, which
# reads scanned papers in Advocate Studio on this server (advocate_studio/ocr.py).
RUN apt-get update && apt-get install -y --no-install-recommends libglib2.0-0 \
    tesseract-ocr tesseract-ocr-osd tesseract-ocr-eng tesseract-ocr-hin tesseract-ocr-mar \
    tesseract-ocr-ben tesseract-ocr-tam tesseract-ocr-tel tesseract-ocr-kan tesseract-ocr-mal \
    tesseract-ocr-guj tesseract-ocr-pan tesseract-ocr-ori tesseract-ocr-asm tesseract-ocr-urd \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY . .

# Run as a non-root user.
RUN useradd --create-home --uid 10001 dhara && chown -R dhara:dhara /app
USER dhara

# Cloud Run provides PORT; default to 8080 elsewhere.
CMD ["sh", "-c", "exec python -m uvicorn server:app --host 0.0.0.0 --port ${PORT:-8080} --workers 1"]
