FROM node:24-bookworm-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20
WORKDIR /app
COPY package*.json LICENSE ./
RUN npm ci --ignore-scripts --omit=dev --no-fund --no-audit && npm cache clean --force
COPY src ./src
COPY main.mjs policy.mjs test.mjs ./restricted/
WORKDIR /app/restricted
USER node
CMD ["node","main.mjs"]
