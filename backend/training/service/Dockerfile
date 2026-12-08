FROM python:3.11-slim
WORKDIR /app

COPY training/service ./service
COPY training/scripts ./scripts

RUN pip install --no-cache-dir \
    fastapi==0.115.0 \
    uvicorn[standard]==0.30.6 \
    pydantic==2.9.0 \
    scikit-learn==1.5.2 \
    numpy==1.26.4 \
    scipy==1.13.1 \
    joblib==1.4.2

ENV ML_NLP_ARTIFACTS_DIR=/app/artifacts
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8090/health').read()" || exit 1

CMD ["uvicorn", "service.main:app", "--host", "0.0.0.0", "--port", "8090", "--workers", "1"]
