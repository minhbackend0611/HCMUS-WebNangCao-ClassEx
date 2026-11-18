FROM node:22-alpine

# Install Python, pip, ffmpeg, curl for yt-dlp
RUN apk add --no-cache python3 py3-pip ffmpeg curl && \
    python3 -m venv /opt/venv && \
    /opt/venv/bin/pip install --no-cache-dir yt-dlp

ENV PATH="/opt/venv/bin:$PATH"

WORKDIR /app

# Copy package manifests and install all dependencies (including tsx)
COPY package*.json tsconfig.json ./
RUN npm install

# Copy application source code and public frontend assets
COPY src/ ./src/
COPY public/ ./public/

# Ensure directory for captions and sqlite database exists
RUN mkdir -p data/captions

EXPOSE 3000

ENV NODE_ENV=production
ENV PORT=3000
ENV RABBITMQ_URL=amqp://guest:guest@rabbitmq:5672
ENV YT_DLP_PATH=/opt/venv/bin/yt-dlp

CMD ["npm", "start"]
