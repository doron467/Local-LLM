
FROM node:22-bookworm

USER root

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        ripgrep \
        jq \
        cmake \
        nano \
    && rm -rf /var/lib/apt/lists/*

RUN npm install -g @qwen-code/qwen-code opencode-ai jest typescript tsx ts-node ts-jest @types/node @types/jest

ENV NODE_PATH=/usr/local/lib/node_modules

USER 1000:1000
