FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json build.js App.jsx ./
COPY public ./public
RUN npm ci --omit=dev
COPY server.js api.js ai.js cricket.js hub.js ./
ENV NODE_ENV=production PORT=8000
USER node
EXPOSE 8000
CMD ["node","server.js"]
