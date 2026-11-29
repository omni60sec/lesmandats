FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app
COPY requirements.txt ./
RUN python -m pip install --no-cache-dir -r requirements.txt \
    && mkdir -p /workspace/mandats /workspace/.cache \
    && chmod 1777 /workspace/.cache

COPY scripts/editor_server.py scripts/dataset.py scripts/prepare_data.py scripts/mandates.py ./scripts/
COPY editor/index.html editor/editor.js editor/editor.css editor/favicon.svg ./editor/

USER 1000:1000
EXPOSE 8765
ENTRYPOINT ["python", "scripts/editor_server.py", "--root", "/workspace", "--host", "0.0.0.0", "--port", "8765", "--no-open"]
