FROM node:24-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev
FROM node:24-alpine
WORKDIR /app
COPY --from=build /app ./
RUN mkdir -p data && chown node data
ARG REVISION=local
LABEL org.opencontainers.image.revision=$REVISION
ENV GAME_REVISION=$REVISION
USER node
EXPOSE 3000
CMD ["node","server/index.ts"]
