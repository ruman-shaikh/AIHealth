FROM python:3.12-slim
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1
COPY --chmod=644 data/kidney_disease.csv data/
COPY --chmod=644 requirements.txt *.py ./
RUN pip install --no-cache-dir -r requirements.txt && python download_data.py && python -m unittest
USER 65534
CMD ["gunicorn","--bind","0.0.0.0:5050","--preload","--access-logfile","-","app:build()"]
